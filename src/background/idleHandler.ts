import { getSettings, getLockState } from '../shared/storage.ts';
import { lock, reconcileLock } from './lockManager.ts';
import { dispatch } from './state.ts';
import { getWindows, isLockScreen } from './windowUtils.ts';

const ALARM = 'browserlock-maintenance';
const WARNING = 'browserlock-idle-warning';
const PENDING = 'browserlock_idle_deadline';
let timer: ReturnType<typeof setTimeout> | undefined;

async function cancelWarning(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    await chrome.storage.session.remove(PENDING);
    await chrome.notifications.clear(WARNING).catch(() => undefined);
}

export async function configureIdle(resetWarning = true): Promise<void> {
    const settings = await getSettings();
    if (resetWarning) await cancelWarning();
    const idleEnabled = settings.active && !!settings.passwordHash && settings.idleMode.active;
    const startupEnabled = settings.active && !!settings.passwordHash && settings.autoLock.active;
    const protectedSession = (await getLockState()).locked;
    if (!idleEnabled) await cancelWarning();
    else chrome.idle.setDetectionInterval(settings.idleMode.duration * 60);
    if (!idleEnabled && !startupEnabled && !protectedSession) {
        await chrome.alarms.clear(ALARM);
        return;
    }
    // The alarm is also a lifecycle fallback for opted-in startup protection and active locks.
    if (!await chrome.alarms.get(ALARM)) await chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
}

export async function checkIdle(): Promise<void> {
    const settings = await getSettings();
    if (!settings.active || !settings.passwordHash || !settings.idleMode.active ||
        (await getLockState()).locked || !(await getWindows()).some(win => !isLockScreen(win))) {
        await cancelWarning();
        return;
    }
    const state = await chrome.idle.queryState(settings.idleMode.duration * 60);
    if (state === 'locked') {
        await cancelWarning();
        await lock('idle');
        return;
    }
    if (state === 'active' || (await chrome.tabs.query({ audible: true })).some(tab => !tab.incognito)) {
        await cancelWarning();
        return;
    }
    if (!settings.idleMode.notify) {
        await lock('idle');
        return;
    }
    const data = await chrome.storage.session.get(PENDING);
    const deadline = data[PENDING] as number | undefined;
    if (deadline && Date.now() >= deadline) {
        await cancelWarning();
        await lock('idle');
        return;
    }
    if (!deadline) {
        await chrome.storage.session.set({ [PENDING]: Date.now() + 5000 });
        await chrome.notifications.create(WARNING, {
            type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon-48.png'),
            title: 'Browser Lock', message: 'Locking in 5 seconds due to inactivity.',
        }).catch(() => undefined);
    }
    clearTimeout(timer);
    timer = setTimeout(() => dispatch(checkIdle), Math.max(0, (deadline ?? Date.now() + 5000) - Date.now()));
}

export function registerIdle(): void {
    chrome.idle.onStateChanged.addListener(() => dispatch(checkIdle));
    chrome.alarms.onAlarm.addListener(alarm => {
        if (alarm.name === ALARM) dispatch(async () => {
            if ((await getLockState()).locked) await reconcileLock();
            await checkIdle();
        });
    });
    chrome.tabs.onUpdated.addListener((_id, change) => {
        if (change.audible !== undefined) dispatch(checkIdle);
    });
}
