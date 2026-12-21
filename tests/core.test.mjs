import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { hashPassword, verifyPassword, generateRecoveryCode, normalizeRecoveryCode } from '../src/shared/crypto.ts';
import { getSettings, saveSettings, getLockState, saveLockState, mergeSettings } from '../src/shared/storage.ts';
import { DEFAULT_SETTINGS } from '../src/shared/types.ts';
import { enqueue, getJournal } from '../src/background/state.ts';
import { lock, unlock, reconcileLock, handleWindowRemoved } from '../src/background/lockManager.ts';
import { registerMessages } from '../src/background/messageHandler.ts';
import { migrateSettings } from '../src/background/migration.ts';
import { configureIdle, checkIdle } from '../src/background/idleHandler.ts';
import { registerWindowGuard } from '../src/background/windowGuard.ts';

const ROOT = 'chrome-extension://test/';
const PASSWORD = 'test-password-123';
const legacyHash = value => createHash('sha256').update(value).digest('hex');
const makeWindow = (id, state = 'normal', focused = false, url = 'https://example.com/') =>
    ({ id, type: 'normal', incognito: false, state, focused, tabs: [{ id: id * 10, windowId: id, url }] });

function event() {
    const listeners = [];
    return {
        addListener: listener => listeners.push(listener),
        emit: (...args) => listeners.map(listener => listener(...args)),
    };
}

function mockChrome() {
    const data = {};
    const session = {};
    const windows = new Map();
    const api = {
        data, session, windows, removed: [], cleared: 0, permission: false, failCreate: false, failGet: false,
        failUpdate: null, failCommit: false, idle: 'active', audible: false, notifications: 0, alarms: new Map(),
    };
    let next = 100;
    const area = source => ({
        get: async key => {
            if (api.failGet && source === data) throw new Error('storage unavailable');
            return { [key]: structuredClone(source[key]) };
        },
        set: async values => {
            if (api.failCommit && values.browserlock_lockstate?.locked === false) throw new Error('commit failed');
            Object.assign(source, structuredClone(values));
        },
        remove: async key => { delete source[key]; },
    });
    globalThis.chrome = {
        storage: { local: area(data), session: area(session) },
        runtime: { id: 'test', getURL: path => ROOT + path, onMessage: event() },
        windows: {
            WINDOW_ID_NONE: -1,
            getAll: async () => structuredClone([...windows.values()]),
            get: async id => {
                assert(windows.has(id), 'window missing');
                return structuredClone(windows.get(id));
            },
            create: async options => {
                if (api.failCreate) throw new Error('create failed');
                const win = { ...makeWindow(next++, options.state ?? 'normal', !!options.focused, options.url),
                    type: options.type ?? 'normal' };
                for (const current of windows.values()) if (win.focused) current.focused = false;
                windows.set(win.id, win);
                return structuredClone(win);
            },
            update: async (id, options) => {
                const win = windows.get(id);
                if (!win || api.failUpdate === id) throw new Error('update failed');
                if (options.focused) for (const current of windows.values()) current.focused = false;
                Object.assign(win, options);
                if (options.state === 'minimized') win.focused = false;
                return structuredClone(win);
            },
            remove: async id => { api.removed.push(id); windows.delete(id); },
            onCreated: event(), onRemoved: event(), onFocusChanged: event(), onBoundsChanged: event(),
        },
        idle: { setDetectionInterval: value => { api.interval = value; }, queryState: async () => api.idle },
        alarms: {
            get: async name => api.alarms.get(name),
            create: async (name, value) => api.alarms.set(name, value),
            clear: async name => api.alarms.delete(name),
        },
        notifications: { create: async () => { api.notifications++; }, clear: async () => true },
        tabs: {
            query: async () => api.audible ? [{ incognito: false }] : [],
            create: async ({ url, windowId }) => {
                const target = windows.get(windowId) ?? [...windows.values()].find(win => win.type === 'normal');
                if (target) target.tabs.push({ id: next++, windowId: target.id, url });
            },
            update: async () => {},
            onCreated: event(), onUpdated: event(), onAttached: event(),
        },
        permissions: { contains: async () => api.permission },
        browsingData: { remove: async () => { api.cleared++; } },
    };
    return api;
}

