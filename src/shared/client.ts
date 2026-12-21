import type { Settings, SettingsPatch } from './types.ts';

type Response = { success?: boolean; error?: string; settings?: Settings; recoveryCode?: string };

async function request(message: object): Promise<Response> {
    const response = await chrome.runtime.sendMessage(message) as Response | undefined;
    if (!response || response.success === false) throw new Error(response?.error || 'Browser Lock is unavailable.');
    return response;
}

export async function getSettings(): Promise<Settings> {
    const response = await request({ action: 'getSettings' });
    if (!response.settings) throw new Error('Settings unavailable.');
    return response.settings;
}

export async function saveSettings(settings: SettingsPatch): Promise<Settings> {
    const response = await request({ action: 'saveSettings', settings });
    if (!response.settings) throw new Error('Settings unavailable.');
    return response.settings;
}

export async function setPassword(password: string, currentPassword = '') {
    const response = await request({ action: 'setPassword', password, currentPassword });
    if (!response.settings || !response.recoveryCode) throw new Error('Credential setup failed.');
    return { settings: response.settings, recoveryCode: response.recoveryCode };
}
