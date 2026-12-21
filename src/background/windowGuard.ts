import { dispatch, getJournal, saveJournal } from './state.ts';
import { getLockState } from '../shared/storage.ts';
import { getWindows, isLockScreen, minimizeWindow } from './windowUtils.ts';
import { reconcileLock, handleWindowRemoved } from './lockManager.ts';

// Chrome can focus a remaining window automatically when a popup closes.
// Allow the close sequence to settle before treating focus as a new request.
const CLOSE_GRACE_MS = 750;
const createdWindows = new Set<number>();
let pending = false;

function requestReconcile(windowId?: number): void {
    if (windowId !== undefined) createdWindows.add(windowId);
    if (pending) return;
    pending = true;
    dispatch(async () => {
        pending = false;
        const requested = new Set(createdWindows);
        createdWindows.clear();
        if (!(await getLockState()).locked) return;
        const windows = await getWindows();
        if (!windows.length) return;
        const journal = await getJournal();
        const screen = windows.find(isLockScreen);
        const newWorkspace = windows.some(win => requested.has(win.id!) && !isLockScreen(win) && win.state !== 'minimized');
        const screenNavigated = journal.screenId !== null &&
            windows.some(win => win.id === journal.screenId && !isLockScreen(win));
        if (screen && windows.every(win => isLockScreen(win) || win.state === 'minimized') &&
            screen.state !== 'minimized') return;
        await reconcileLock(newWorkspace || screenNavigated);
    });
}

export function registerWindowGuard(): void {
    chrome.windows.onCreated.addListener(win => {
        if (!win.incognito && win.id !== undefined) requestReconcile(win.id);
    });
    chrome.windows.onBoundsChanged.addListener(win => {
        if (!win.incognito && win.state !== 'minimized') requestReconcile();
    });
    chrome.windows.onRemoved.addListener(id => dispatch(() => handleWindowRemoved(id)));
    chrome.windows.onFocusChanged.addListener(id => {
        if (id === chrome.windows.WINDOW_ID_NONE) return;
        const eventTime = Date.now();
        dispatch(async () => {
            if (!(await getLockState()).locked) return;
            const windows = await getWindows();
            const win = windows.find(current => current.id === id && current.focused);
            if (!win || isLockScreen(win)) return;
            const journal = await getJournal();
            // A vanished screen can be observed before onRemoved is delivered.
            if (journal.screenId !== null && !windows.some(current => current.id === journal.screenId)) {
                journal.screenId = null;
                journal.dismissedAt = Date.now();
                await saveJournal(journal);
            }
            if (journal.dismissedAt !== null && eventTime - journal.dismissedAt < CLOSE_GRACE_MS) {
                if (win.state !== 'minimized') await minimizeWindow(win, journal);
                return;
            }
            await reconcileLock(true);
        });
    });
    chrome.tabs.onCreated.addListener(tab => {
        if (!tab.incognito) requestReconcile(tab.windowId);
    });
    chrome.tabs.onUpdated.addListener((_id, change, tab) => {
        if (!tab.incognito && (change.url || change.status === 'complete')) requestReconcile();
    });
    chrome.tabs.onAttached.addListener((_id, info) => requestReconcile(info.newWindowId));
}
