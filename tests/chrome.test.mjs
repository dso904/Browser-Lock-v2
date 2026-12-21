import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import puppeteer from 'puppeteer-core';

const executablePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const password = 'integration-test-password';
const extensionDir = resolve('dist');
const until = async (condition, message, timeout = 15000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        const result = await condition();
        if (result) return result;
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error(message);
};

test('packaged browser extension: setup, lock, worker restart, unlock and window preservation', { timeout: 120000 }, async () => {
    assert.ok(existsSync(executablePath), 'Set CHROME_PATH to a Chrome binary.');
    const browser = await puppeteer.launch({
        executablePath, headless: process.env.CHROME_HEADED !== '1', pipe: true,
        enableExtensions: true, args: ['--no-first-run', '--no-default-browser-check'],
    });
    try {
        console.log('Chrome integration runtime:', await browser.version());
        const extension = await browser.installExtension(extensionDir);
        const root = `chrome-extension://${extension.id}/`;
        const options = await browser.newPage();
        await options.goto(root + 'options.html?setup=true');
        const message = (page, request) => page.evaluate(request => chrome.runtime.sendMessage(request), request);
        await options.waitForSelector('input[type=password]');
        const fields = await options.$$('input[type=password]');
        assert.equal(fields.length, 2);
        await options.bringToFront();
        await fields[0].type(password);
        await fields[1].type(password);
        await options.evaluate(() => document.querySelector('form').requestSubmit());
        await options.waitForFunction(() => /(?:[A-Z2-9]{4}-){5}[A-Z2-9]{4}/.test(document.body.innerText));
        assert.equal((await message(options, { action: 'getSettings' })).settings.passwordHash, 'configured');
        console.log('Setup UI verified');
        const second = await options.evaluate(() => chrome.windows.create({ url: 'about:blank', type: 'normal' }));
        const workspace = await options.evaluate(() => chrome.windows.getAll({ populate: true }));
        assert.ok(workspace.some(win => win.id === second.id));
        // Issue duplicate lock requests from one extension document.
        await options.evaluate(() => Promise.allSettled([
            chrome.runtime.sendMessage({ action: 'lock' }), chrome.runtime.sendMessage({ action: 'lock' }),
        ]));
        const findScreen = async () => browser.targets().find(target => target.url() === root + 'lockscreen.html')?.page();
        let screen = await until(findScreen, 'Lock screen was not created');
        console.log('Lock screen created');
        const state = await message(screen, { action: 'getState' });
        assert.equal(state.state.locked, true);
        const windows = await screen.evaluate(() => chrome.windows.getAll({ populate: true }));
        assert.equal(windows.filter(win => win.tabs?.some(tab => tab.url?.endsWith('/lockscreen.html'))).length, 1);
        for (const win of windows.filter(win => !win.tabs?.some(tab => tab.url?.endsWith('/lockscreen.html')))) {
            assert.equal(win.state, 'minimized');
        }
        const incorrect = await message(screen, { action: 'unlock', password: 'incorrect' });
        assert.equal(incorrect.success, false);
        assert.equal(incorrect.state.failedAttempts, 1);
        assert.equal((await message(options, { action: 'saveSettings', settings: { active: false } })).success, false);
        const cdp = await screen.createCDPSession();
        await cdp.send('ServiceWorker.enable');
        await cdp.send('ServiceWorker.stopAllWorkers');
        screen = await until(findScreen, 'Lock screen disappeared after service worker stop');
        assert.equal((await message(screen, { action: 'getState' })).state.failedAttempts, 1);
        console.log('Service worker restart verified');
        // Closing a lock screen is permitted and preserves the workspace.
        const screenId = await screen.evaluate(async () => (await chrome.windows.getCurrent()).id);
        await options.evaluate(id => chrome.windows.remove(id), screenId);
        await new Promise(resolve => setTimeout(resolve, 1200));
        assert.equal(await findScreen(), undefined);
        assert.equal((await message(options, { action: 'getState' })).state.locked, true);
        console.log('Popup close verified');
        const added = await options.evaluate(() => chrome.windows.create({ url: 'about:blank', type: 'normal' }));
        screen = await until(findScreen, 'Lock screen did not recover on a new window');
        await until(async () => (await screen.evaluate(id => chrome.windows.get(id), added.id)).state === 'minimized',
            'New window was not minimized');
        console.log('New-window guard verified');
        // A success may close the page before its response is delivered.
        await screen.waitForSelector('input[type=password]');
        await screen.bringToFront();
        await screen.type('input[type=password]', password);
        await screen.evaluate(() => document.querySelector('form').requestSubmit()).catch(() => undefined);
        await until(async () => (await message(options, { action: 'getState' })).state.locked === false, 'Unlock failed');
        await until(async () => !(await findScreen()), 'Lock screen did not close');
        const restored = await options.evaluate(() => chrome.windows.getAll({ populate: true }));
        assert.ok(restored.some(win => win.id === second.id));
        for (const original of workspace.filter(win => win.state !== 'minimized')) {
            const actual = restored.find(win => win.id === original.id);
            assert.ok(actual, 'Original window was closed');
            assert.equal(actual.state, original.state);
            assert.deepEqual(actual.tabs.map(tab => tab.id), original.tabs.map(tab => tab.id));
        }
    } finally {
        await browser.close();
    }
});


