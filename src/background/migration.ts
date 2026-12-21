import { isBareLegacyHash, wrapLegacyHash } from '../shared/crypto.ts';
import { getSettings, SETTINGS_KEY } from '../shared/storage.ts';

const SCHEMA_KEY = 'browserlock_settings_schema';
const CURRENT_SCHEMA = 2;

export async function migrateSettings(): Promise<void> {
    const result = await chrome.storage.local.get(SCHEMA_KEY);
    const version = result[SCHEMA_KEY] as number | undefined;
    if (version === CURRENT_SCHEMA) return;
    if (version !== undefined && version > CURRENT_SCHEMA) throw new Error('Settings require a newer extension version.');
    const settings = await getSettings();
    for (const key of ['passwordHash', 'recoveryCodeHash'] as const) {
        const hash = settings[key];
        if (hash && isBareLegacyHash(hash)) settings[key] = await wrapLegacyHash(hash);
    }
    // Require fresh consent for legacy destructive settings after the core upgrade.
    settings.quarantineMode.clearHistory = false;
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings, [SCHEMA_KEY]: CURRENT_SCHEMA });
}
