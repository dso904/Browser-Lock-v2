import { emptyJournal, getJournal, saveJournal, type Journal } from './state.ts';

const screenUrl = () => chrome.runtime.getURL('lockscreen.html');

export async function getWindows(): Promise<chrome.windows.Window[]> {
    return (await chrome.windows.getAll({ populate: true, windowTypes: ['normal', 'popup'] }))
        .filter(win => !win.incognito && win.id !== undefined);
}

export function isLockScreen(win: chrome.windows.Window): boolean {
    return win.type === 'popup' && win.tabs?.length === 1 &&
        (win.tabs[0].pendingUrl || win.tabs[0].url) === screenUrl();
}

export async function ensureScreen(): Promise<chrome.windows.Window> {
    const [existing, ...duplicates] = (await getWindows()).filter(isLockScreen);
    for (const duplicate of duplicates) await chrome.windows.remove(duplicate.id!).catch(() => undefined);
    if (existing) return existing;
    const created = await chrome.windows.create({
        url: screenUrl(), type: 'popup', focused: true, width: 550, height: 550,
    });
    if (created?.id === undefined) throw new Error('Chrome did not create a lock window.');
    return created;
}

export async function minimizeWindow(win: chrome.windows.Window, journal: Journal): Promise<void> {
    if (win.state === 'minimized' || win.id === undefined || isLockScreen(win)) return;
    const id = win.id;
    if (!journal.windows.some(snapshot => snapshot.id === id)) {
        const state = win.state === 'maximized' || win.state === 'fullscreen' ? win.state : 'normal';
        journal.windows.push({ id, state });
        // Persist before mutating the browser, including on worker termination.
        await saveJournal(journal);
    }
    try {
        await chrome.windows.update(id, { state: 'minimized' });
    } catch (error) {
        if ((await getWindows()).some(current => current.id === id)) throw error;
    }
}

export async function minimizeWorkspace(screenId: number, journal: Journal): Promise<void> {
    for (const win of await getWindows()) {
        if (win.id !== screenId) await minimizeWindow(win, journal);
    }
    const screen = await chrome.windows.get(screenId, { populate: true });
    if (!isLockScreen(screen)) throw new Error('Lock window disappeared.');
    if (screen.state === 'minimized') await chrome.windows.update(screenId, { state: 'normal' });
    if (!screen.focused || screen.state === 'minimized') await chrome.windows.update(screenId, { focused: true });
}

export async function restoreWorkspace(journal: Journal): Promise<void> {
    const live = await getWindows();
    for (const snapshot of journal.windows) {
        const win = live.find(current => current.id === snapshot.id && !isLockScreen(current));
        if (!win || win.state !== 'minimized') continue;
        try {
            await chrome.windows.update(snapshot.id, { state: snapshot.state });
        } catch (error) {
            if ((await getWindows()).some(current => current.id === snapshot.id)) throw error;
        }
    }
    const focused = live.find(win => win.id === journal.focusedId && !isLockScreen(win));
    if (focused) await chrome.windows.update(focused.id!, { focused: true }).catch(() => undefined);
}

export async function closeScreens(): Promise<void> {
    for (const win of (await getWindows()).filter(isLockScreen)) {
        try {
            await chrome.windows.remove(win.id!);
        } catch (error) {
            if ((await getWindows()).some(current => current.id === win.id && isLockScreen(current))) throw error;
        }
    }
}

export async function recoverUnlockedWorkspace(): Promise<void> {
    const journal = await getJournal();
    await restoreWorkspace(journal);
    await closeScreens();
    await saveJournal(emptyJournal());
}
