import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const executablePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const password = 'ui-test-password-123';
const replacement = 'ui-replacement-password-456';

async function until(action, message, timeout = 15000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        const value = await action();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(message);
}

const send = (page, request) => page.evaluate(request => chrome.runtime.sendMessage(request), request);
const settings = async page => (await send(page, { action: 'getSettings' })).settings;
const state = async page => (await send(page, { action: 'getState' })).state;

async function clickText(page, text) {
    const handle = await page.waitForFunction(text => Array.from(document.querySelectorAll('button')).find(button =>
        button.innerText.trim() === text && !button.disabled && button.getBoundingClientRect().width > 0), {}, text);
    await handle.asElement().click();
    await handle.dispose();
}

async function toggle(page, label) {
    const handle = await page.waitForFunction(label => {
        const row = Array.from(document.querySelectorAll('label.toggle-row')).find(row => row.querySelector('.control-label')?.textContent === label);
        const input = row?.querySelector('input');
        return input && !input.disabled ? input : false;
    }, {}, label);
    await handle.asElement().click();
    await handle.dispose();
}

async function fill(page, selector, value) {
    await page.waitForSelector(selector);
    await page.click(selector);
    await page.keyboard.down('Control');
    await page.keyboard.press('A');
    await page.keyboard.up('Control');
    await page.keyboard.press('Backspace');
    await page.type(selector, value);
    assert.equal(await page.$eval(selector, (input, expected) => input.value === expected, value), true, 'Input was not filled correctly');
}

async function assertNoOverflow(page, label) {
    const geometry = await page.evaluate(() => ({
        width: innerWidth, scroll: document.documentElement.scrollWidth,
        height: innerHeight, scrollHeight: document.documentElement.scrollHeight,
    }));
    assert.ok(geometry.scroll <= geometry.width + 1, `${label} horizontal overflow: ${JSON.stringify(geometry)}`);
    return geometry;
}

