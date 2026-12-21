<div align="center">
  <img src="public/icons/icon-128.png" width="96" alt="Browser Lock shield icon" />
  <h1>Browser Lock</h1>
  <p><strong>Privacy for your Chrome workspace</strong></p>
  <p>Manual lock &middot; Automatic protection &middot; Password recovery</p>
  <p>
    <img src="https://img.shields.io/badge/RELEASE-2.0.0-28a87b?style=for-the-badge&labelColor=14232c" alt="Release 2.0.0" />
    <img src="https://img.shields.io/badge/MANIFEST-V3-blue?style=for-the-badge&labelColor=14232c&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/THEMES-LIGHT%20%2B%20DARK-7459d9?style=for-the-badge&labelColor=14232c" alt="Light and dark themes" />
    <img src="https://img.shields.io/badge/LICENSE-MIT-0891b2?style=for-the-badge&labelColor=14232c" alt="MIT license" />
  </p>
  <p><a href="#quick-start">Installation</a> &middot; <a href="#light-and-dark-mode">Themes</a> &middot; <a href="#features">Features</a> &middot; <a href="#verification">Verification</a></p>
</div>

Browser Lock is a Manifest V3 Chrome extension that provides a password-gated privacy screen for a Chrome profile. Its modern interface integrates protection status, controls, authentication and recovery into one design system.

## Light and dark mode

The theme control is available at the top of every unlocked settings page, in the toolbar popup and during password setup. Select **Dark mode** or **Light mode** to switch immediately. The choice is stored locally and applies to open extension pages and future lock screens, including after Chrome restarts. Fresh installations follow the system color scheme until a theme is selected.

| Light mode | Dark mode |
|---|---|
| Soft jade surfaces, forest green controls and bright neutral panels. | Deep graphite and midnight blue surfaces, mint accents and a soft illuminated status instrument. |

## Features

| Feature | Behavior |
|---|---|
| **Manual lock** | Lock from the toolbar, Chrome context menu or keyboard shortcut. |
| **Quick lock** | Default Ctrl+M on Windows/Linux or Command+M on macOS. Customize the command in Chrome's extension shortcuts page. |
| **Startup lock** | Optionally lock on browser startup. Choose existing windows, a new tab or an HTTP(S) website after startup unlock. |
| **Idle lock** | Configure 1-60 minutes of inactivity with an optional five-second warning. Audible media defers inactivity locking. The system lock signal can trigger immediate locking. |
| **Workspace restoration** | Preserve tabs and restore window states in the same browser session. |
| **Authentication cooldown** | Five failed attempts trigger a 30-second cooldown by default. Custom quarantine supports 3-10 attempts and a 1-30 minute lock duration. |
| **Recovery** | A single-use, 24-symbol recovery code is generated with new credentials. Successful recovery opens new password setup. |
| **Optional quarantine clearing** | Supported data categories can be cleared after the configured failure threshold with explicit permission and consent. |
| **Appearance** | Responsive layouts, locally bundled typography, accessible focus treatment, light and dark palettes, and reduced-motion support. |

## Quick start

### Requirements

- Node.js 24 or later and npm.
- Desktop Chrome (declared compatibility floor Chrome 120).

### Build

```powershell
npm ci
npm run build
```

### Load into Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the generated `dist/` folder.
4. Pin Browser Lock to the toolbar, complete password setup and save the recovery code securely.

There is one production package. Existing users who loaded `dist/` can rebuild and reload that installation to carry forward their local credentials, preferences and protection settings.

> [!IMPORTANT]
> Save the recovery code when it is shown. Recovery consumes that code and starts password setup. Changing your password produces a new code.

### Everyday use

- Click **Lock browser** in the popup or dashboard, or use the configured shortcut.
- Enter your master password to restore access to the workspace.
- Manage automatic locking, authentication and quarantine through the dashboard.
- Switch the theme using the sun/moon button in the settings header or the toolbar popup.
- Closing the lock popup preserves the underlying lock and workspace. New profile activity or a manual lock request can restore the authentication screen.

## Architecture

