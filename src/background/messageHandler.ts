import { enqueue } from './state.ts';
import { getSettings, getLockState, saveSettings, mergeSettings } from '../shared/storage.ts';
import { generateRecoveryCode, hashPassword, normalizeRecoveryCode, verifyPassword } from '../shared/crypto.ts';
import { lock, unlock } from './lockManager.ts';
import type { Settings, SettingsPatch } from '../shared/types.ts';

function publicSettings(settings: Settings): Settings {
    return {
        ...settings,
        passwordHash: settings.passwordHash ? 'configured' : null,
        recoveryCodeHash: settings.recoveryCodeHash ? 'configured' : null,
    };
}

function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid request.');
    return value as Record<string, unknown>;
}

function validatePatch(value: unknown, template: Record<string, unknown>): void {
    for (const [key, entry] of Object.entries(record(value))) {
        if (!Object.hasOwn(template, key)) throw new Error('Unknown setting.');
        const example = template[key];
        if (typeof example === 'object' && example !== null) {
            validatePatch(entry, record(example));
        } else if (typeof entry !== typeof example) {
            throw new Error('Invalid setting value.');
        }
    }
}

function validateSettings(settings: Settings): void {
    const integer = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
    if (!integer(settings.idleMode.duration, 1, 60) ||
        !integer(settings.quarantineMode.maxAttempts, 3, 10) ||
        !integer(settings.quarantineMode.hardLockDuration, 1, 30) ||
        !['new_tab', 'restore', 'url'].includes(settings.autoLock.startState) ||
        !['system', 'light', 'dark'].includes(settings.theme) ||
        settings.autoLock.startUrl.length > 2048) throw new Error('Invalid settings.');
}

async function handle(message: unknown, page: string) {
    const request = record(message);
    switch (request.action) {
        case 'getState': return { state: await getLockState() };
        case 'getSettings': return { settings: publicSettings(await getSettings()) };
        case 'isLocked': return { locked: (await getLockState()).locked };
        case 'setTheme': {
            if (page === 'lockscreen.html' || (await getLockState()).locked) {
                throw new Error('Unlock before changing the theme.');
            }
            if (request.theme !== 'light' && request.theme !== 'dark') throw new Error('Invalid theme.');
            const settings = await getSettings();
            await saveSettings({ ...settings, theme: request.theme });
            return { success: true };
        }
        case 'lock':
            return { success: await lock('manual') };
        case 'unlock':
            if (page !== 'lockscreen.html' || typeof request.password !== 'string' ||
                !request.password.length || request.password.length > 1024) throw new Error('Invalid unlock request.');
            return unlock(request.password, request.isRecoveryCode === true);
        case 'saveSettings': {
            if (page !== 'options.html' || (await getLockState()).locked) throw new Error('Unlock before changing settings.');
            const current = await getSettings();
            const { passwordHash: _password, recoveryCodeHash: _recovery, ...template } = current;
            validatePatch(request.settings, template);
            const updated = mergeSettings(current, request.settings as SettingsPatch);
            validateSettings(updated);
            if (updated.quarantineMode.clearHistory && !(await chrome.permissions.contains({ permissions: ['browsingData'] }))) {
                throw new Error('Browsing data permission is required.');
            }
            await saveSettings(updated);
            return { success: true, settings: publicSettings(updated) };
        }
        case 'setPassword': {
            if (page !== 'options.html' || (await getLockState()).locked) throw new Error('Unlock before changing credentials.');
            const current = await getSettings();
            if (typeof request.password !== 'string' || request.password.length < 8 || request.password.length > 1024) {
                throw new Error('Use a password between 8 and 1024 characters.');
            }
            if (current.passwordHash && (typeof request.currentPassword !== 'string' ||
                request.currentPassword.length > 1024 || !await verifyPassword(request.currentPassword, current.passwordHash))) {
                throw new Error('Current password is incorrect.');
            }
            const code = generateRecoveryCode();
            const updated = {
                ...current, active: true,
                passwordHash: await hashPassword(request.password),
                recoveryCodeHash: await hashPassword(normalizeRecoveryCode(code)),
            };
            await saveSettings(updated);
            return { success: true, settings: publicSettings(updated), recoveryCode: code };
        }
        default: throw new Error('Unknown request.');
    }
}

export function registerMessages(): void {
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
        const base = chrome.runtime.getURL('');
        if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(base) || sender.tab?.incognito) return false;
        const page = new URL(sender.url).pathname.slice(1);
        if (!['popup.html', 'options.html', 'lockscreen.html'].includes(page)) return false;
        void enqueue(() => handle(message, page)).then(respond, error => {
            respond({ success: false, error: error instanceof Error ? error.message : 'Operation failed.' });
        });
        return true;
    });
}
