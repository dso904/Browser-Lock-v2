// ============================================
// Browser Lock - Shared Types
// ============================================

/**
 * User settings stored in chrome.storage.local
 */
export interface Settings {
    // Master toggle
    active: boolean;

    // Versioned password verifier
    passwordHash: string | null;

    // Versioned recovery verifier
    recoveryCodeHash: string | null;

    // Idle lock settings
    idleMode: {
        active: boolean;
        duration: number; // minutes
        notify: boolean;
    };

    // Auto lock on browser start
    autoLock: {
        active: boolean;
        startState: 'new_tab' | 'restore' | 'url';
        startUrl: string;
    };

    // Keyboard shortcut
    shortcutLock: {
        active: boolean;
    };

    // Quarantine mode (security features)
    quarantineMode: {
        active: boolean;
        maxAttempts: number;
        hardLockDuration: number; // minutes
        clearHistory: boolean;
        clearOptions: {
            cookies: boolean;
            downloads: boolean;
            formData: boolean;
            history: boolean;
        };
    };

    // Theme
    theme: 'light' | 'dark' | 'system';
}

/**
 * Durable lock state stored in chrome.storage.local (per profile)
 */
export interface LockState {
    locked: boolean;
    lockedAt: number | null; // timestamp
    failedAttempts: number;
    hardLockedUntil: number | null; // timestamp for quarantine
}

/**
 * Default settings
 */
export const DEFAULT_SETTINGS: Settings = {
    active: true,
    passwordHash: null,
    recoveryCodeHash: null,
    idleMode: {
        active: false,
        duration: 5,
        notify: true,
    },
    autoLock: {
        active: false,
        startState: 'new_tab',
        startUrl: '',
    },
    shortcutLock: {
        active: true,
    },
    quarantineMode: {
        active: false,
        maxAttempts: 5,
        hardLockDuration: 5,
        clearHistory: false,
        clearOptions: {
            cookies: false,
            downloads: false,
            formData: false,
            history: false,
        },
    },
    theme: 'system',
};

/**
 * Default lock state
 */
export const DEFAULT_LOCK_STATE: LockState = {
    locked: false,
    lockedAt: null,
    failedAttempts: 0,
    hardLockedUntil: null,
};

export type SettingsPatch = Partial<Omit<Settings, 'idleMode' | 'autoLock' | 'shortcutLock' | 'quarantineMode'>> & {
    idleMode?: Partial<Settings['idleMode']>;
    autoLock?: Partial<Settings['autoLock']>;
    shortcutLock?: Partial<Settings['shortcutLock']>;
    quarantineMode?: Partial<Omit<Settings['quarantineMode'], 'clearOptions'>> & {
        clearOptions?: Partial<Settings['quarantineMode']['clearOptions']>;
    };
};