```mermaid
flowchart LR
    UI["Settings / popup / lock screen"] --> Worker["Manifest V3 service worker"]
    Triggers["Startup / idle / shortcut / menu"] --> Worker
    Worker --> Queue["Serialized coordinator"]
    Queue --> Local["Durable settings and lock state"]
    Queue --> Session["Session window journal"]
    Queue --> Chrome["Chrome window and tab APIs"]
    classDef ui fill:#164d3e,stroke:#6ee7b7,color:#e0f8ef
    classDef svc fill:#193657,stroke:#60a5fa,color:#dbeafe
    classDef data fill:#253849,stroke:#7dd3fc,color:#e0f2fe
    class UI ui
    class Worker,Queue svc
    class Triggers,Local,Session,Chrome data
```

The worker serializes lock, unlock, settings updates and window reconciliation. Durable lock state is stored locally. The per-session journal records windows before minimization, allowing recovery from worker suspension.

```text
Browser Lock/
  src/
    background/     Shared authentication and window lifecycle
    shared/         Storage, crypto, UI components and theme control
    options/        Settings and setup
    popup/          Toolbar interface
    lockscreen/     Authentication screen
    styles.css      Light and dark design tokens
  public/           Manifest, icons and license notices
  tests/            Core and real Chrome integration
  vite.config.ts    Single production build
```

## Technology stack

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=white&labelColor=14232c" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?style=for-the-badge&logo=typescript&logoColor=white&labelColor=14232c" alt="TypeScript 6" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white&labelColor=14232c" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Puppeteer-26-22a97c?style=for-the-badge&logo=puppeteer&logoColor=white&labelColor=14232c" alt="Puppeteer 26" />
</p>

The UI uses React, CSS design tokens, Geist, Space Grotesk, Geist Mono and Lucide icons. Exact dependency versions are recorded in [package-lock.json](package-lock.json).

## Security and permissions

The engine uses PBKDF2-HMAC-SHA-256 password verifiers with 600,000 iterations and independent 128-bit salts. New passwords require 8-1024 characters. Recovery codes contain 120 bits of cryptographically secure randomness. Earlier credential formats migrate locally.

| Chrome permission | Purpose |
|---|---|
| `storage` | Settings, credentials, lock state and window journal |
| `idle` | Inactivity and system-lock detection |
| `contextMenus` | Manual browser-lock command |
| `notifications` | Idle-lock warning |
| `alarms` | Lifecycle recovery and protection checks |
| `browsingData` (optional) | User-authorized quarantine clearing |

Browser Lock provides profile-level privacy using Chrome's asynchronous extension APIs. A person with sufficient access to the device can disable extensions or use another profile.

## Verification

<p align="center">
  <img src="https://img.shields.io/badge/VERIFIED-25%2F25%20PASSING-28a87b?style=for-the-badge&labelColor=14232c" alt="25 of 25 tests passed" />
  <img src="https://img.shields.io/badge/CHROME-BROWSER%20TESTED-0891b2?style=for-the-badge&labelColor=14232c" alt="Chrome browser tested" />
  <img src="https://img.shields.io/badge/BUILD-PASSING-28a87b?style=for-the-badge&labelColor=14232c" alt="Build passing" />
</p>

| Command | Purpose |
|---|---|
| `npm run typecheck` | TypeScript validation |
| `npm run lint` | ESLint |
| `npm test` | Core engine regression |
| `npm run build` | Generate the extension in dist/ |
| `npm run test:chrome` | Window lifecycle and profile restart tests |
| `npm run test:ui` | Setup, themes, settings, popup, lock screen and recovery |

To run the complete suite after building, set the path to your Chrome for Testing executable and run the following.

```powershell
$env:CHROME_FOR_TESTING_PATH = 'C:\path\to\chrome-for-testing\chrome.exe'
node --test --test-concurrency=1 tests/core.test.mjs tests/chrome.test.mjs tests/ui.test.mjs
```

The final 21 December 2026 run passed all 25 tests (22 core regressions and three Chrome scenarios), with zero failures or skips. TypeScript, ESLint and the production build passed.

The browser tests use disposable Chrome profiles. Set `CHROME_PATH` to override the installed Chrome executable or `CHROME_HEADED=1` to use visible browser windows. Persistent-profile tests require Chrome for Testing.

## License

Browser Lock is released under the [MIT license](LICENSE). Third-party license notices are bundled with the extension in [public/licenses/](public/licenses/).

<div align="center">
  <img src="public/icons/icon-48.png" width="34" alt="" />
  <p>Browser Lock &middot; Built for Chrome desktop</p>
</div>