let api;
beforeEach(async () => {
    api = mockChrome();
    await saveSettings(mergeSettings(DEFAULT_SETTINGS, { passwordHash: legacyHash(PASSWORD) }));
    api.windows.set(1, makeWindow(1, 'maximized', true));
    api.windows.set(2, makeWindow(2, 'fullscreen'));
    api.windows.set(3, makeWindow(3, 'minimized'));
});

const screen = () => [...api.windows.values()].find(win => win.type === 'popup');
const flush = () => enqueue(async () => {});
const send = (action, page = 'options.html') => new Promise(resolve => {
    const results = chrome.runtime.onMessage.emit(action, { id: 'test', url: ROOT + page }, resolve);
    assert.equal(results[0], true);
});

test('salted verifiers are unique, verify Unicode, reject bad and legacy credentials', async () => {
    const value = 'password 🔐 with spaces ';
    const hash = await hashPassword(value);
    assert.match(hash, /^pbkdf2-sha256\$600000\$/);
    assert.notEqual(hash, await hashPassword(value));
    assert.equal(await verifyPassword(value, hash), true);
    assert.equal(await verifyPassword(value.trim(), hash), false);
    assert.equal(await verifyPassword(value, legacyHash(value)), true);
    assert.equal(await verifyPassword('incorrect', legacyHash(value)), false);
    assert.equal(await verifyPassword(value, 'pbkdf2-sha256$999999999$bad$bad'), false);
    const code = generateRecoveryCode();
    assert.match(code, /^(?:[A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
    assert.equal(normalizeRecoveryCode(code.toLowerCase()).length, 24);
});

test('concurrent lock requests share one popup; restore original states, tabs and legacy verifier', async () => {
    assert.deepEqual(await Promise.all([enqueue(() => lock('manual')), enqueue(() => lock('manual'))]), [true, true]);
    assert.equal(api.windows.size, 4);
    assert.equal(api.windows.get(1).state, 'minimized');
    assert.equal(api.windows.get(2).state, 'minimized');
    assert.deepEqual((await getJournal()).windows.map(win => win.id), [1, 2]);
    await reconcileLock(true);
    assert.deepEqual((await getJournal()).windows.map(win => win.id), [1, 2]);
    assert.equal((await unlock(PASSWORD)).success, true);
    assert.equal((await getLockState()).locked, false);
    assert.equal(api.windows.get(1).state, 'maximized');
    assert.equal(api.windows.get(2).state, 'fullscreen');
    assert.equal(api.windows.get(3).state, 'minimized');
    assert.equal(api.windows.get(1).tabs.length, 1);
    assert.match((await getSettings()).passwordHash, /^pbkdf2-sha256\$/);
    assert.equal(screen(), undefined);
    assert.equal(api.removed.some(id => id < 100), false);
});

test('lock screen creation failure rolls back without minimizing user windows', async () => {
    api.failCreate = true;
    await assert.rejects(lock('manual'), /create failed/);
    assert.equal((await getLockState()).locked, false);
    assert.equal(api.windows.get(1).state, 'maximized');
    assert.equal((await getJournal()).windows.length, 0);
});

test('partial minimization failure restores prior windows and allows retry', async () => {
    api.failUpdate = 2;
    await assert.rejects(lock('manual'), /update failed/);
    assert.equal((await getLockState()).locked, false);
    assert.equal(api.windows.get(1).state, 'maximized');
    assert.equal(screen(), undefined);
    api.failUpdate = null;
    assert.equal(await lock('manual'), true);
});

test('failed unlock commit keeps lock durable and re-minimizes workspace', async () => {
    await lock('manual');
    api.failCommit = true;
    await assert.rejects(unlock(PASSWORD), /commit failed/);
    assert.equal((await getLockState()).locked, true);
    assert.equal(api.windows.get(1).state, 'minimized');
    api.failCommit = false;
    assert.equal((await unlock(PASSWORD)).success, true);
});

test('storage failure is propagated instead of reporting unlocked', async () => {
    api.failGet = true;
    await assert.rejects(getLockState(), /storage unavailable/);
    await assert.rejects(lock('manual'), /storage unavailable/);
    assert.equal(screen(), undefined);
});

test('closing lock screen keeps tabs intact; passive worker wake does not recreate it', async () => {
    await lock('manual');
    const id = screen().id;
    api.windows.delete(id);
    await handleWindowRemoved(id);
    await reconcileLock();
    assert.equal(screen(), undefined);
    assert.equal((await getLockState()).locked, true);
    assert.equal(api.windows.size, 3);
    await reconcileLock(true);
    assert.ok(screen());
    assert.equal((await unlock(PASSWORD)).success, true);
});

test('closing all windows allows exit and startup lock waits for window creation', async () => {
    api.windows.clear();
    assert.equal(await lock('idle'), false);
    assert.equal(await lock('startup'), true);
    assert.equal(api.windows.size, 0);
    await reconcileLock();
    assert.equal(api.windows.size, 0);
    api.windows.set(8, makeWindow(8, 'normal', true));
    await reconcileLock(true);
    assert.equal(api.windows.get(8).state, 'minimized');
    assert.equal((await unlock(PASSWORD)).success, true);
    assert.equal(api.windows.get(8).tabs.length, 2);
});

test('persisted lock is recovered across simulated profile restart without reusing stale IDs', async () => {
    await lock('manual');
    for (const key of Object.keys(api.session)) delete api.session[key];
    api.windows.clear();
    api.windows.set(1, makeWindow(1, 'normal', true));
    await reconcileLock();
    assert.ok(screen());
    assert.equal((await getJournal()).startup, true);
    assert.deepEqual((await getJournal()).windows, [{ id: 1, state: 'normal' }]);
    assert.equal((await unlock(PASSWORD)).success, true);
    assert.equal(api.windows.get(1).state, 'normal');
});

test('new window and tab events preserve work, then restore added windows', async () => {
    registerWindowGuard();
    await lock('manual');
    api.windows.set(4, makeWindow(4, 'normal', true));
    chrome.windows.onCreated.emit(api.windows.get(4));
    chrome.tabs.onCreated.emit(api.windows.get(4).tabs[0]);
    await flush();
    assert.equal(api.windows.get(4).state, 'minimized');
    assert.equal(api.windows.get(4).tabs.length, 1);
    assert.equal((await unlock(PASSWORD)).success, true);
    assert.equal(api.windows.get(4).state, 'normal');
});

test('quarantine counts serialized attempts, expires, and invokes optional deletion once', async () => {
    const settings = await getSettings();
    await saveSettings(mergeSettings(settings, { quarantineMode: { active: true, maxAttempts: 3,
        hardLockDuration: 1, clearHistory: true, clearOptions: { history: true } } }));
    api.permission = true;
    await lock('manual');
    const results = await Promise.all(Array.from({ length: 4 }, () => enqueue(() => unlock('wrong'))));
    assert.equal(results.every(result => !result.success), true);
    assert.equal((await getLockState()).failedAttempts, 3);
    assert.equal(api.cleared, 1);
    assert.equal((await unlock(PASSWORD)).success, false);
    await saveLockState({ ...(await getLockState()), hardLockedUntil: Date.now() - 1 });
    assert.equal((await unlock('wrong')).state.failedAttempts, 1);
    assert.equal((await unlock(PASSWORD)).success, true);
});

test('recovery code is consumed atomically; new credentials can be created afterward', async () => {
    const code = 'ABCD-EFGH-JKLM';
    await saveSettings(mergeSettings(await getSettings(), { recoveryCodeHash: legacyHash(normalizeRecoveryCode(code)) }));
    await lock('manual');
    assert.equal((await unlock(code.toLowerCase(), true)).success, true);
    assert.equal((await getSettings()).passwordHash, null);
    assert.equal((await getSettings()).recoveryCodeHash, null);
    registerMessages();
    const setup = await send({ action: 'setPassword', password: 'new-password-123' });
    assert.equal(setup.success, true);
    assert.ok(setup.recoveryCode);
    assert.equal(setup.settings.passwordHash, 'configured');
    assert.equal(await lock('manual'), true);
    assert.equal((await unlock(code, true)).success, false);
    assert.equal((await unlock('new-password-123')).success, true);
});

test('message boundary validates senders, rejects credential writes and locked settings changes', async () => {
    registerMessages();
    const result = await send({ action: 'getSettings' });
    assert.equal(result.settings.passwordHash, 'configured');
    assert.equal((await send({ action: 'saveSettings', settings: { passwordHash: null } })).success, false);
    assert.equal((await send({ action: 'setPassword', password: 'new-password-123', currentPassword: 'wrong' })).success, false);
    assert.equal((await send({ action: 'saveSettings', settings: { idleMode: { duration: 0 } } })).success, false);
    const responses = await Promise.all([
        send({ action: 'saveSettings', settings: { idleMode: { active: true } } }),
        send({ action: 'saveSettings', settings: { idleMode: { duration: 17 } } }),
    ]);
    assert.equal(responses.every(response => response.success), true);
    assert.deepEqual((await getSettings()).idleMode, { active: true, duration: 17, notify: true });
    assert.equal((await send({ action: 'lock' }, 'popup.html')).success, true);
    assert.equal((await send({ action: 'saveSettings', settings: { active: false } })).success, false);
    assert.equal((await send({ action: 'unlock', password: PASSWORD }, 'options.html')).success, false);
    assert.deepEqual(chrome.runtime.onMessage.emit({ action: 'getSettings' }, { id: 'other', url: 'https://example.com' }, () => {}), [false]);
    assert.equal((await send({ action: 'unlock', password: PASSWORD }, 'lockscreen.html')).success, true);
});


test('legacy upgrade wraps both verifiers, preserves settings, and requires fresh deletion consent', async () => {
    const code = 'ABCD-EFGH-JKLM';
    await saveSettings(mergeSettings(await getSettings(), {
        recoveryCodeHash: legacyHash(normalizeRecoveryCode(code)),
        autoLock: { active: true },
        quarantineMode: { active: true, clearHistory: true },
    }));
    await migrateSettings();
    const settings = await getSettings();
    assert.match(settings.passwordHash, /^pbkdf2-sha256-legacy\$/);
    assert.match(settings.recoveryCodeHash, /^pbkdf2-sha256-legacy\$/);
    assert.equal(await verifyPassword(PASSWORD, settings.passwordHash), true);
    assert.equal(await verifyPassword(normalizeRecoveryCode(code), settings.recoveryCodeHash), true);
    assert.equal(settings.autoLock.active, true);
    assert.equal(settings.quarantineMode.clearHistory, false);
    await migrateSettings();
    assert.equal((await getSettings()).passwordHash, settings.passwordHash);
    await lock('manual');
    assert.equal((await unlock(PASSWORD)).success, true);
    assert.match((await getSettings()).passwordHash, /^pbkdf2-sha256\$/);
});

test('legacy orphaned lock without credentials recovers rather than trapping users', async () => {
    await saveSettings(mergeSettings(await getSettings(), { passwordHash: null }));
    await saveLockState({ locked: true, lockedAt: 1, failedAttempts: 0, hardLockedUntil: null });
    await reconcileLock();
    assert.equal((await getLockState()).locked, false);
    assert.equal(screen(), undefined);
});

test('no incognito windows are minimized, restored or closed', async () => {
    api.windows.set(7, { ...makeWindow(7, 'normal'), incognito: true });
    await lock('manual');
    assert.equal(api.windows.get(7).state, 'normal');
    await unlock(PASSWORD);
    assert.equal(api.windows.get(7).state, 'normal');
    assert.equal(api.removed.includes(7), false);
});

test('idle settings can be enabled live; warnings cancel on activity and audible media', async () => {
    await configureIdle();
    assert.equal(api.alarms.size, 0);
    await saveSettings(mergeSettings(await getSettings(), { idleMode: { active: true, duration: 2, notify: true } }));
    await configureIdle();
    assert.equal(api.interval, 120);
    assert.equal(api.alarms.size, 1);
    api.idle = 'idle';
    api.audible = true;
    await checkIdle();
    assert.equal(api.notifications, 0);
    assert.equal((await getLockState()).locked, false);
    api.audible = false;
    await checkIdle();
    assert.equal(api.notifications, 1);
    assert.ok(api.session.browserlock_idle_deadline);
    api.idle = 'active';
    await checkIdle();
    assert.equal(api.session.browserlock_idle_deadline, undefined);
    assert.equal((await getLockState()).locked, false);
});

test('persisted idle warning survives worker reconfiguration; expiry rechecks current state', async () => {
    await saveSettings(mergeSettings(await getSettings(), { idleMode: { active: true, notify: true } }));
    api.session.browserlock_idle_deadline = Date.now() - 1;
    api.idle = 'idle';
    await configureIdle(false);
    await checkIdle();
    assert.equal((await getLockState()).locked, true);
    assert.equal(api.session.browserlock_idle_deadline, undefined);
    await unlock(PASSWORD);
});

test('system screen lock is immediate even with audio; empty profile never opens a lock window from idle', async () => {
    await saveSettings(mergeSettings(await getSettings(), { idleMode: { active: true } }));
    api.idle = 'locked';
    api.audible = true;
    await checkIdle();
    assert.equal((await getLockState()).locked, true);
    await unlock(PASSWORD);
    api.windows.clear();
    await checkIdle();
    assert.equal((await getLockState()).locked, false);
    assert.equal(api.windows.size, 0);
});

test('default cooldown protects authentication even with optional quarantine disabled', async () => {
    await lock('manual');
    const failures = await Promise.all(Array.from({ length: 6 }, () => enqueue(() => unlock('incorrect'))));
    assert.equal(failures.every(result => !result.success), true);
    const state = await getLockState();
    assert.equal(state.failedAttempts, 5);
    assert.ok(state.hardLockedUntil > Date.now());
    assert.equal((await unlock(PASSWORD)).success, false);
    await saveLockState({ ...state, hardLockedUntil: Date.now() - 1 });
    assert.equal((await unlock(PASSWORD)).success, true);
});

test('maintenance alarm exists only for idle protection, startup protection or an active lock', async () => {
    await configureIdle();
    assert.equal(api.alarms.size, 0);
    await saveSettings(mergeSettings(await getSettings(), { autoLock: { active: true } }));
    await configureIdle();
    assert.equal(api.alarms.size, 1);
    await saveSettings(mergeSettings(await getSettings(), { autoLock: { active: false } }));
    await configureIdle();
    assert.equal(api.alarms.size, 0);
    await lock('manual');
    await configureIdle(false);
    assert.equal(api.alarms.size, 1);
    await unlock(PASSWORD);
    await configureIdle(false);
    assert.equal(api.alarms.size, 0);
});

test('theme changes affect only appearance and are validated and serialized', async () => {
    registerMessages();
    const baseline = await getSettings();
    const state = await getLockState();
    const session = structuredClone(api.session);
    assert.equal((await send({ action: 'setTheme', theme: 'invalid' })).success, false);
    assert.equal((await send({ action: 'setTheme', theme: 'dark' }, 'lockscreen.html')).success, false);
    assert.equal((await send({ action: 'setTheme', theme: 'light', settings: { active: false } }, 'popup.html')).success, true);
    assert.deepEqual(await getSettings(), { ...baseline, theme: 'light' });
    const results = await Promise.all([
        send({ action: 'setTheme', theme: 'dark' }),
        send({ action: 'setTheme', theme: 'light' }, 'popup.html'),
        send({ action: 'setTheme', theme: 'dark' }),
    ]);
    assert.ok(results.every(result => result.success));
    assert.deepEqual(await getSettings(), { ...baseline, theme: 'dark' });
    assert.deepEqual(await getLockState(), state);
    assert.deepEqual(api.session, session);
    assert.equal((await send({ action: 'saveSettings', settings: { active: false } }, 'popup.html')).success, false);
    await send({ action: 'lock' });
    assert.equal((await send({ action: 'setTheme', theme: 'light' }, 'popup.html')).success, false);
    assert.equal((await send({ action: 'setTheme', theme: 'light' })).success, false);
    assert.equal((await getSettings()).theme, 'dark');
});
