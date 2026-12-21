import { getSettings, getLockState, saveLockState, commitUnlock } from '../shared/storage.ts';
import { verifyPassword, verifyRecoveryCode, hashPassword, isLegacyHash } from '../shared/crypto.ts';
import { DEFAULT_LOCK_STATE, type Settings } from '../shared/types.ts';
import { emptyJournal, getJournal, saveJournal } from './state.ts';
import { getWindows, isLockScreen, ensureScreen, minimizeWorkspace, restoreWorkspace, recoverUnlockedWorkspace } from './windowUtils.ts';

export type LockTrigger = 'manual' | 'idle' | 'startup';

export async function reconcileLock(activate = false): Promise<void> {
    const state = await getLockState();
    if (!state.locked) {
        await recoverUnlockedWorkspace();
        return;
    }
    const settings = await getSettings();
    if (!settings.active || (!settings.passwordHash && !settings.recoveryCodeHash)) {
        // A legacy installation may contain a lock without any usable credentials.
        await commitUnlock();
        await recoverUnlockedWorkspace();
        return;
    }
    const windows = await getWindows();
    if (!windows.length) return; // Allow Chrome to exit normally.
    let journal = await getJournal();
    if (journal.lockedAt !== state.lockedAt) {
        journal = { ...emptyJournal(), lockedAt: state.lockedAt, startup: true };
        await saveJournal(journal);
    }
    const existing = windows.find(isLockScreen);
    if (!activate) {
        if (journal.dismissedAt) return;
        if (journal.screenId !== null && !existing) {
            // The popup was closed while the worker was asleep. Respect the dismissal.
            journal.screenId = null;
            journal.dismissedAt = Date.now();
            await saveJournal(journal);
            return;
        }
        if (existing && windows.every(win => isLockScreen(win) || win.state === 'minimized')) {
            if (journal.screenId !== existing.id) {
                journal.screenId = existing.id!;
                await saveJournal(journal);
            }
            return;
        }
    }
    const screen = await ensureScreen();
    journal.screenId = screen.id!;
    journal.dismissedAt = null;
    await saveJournal(journal);
    await minimizeWorkspace(screen.id!, journal);
}

export async function lock(trigger: LockTrigger): Promise<boolean> {
    const settings = await getSettings();
    if (!settings.active || !settings.passwordHash) return false;
    const state = await getLockState();
    if (state.locked) {
        await reconcileLock(trigger === 'manual');
        return true;
    }
    // Finish an interrupted previous unlock before replacing its restoration journal.
    if ((await getJournal()).lockedAt !== null) await recoverUnlockedWorkspace();
    const windows = await getWindows();
    if (!windows.length && trigger !== 'startup') return false;
    const lockedAt = Date.now();
    await saveJournal({
        ...emptyJournal(), lockedAt, startup: trigger === 'startup',
        focusedId: windows.find(win => win.focused && !isLockScreen(win))?.id ?? null,
    });
    await saveLockState({ ...DEFAULT_LOCK_STATE, locked: true, lockedAt });
    try {
        await reconcileLock(true);
        return true;
    } catch (error) {
        // The recovery journal remains until all restoration operations complete.
        await commitUnlock();
        await recoverUnlockedWorkspace();
        throw error;
    }
}

function startUrl(settings: Settings): string {
    if (settings.autoLock.startState === 'url') {
        try {
            const url = new URL(settings.autoLock.startUrl);
            if (['https:', 'http:'].includes(url.protocol)) return url.href;
        } catch { /* A partially typed or legacy URL falls back to a new tab. */ }
    }
    return 'chrome://newtab/';
}

async function prepareWorkspace(): Promise<void> {
    const journal = await getJournal();
    await restoreWorkspace(journal);
    const workspace = (await getWindows()).filter(win => !isLockScreen(win));
    if (!workspace.some(win => win.type === 'normal' && win.state !== 'minimized')) {
        await chrome.windows.create({ url: 'chrome://newtab/', focused: true });
    }
}

