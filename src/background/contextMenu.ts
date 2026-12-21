import { dispatch } from './state.ts';
import { lock } from './lockManager.ts';

const MENU_ID = 'browserlock-lock-now';

export function registerContextMenu(): void {
    chrome.contextMenus.onClicked.addListener((info, tab) => {
        if (info.menuItemId === MENU_ID && !tab?.incognito) dispatch(() => lock('manual'));
    });
}

export async function createContextMenu(): Promise<void> {
    await chrome.contextMenus.removeAll();
    await new Promise<void>((resolve, reject) => {
        chrome.contextMenus.create({ id: MENU_ID, title: 'Lock Browser', contexts: ['all'] }, () => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve();
        });
    });
}
