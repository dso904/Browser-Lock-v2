import { getSettings } from './client';
import type { LockState, Settings } from './types';

export { saveSettings, setPassword } from './client';
export type { LockState, Settings, SettingsPatch } from './types';

export interface Snapshot {
    settings: Settings;
    state: LockState;
}

interface ActionResponse {
    success?: boolean;
    error?: string;
    state?: LockState;
    remainingAttempts?: number;
}

export async function readSnapshot(): Promise<Snapshot> {
    if (!globalThis.chrome?.runtime?.sendMessage) throw new Error('Open Browser Lock from Chrome to use this interface.');
    const [settings, response] = await Promise.all([
        getSettings(),
        chrome.runtime.sendMessage({ action: 'getState' }) as Promise<ActionResponse>,
    ]);
    if (!response?.state) throw new Error(response?.error || 'Could not read browser lock status.');
    return { state: response.state, settings };
}

export async function lockBrowser(): Promise<void> {
    const response = await chrome.runtime.sendMessage({ action: 'lock' }) as ActionResponse;
    if (!response?.success) throw new Error(response?.error || 'Could not lock the browser. Check your settings and try again.');
}

export async function unlockBrowser(password: string, isRecoveryCode: boolean): Promise<ActionResponse> {
    const response = await chrome.runtime.sendMessage({ action: 'unlock', password, isRecoveryCode }) as ActionResponse;
    if (!response) throw new Error('No response from Browser Lock.');
    return response;
}

export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
    return error instanceof Error ? error.message : fallback;
}

export async function openSettings(setup = false): Promise<void> {
    if (setup) await chrome.tabs.create({ url: chrome.runtime.getURL('options.html?setup=true') });
    else await chrome.runtime.openOptionsPage();
}


export async function setTheme(theme: 'light' | 'dark'): Promise<void> {
    const response = await chrome.runtime.sendMessage({ action: 'setTheme', theme }) as ActionResponse;
    if (!response?.success) throw new Error(response?.error || 'Could not change the theme.');
}