test('production UI: setup, all settings, native popup, cooldown, recovery, responsive layouts', { timeout: 180000 }, async () => {
    const browser = await puppeteer.launch({
        executablePath, headless: process.env.CHROME_HEADED !== '1', pipe: true, defaultViewport: null,
        enableExtensions: true, args: ['--no-first-run', '--no-default-browser-check'],
    });
    const pageErrors = [];
    const observe = page => page.on('pageerror', error => pageErrors.push(error.message));
    try {
        const extension = await browser.installExtension(resolve('dist'));
        const root = `chrome-extension://${extension.id}/`;
        const options = await browser.newPage();
        observe(options);
        await options.setViewport({ width: 1440, height: 980 });
        await options.goto(root + 'options.html?setup=true');
        await options.waitForSelector('#new-password');
        await options.bringToFront();
        await options.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
        await fill(options, '#new-password', password);
        await options.click('[aria-label="Switch to dark mode"]');
        await options.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        assert.equal(await options.$eval('#new-password', input => input.value.length), password.length);
        await options.click('[aria-label="Switch to light mode"]');
        await options.waitForFunction(() => document.documentElement.dataset.theme === 'light');
        await options.click('[aria-label="Show master password"]');
        assert.equal(await options.$eval('#new-password', input => input.type), 'text');
        await options.click('[aria-label="Hide master password"]');
        await fill(options, '#confirm-password', 'mismatch-password');
        await clickText(options, 'Create password');
        await options.waitForFunction(() => document.querySelector('[role=alert]')?.textContent.includes('do not match'));
        await fill(options, '#confirm-password', password);
        await clickText(options, 'Create password');
        await options.waitForSelector('[data-testid=recovery-code]');
        const initialCode = await options.$eval('[data-testid=recovery-code]', element => element.textContent);
        assert.match(initialCode, /^(?:[A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
        await options.click('[aria-label="Switch to dark mode"]');
        await options.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        assert.equal(await options.$eval('[data-testid=recovery-code]', element => element.textContent), initialCode);
        // Clipboard is user-initiated; an unavailable clipboard has its own feedback.
        await clickText(options, 'Copy');
        await options.waitForFunction(() => document.body.innerText.includes('Copied') || document.body.innerText.includes('Copy is unavailable'));
        await clickText(options, "I've saved my recovery code");
        await options.waitForSelector('.overview-hero');
        assert.equal((await settings(options)).passwordHash, 'configured');
        await assertNoOverflow(options, 'desktop dashboard');
        console.log('setup and recovery acknowledgment verified');

        await toggle(options, 'Protection enabled');
        await until(async () => !(await settings(options)).active, 'Master toggle did not persist');
        await toggle(options, 'Protection enabled');
        await until(async () => (await settings(options)).active, 'Master toggle did not re-enable');
        await toggle(options, 'Keyboard shortcut');
        await until(async () => !(await settings(options)).shortcutLock.active, 'Shortcut setting did not persist');
        await toggle(options, 'Keyboard shortcut');
        await until(async () => (await settings(options)).shortcutLock.active, 'Shortcut re-enable did not persist');

        await clickText(options, 'Auto-lock');
        await toggle(options, 'Lock on startup');
        await until(async () => (await settings(options)).autoLock.active, 'Startup setting did not persist');
        await options.waitForSelector('#start-state');
        await options.select('#start-state', 'url');
        await options.waitForSelector('#startup-url');
        await fill(options, '#startup-url', 'ftp://example.com');
        await clickText(options, 'Save URL');
        await options.waitForFunction(() => document.body.innerText.includes('valid HTTP or HTTPS'));
        await fill(options, '#startup-url', 'https://example.invalid/path');
        await clickText(options, 'Save URL');
        await until(async () => (await settings(options)).autoLock.startUrl === 'https://example.invalid/path', 'Startup URL did not persist');
        await options.select('#start-state', 'restore');
        await until(async () => (await settings(options)).autoLock.startState === 'restore', 'Restore mode did not persist');
        await toggle(options, 'Lock after inactivity');
        await until(async () => (await settings(options)).idleMode.active, 'Idle setting did not persist');
        await options.waitForSelector('[aria-label="Increase idle duration"]:not(:disabled)');
        await options.click('[aria-label="Increase idle duration"]');
        await until(async () => (await settings(options)).idleMode.duration === 6, 'Idle duration did not persist');
        await fill(options, '#idle-duration', '12');
        await options.keyboard.press('Tab');
        await until(async () => (await settings(options)).idleMode.duration === 12, 'Typed idle duration did not persist');
        await toggle(options, 'Lock warning');
        await until(async () => !(await settings(options)).idleMode.notify, 'Warning preference did not persist');
        await toggle(options, 'Lock after inactivity');
        await until(async () => !(await settings(options)).idleMode.active, 'Idle lock was not disabled');
        console.log('startup, idle and quick-lock controls verified');

        await clickText(options, 'Quarantine');
        await toggle(options, 'Custom quarantine');
        await until(async () => (await settings(options)).quarantineMode.active, 'Quarantine did not enable');
        await options.waitForSelector('[aria-label="Decrease failed attempts"]:not(:disabled)');
        await options.click('[aria-label="Decrease failed attempts"]');
        await until(async () => (await settings(options)).quarantineMode.maxAttempts === 4, 'Attempt limit did not persist');
        await options.waitForSelector('[aria-label="Decrease quarantine duration"]:not(:disabled)');
        await options.click('[aria-label="Decrease quarantine duration"]');
        await until(async () => (await settings(options)).quarantineMode.hardLockDuration === 4, 'Duration did not persist');
        await toggle(options, 'Clear browsing data');
        await options.waitForSelector('.confirmation-box');
        await clickText(options, 'Cancel');
        assert.equal((await settings(options)).quarantineMode.clearHistory, false);
        // Exercise denial feedback without clearing any data or invoking a native permission dialog.
        await options.evaluate(() => { chrome.permissions.request = async () => false; });
        await toggle(options, 'Clear browsing data');
        await clickText(options, 'Enable clearing');
        await options.waitForFunction(() => document.body.innerText.includes('did not grant browsing-data permission'));
        assert.equal((await settings(options)).quarantineMode.clearHistory, false);
        await clickText(options, 'Cancel');
        await toggle(options, 'Custom quarantine');
        await until(async () => !(await settings(options)).quarantineMode.active, 'Quarantine did not disable');
        console.log('quarantine configuration and simulated denial verified');

        const priorSettings = await settings(options);
        await options.click('[aria-label="Switch to light mode"]');
        await options.waitForFunction(() => document.documentElement.dataset.theme === 'light');
        assert.equal(await options.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()), '#edf1f1');
        assert.deepEqual(await settings(options), { ...priorSettings, theme: 'light' });
        await options.reload();
        await options.waitForSelector('.overview-hero');
        assert.equal(await options.evaluate(() => document.documentElement.dataset.theme), 'light');
        const other = await browser.newPage();
        await other.goto(root + 'options.html');
        await other.waitForSelector('.overview-hero');
        await options.bringToFront();
        await options.click('[aria-label="Switch to dark mode"]');
        await options.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        await other.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        assert.equal(await options.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()), '#0b1018');
        await other.close();
        await options.setViewport({ width: 360, height: 740 });
        for (const section of ['Overview', 'Auto-lock', 'Password & recovery', 'Quarantine']) {
            await clickText(options, section);
            await assertNoOverflow(options, section);
        }
        await options.setViewport({ width: 1440, height: 980 });
        await clickText(options, 'Password & recovery');
        console.log('themes and mobile layouts verified');

        await fill(options, '#current-password', 'wrong-current-password');
        await fill(options, '#new-password', replacement);
        await fill(options, '#confirm-password', replacement);
        await clickText(options, 'Update password');
        await options.waitForFunction(() => document.body.innerText.includes('Current password is incorrect'));
        await fill(options, '#current-password', password);
        await clickText(options, 'Update password');
        await options.waitForSelector('[data-testid=recovery-code]');
        const recoveryCode = await options.$eval('[data-testid=recovery-code]', element => element.textContent);
        assert.notEqual(recoveryCode, initialCode);
        await clickText(options, "I've saved my recovery code");
        await clickText(options, 'Overview');
        console.log('password rotation verified');

        const tab = await browser.newPage();
        await tab.goto('about:blank');
        await tab.bringToFront();
        await extension.triggerAction(tab);
        const popup = await until(async () => (await extension.pages()).find(page => page.url() === root + 'popup.html'), 'Native toolbar popup did not open');
        observe(popup);
        await popup.waitForSelector('.popup-primary');
        const popupGeometry = await assertNoOverflow(popup, 'native popup');
        assert.ok(popupGeometry.width >= 340 && popupGeometry.width <= 420, JSON.stringify(popupGeometry));
        assert.ok(popupGeometry.scrollHeight <= popupGeometry.height + 2, `Native popup clips content: ${JSON.stringify(popupGeometry)}`);
        await popup.click('[aria-label="Switch to light mode"]');
        await popup.waitForFunction(() => document.documentElement.dataset.theme === 'light');
        await options.waitForFunction(() => document.documentElement.dataset.theme === 'light');
        await popup.click('[aria-label="Switch to dark mode"]');
        await popup.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        await popup.click('.popup-primary').catch(() => undefined);
        const findScreen = async () => browser.targets().find(t => t.url() === root + 'lockscreen.html')?.page();
        let screen = await until(findScreen, 'Native popup did not lock browser');
        observe(screen);
        await screen.waitForSelector('#unlock-password');
        await assertNoOverflow(screen, 'native lockscreen');
        assert.equal(await screen.evaluate(() => document.documentElement.dataset.theme), 'dark');
        for (let attempt = 1; attempt <= 5; attempt++) {
            await screen.bringToFront();
            await fill(screen, '#unlock-password', 'incorrect-password');
            await clickText(screen, 'Unlock browser');
            await until(async () => (await state(options)).failedAttempts === attempt, 'Incorrect attempt did not persist');
        }
        await screen.waitForSelector('[role=timer]');
        assert.equal(await screen.$('#unlock-password'), null);
        await screen.waitForSelector('#unlock-password', { timeout: 40000 });
        assert.equal(await screen.$('[role=timer]'), null);
        await screen.bringToFront();
        await fill(screen, '#unlock-password', replacement);
        await clickText(screen, 'Unlock browser').catch(() => undefined);
        await until(async () => !(await state(options)).locked, 'Unlock failed');
        await until(async () => !(await findScreen()), 'Lock screen did not close');
        console.log('Native toolbar popup, real cooldown expiry and unlock verified');

        await options.bringToFront();
        await clickText(options, 'Lock browser').catch(() => undefined);
        screen = await until(findScreen, 'Re-lock failed');
        observe(screen);
        await screen.waitForSelector('#unlock-password');
        await screen.bringToFront();
        await clickText(screen, 'Forgot your password?');
        await fill(screen, '#unlock-password', recoveryCode);
        await clickText(screen, 'Recover and unlock').catch(() => undefined);
        await until(async () => !(await state(options)).locked, 'Recovery did not unlock');
        await until(async () => (await settings(options)).passwordHash === null, 'Recovery did not reset credentials');
        const setup = await until(async () => (await extension.pages()).find(page => page.url() === root + 'options.html?setup=true' && page !== options), 'Recovery setup was not opened');
        observe(setup);
        await setup.bringToFront();
        await setup.waitForSelector('#new-password');
        await fill(setup, '#new-password', password);
        await fill(setup, '#confirm-password', password);
        await clickText(setup, 'Create password');
        await setup.waitForSelector('[data-testid=recovery-code]');
        assert.notEqual(await setup.$eval('[data-testid=recovery-code]', element => element.textContent), recoveryCode);
        await clickText(setup, "I've saved my recovery code");
        assert.equal((await settings(setup)).passwordHash, 'configured');
        assert.deepEqual(pageErrors, []);
        console.log('Recovery, credential reset and new setup verified');
    } finally {
        await browser.close();
    }
});