const cftPath = process.env.CHROME_FOR_TESTING_PATH;
test('Chrome for Testing: real profile restart, startup lock, persistent quarantine counters, ordinary exit', {
    timeout: 180000, skip: !cftPath && 'Set CHROME_FOR_TESTING_PATH for persistent-profile testing',
}, async () => {
    assert.ok(existsSync(cftPath), 'Chrome for Testing is unavailable.');
    const tempRoot = resolve(tmpdir());
    const profile = await mkdtemp(join(tempRoot, 'browser-lock-profile-'));
    const launch = () => puppeteer.launch({
        executablePath: cftPath, headless: true, pipe: true, userDataDir: profile,
        enableExtensions: true, args: ['--no-first-run', '--no-default-browser-check', '--load-extension=' + extensionDir],
    });
    const message = (page, request) => page.evaluate(request => chrome.runtime.sendMessage(request), request);
    let browser;
    try {
        browser = await launch();
        const target = await browser.waitForTarget(target => target.url().endsWith('/background.js') && target.url().startsWith('chrome-extension://'));
        const extensionRoot = target.url().slice(0, target.url().lastIndexOf('/') + 1);
        assert.ok(extensionRoot.startsWith('chrome-extension://'));
        let options = await browser.newPage();
        await options.goto(extensionRoot + 'options.html');
        const setup = await message(options, { action: 'setPassword', password });
        assert.equal((await message(options, { action: 'setTheme', theme: 'dark' })).success, true);
        assert.equal(setup.success, true, setup.error);
        assert.equal((await message(options, { action: 'saveSettings', settings: { autoLock: { active: true, startState: 'restore' } } })).success, true);
        await browser.close();
        browser = await launch();
        const findScreen = async () => browser.targets().find(target => target.url() === extensionRoot + 'lockscreen.html')?.page();
        let screen = await until(findScreen, 'Startup did not lock a real restarted profile', 45000);
        assert.equal((await message(screen, { action: 'getState' })).state.locked, true);
        await screen.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        assert.equal((await message(screen, { action: 'unlock', password: 'wrong' })).state.failedAttempts, 1);
        await browser.close();
        browser = await launch();
        screen = await until(findScreen, 'Persisted lock did not return after browser exit', 45000);
        assert.equal((await message(screen, { action: 'getState' })).state.failedAttempts, 1);
        await message(screen, { action: 'unlock', password }).catch(() => undefined);
        await until(async () => !(await findScreen()), 'Lock screen did not close after restart unlock');
        options = await browser.newPage();
        await options.goto(extensionRoot + 'options.html');
        assert.equal((await message(options, { action: 'getState' })).state.locked, false);
        assert.equal((await message(options, { action: 'saveSettings', settings: { autoLock: { active: false } } })).success, true);
        await browser.close();
        browser = await launch();
        options = await browser.newPage();
        await options.goto(extensionRoot + 'options.html');
        assert.equal((await message(options, { action: 'getState' })).state.locked, false);
        assert.equal(await findScreen(), undefined);
    } finally {
        if (browser) await browser.close();
        const resolvedProfile = resolve(profile);
        if (resolvedProfile.startsWith(tempRoot + sep) && resolvedProfile.split(sep).at(-1).startsWith('browser-lock-profile-')) {
            await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
        }
    }
});
