import { dispatch } from './state.ts';
import { getSettings, saveSettings, SETTINGS_KEY, LOCK_KEY } from '../shared/storage.ts';
import { lock, reconcileLock } from './lockManager.ts';
import { registerWindowGuard } from './windowGuard.ts';
import { registerIdle, configureIdle } from './idleHandler.ts';
import { registerContextMenu, createContextMenu } from './contextMenu.ts';
import { migrateSettings } from './migration.ts';
import { registerMessages } from './messageHandler.ts';

// All listeners are registered synchronously, before any storage or Chrome API await.
registerWindowGuard();
registerMessages();
registerContextMenu();
registerIdle();

chrome.commands.onCommand.addListener(command => dispatch(async () => {
    if (command === 'lock_browser' && (await getSettings()).shortcutLock.active) await lock('manual');
}));

chrome.runtime.onInstalled.addListener(details => dispatch(async () => {
    await createContextMenu();
    await chrome.storage.local.remove('browserlock_ui_edition');
    if (details.reason === 'install') {
        await chrome.tabs.create({ url: chrome.runtime.getURL('options.html?setup=true') });
    }
}));

const STARTUP_KEY = 'browserlock_startup_handled';

async function handleProfileStartup(): Promise<void> {
    const session = await chrome.storage.session.get(STARTUP_KEY);
    if (session[STARTUP_KEY]) return;
    await chrome.storage.session.set({ [STARTUP_KEY]: true });
    if ((await getSettings()).autoLock.active) await lock('startup');
}

chrome.runtime.onStartup.addListener(() => dispatch(handleProfileStartup));

// Chrome 157 adds a lifecycle event which also covers extension loading during startup.
chrome.runtime.onExtensionLoaded?.addListener(details => {
    if (details.reason === 'startup' || details.reason === 'browser_update') dispatch(handleProfileStartup);
});

chrome.storage.local.onChanged.addListener(changes => {
    if (changes[SETTINGS_KEY]) dispatch(configureIdle);
    else if (changes[LOCK_KEY]) dispatch(() => configureIdle(false));
});

chrome.permissions.onRemoved.addListener(removed => {
    if (removed.permissions?.includes('browsingData')) dispatch(async () => {
        const settings = await getSettings();
        if (settings.quarantineMode.clearHistory) {
            settings.quarantineMode.clearHistory = false;
            await saveSettings(settings);
        }
    });
});

dispatch(() => chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }));
dispatch(migrateSettings);
// Handle startup even when the browser loads the worker after its startup event.
dispatch(handleProfileStartup);
dispatch(() => reconcileLock());
dispatch(() => configureIdle(false));