async function openStartupPage(settings: Settings): Promise<void> {
    if (settings.autoLock.startState === 'restore' || !(await getJournal()).startup) return;
    const windows = (await getWindows()).filter(win => win.type === 'normal' && win.state !== 'minimized');
    const window = windows.find(win => win.focused) ?? windows[0];
    if (window?.id !== undefined) {
        await chrome.tabs.create({ windowId: window.id, url: startUrl(settings), active: true });
    }
}

export async function unlock(password: string, recovery = false) {
    const settings = await getSettings();
    const state = await getLockState();
    if (!state.locked) {
        await recoverUnlockedWorkspace();
        return { success: true, state };
    }
    const now = Date.now();
    if (state.hardLockedUntil && now < state.hardLockedUntil) {
        return { success: false, error: 'Too many failed attempts. Try again when the timer expires.', state };
    }
    const valid = recovery
        ? !!settings.recoveryCodeHash && await verifyRecoveryCode(password, settings.recoveryCodeHash)
        : !!settings.passwordHash && await verifyPassword(password, settings.passwordHash);
    if (!valid) {
        const quarantine = settings.quarantineMode;
        const limit = quarantine.active ? quarantine.maxAttempts : 5;
        const attempts = (state.hardLockedUntil ? 0 : state.failedAttempts) + 1;
        const reachedLimit = attempts >= limit;
        const next = {
            ...state, failedAttempts: attempts,
            hardLockedUntil: reachedLimit ? now + (quarantine.active ? quarantine.hardLockDuration * 60_000 : 30_000) : null,
        };
        await saveLockState(next);
        if (reachedLimit && quarantine.active && quarantine.clearHistory) {
            try {
                if (!await chrome.permissions.contains({ permissions: ['browsingData'] })) {
                    throw new Error('Browsing data permission revoked.');
                }
                const { cookies, downloads, formData, history } = quarantine.clearOptions;
                await chrome.browsingData.remove({ since: 0 }, { cookies, downloads, formData, history });
            } catch (error) {
                console.error('[Browser Lock] Quarantine cleanup failed', error);
                return { success: false, error: 'Quarantine started. Browsing data cleanup failed.', state: next };
            }
        }
        return { success: false, error: reachedLimit ? 'Too many failed attempts.' : 'Incorrect credential.',
            remainingAttempts: Math.max(0, limit - attempts), state: next };
    }

    // Restore first, while the lock is still durable. If restoration fails, allow a retry.
    // A recovery code is consumed atomically with a successful unlock. Setup can then be repeated.
    const updated = recovery
        ? { ...settings, passwordHash: null, recoveryCodeHash: null }
        : settings.passwordHash && isLegacyHash(settings.passwordHash)
            ? { ...settings, passwordHash: await hashPassword(password) } : undefined;
    try {
        await prepareWorkspace();
        await commitUnlock(updated);
    } catch (error) {
        await reconcileLock(true);
        throw error;
    }
    try {
        await openStartupPage(settings);
    } catch (error) {
        console.error('[Browser Lock] Startup landing page unavailable', error);
    }
    try {
        await recoverUnlockedWorkspace();
    } catch (error) {
        // The authentication transaction committed. The journal remains available for retry.
        console.error('[Browser Lock] Post-unlock cleanup failed', error);
    }
    if (recovery) await chrome.tabs.create({ url: chrome.runtime.getURL('options.html?setup=true') }).catch(() => undefined);
    return { success: true, state: DEFAULT_LOCK_STATE };
}

export async function handleWindowRemoved(id: number): Promise<void> {
    const journal = await getJournal();
    if (journal.screenId === id) {
        journal.screenId = null;
        journal.dismissedAt = Date.now();
    }
    journal.windows = journal.windows.filter(win => win.id !== id);
    await saveJournal(journal);
}
