import type { Settings, SettingsPatch, LockState } from './types.ts';
import { DEFAULT_SETTINGS, DEFAULT_LOCK_STATE } from './types.ts';

export const SETTINGS_KEY = 'browserlock_settings';
export const LOCK_KEY = 'browserlock_lockstate';

export function mergeSettings(current: Settings, update: SettingsPatch): Settings {
    // Pick known fields explicitly so retired and unknown legacy fields are discarded.
    return {
        active: update.active ?? current.active,
        passwordHash: update.passwordHash === undefined ? current.passwordHash : update.passwordHash,
        recoveryCodeHash: update.recoveryCodeHash === undefined ? current.recoveryCodeHash : update.recoveryCodeHash,
        theme: update.theme ?? current.theme,
        idleMode: {
            active: update.idleMode?.active ?? current.idleMode.active,
            duration: update.idleMode?.duration ?? current.idleMode.duration,
            notify: update.idleMode?.notify ?? current.idleMode.notify,
        },
        autoLock: {
            active: update.autoLock?.active ?? current.autoLock.active,
            startState: update.autoLock?.startState ?? current.autoLock.startState,
            startUrl: update.autoLock?.startUrl ?? current.autoLock.startUrl,
        },
        shortcutLock: {
            active: update.shortcutLock?.active ?? current.shortcutLock.active,
        },
        quarantineMode: {
            active: update.quarantineMode?.active ?? current.quarantineMode.active,
            maxAttempts: update.quarantineMode?.maxAttempts ?? current.quarantineMode.maxAttempts,
            hardLockDuration: update.quarantineMode?.hardLockDuration ?? current.quarantineMode.hardLockDuration,
            clearHistory: update.quarantineMode?.clearHistory ?? current.quarantineMode.clearHistory,
            clearOptions: {
                cookies: update.quarantineMode?.clearOptions?.cookies ?? current.quarantineMode.clearOptions.cookies,
                downloads: update.quarantineMode?.clearOptions?.downloads ?? current.quarantineMode.clearOptions.downloads,
                formData: update.quarantineMode?.clearOptions?.formData ?? current.quarantineMode.clearOptions.formData,
                history: update.quarantineMode?.clearOptions?.history ?? current.quarantineMode.clearOptions.history,
            },
        },
    };
}

// Only the background worker writes persistent state.
export async function getSettings(): Promise<Settings> {
    const result = await chrome.storage.local.get(SETTINGS_KEY);
    return mergeSettings(DEFAULT_SETTINGS, (result[SETTINGS_KEY] as SettingsPatch | undefined) ?? {});
}

export async function saveSettings(settings: Settings): Promise<void> {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export async function getLockState(): Promise<LockState> {
    const result = await chrome.storage.local.get(LOCK_KEY);
    const stored = result[LOCK_KEY] as Partial<LockState> | undefined;
    if (stored && typeof stored.locked !== 'boolean') throw new Error('Invalid stored lock state.');
    return {
        locked: stored?.locked ?? false,
        lockedAt: stored?.lockedAt ?? null,
        failedAttempts: stored?.failedAttempts ?? 0,
        hardLockedUntil: stored?.hardLockedUntil ?? null,
    };
}

export async function saveLockState(state: LockState): Promise<void> {
    await chrome.storage.local.set({ [LOCK_KEY]: state });
}

export async function commitUnlock(settings?: Settings): Promise<void> {
    await chrome.storage.local.set({
        [LOCK_KEY]: { ...DEFAULT_LOCK_STATE },
        ...(settings ? { [SETTINGS_KEY]: settings } : {}),
    });
}
