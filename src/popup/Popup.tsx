import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Keyboard, LockKeyhole, Settings2, Timer, ShieldCheck } from 'lucide-react';
import { Brand, Button, Loading, Notice, StatusOrb, StatusPill, type ProtectionStatus } from '../shared/components';
import { errorMessage, lockBrowser, openSettings } from '../shared/api';
import { useSnapshot } from '../shared/useSnapshot';
import { ThemeToggle } from '../shared/ThemeToggle';
import { useShortcut } from '../shared/useShortcut';

export default function Popup() {
    const { snapshot, error, refresh } = useSnapshot();
    const [actionError, setActionError] = useState('');
    const [pending, setPending] = useState(false);
    const inFlight = useRef(false);
    const shortcut = useShortcut();
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(interval);
    }, []);

    if (!snapshot) return <Loading error={error} retry={refresh} />;
    const { settings, state } = snapshot;
    const configured = !!settings.passwordHash;
    const protection: ProtectionStatus = state.locked
        ? (state.hardLockedUntil && state.hardLockedUntil > now ? 'quarantine' : 'locked')
        : !configured ? 'setup' : settings.active ? 'ready' : 'paused';
    const details = {
        ready: { title: 'Protection is on', description: 'Lock this profile whenever you step away.', badge: 'Unlocked' },
        locked: { title: 'Browser locked', description: 'Authenticate to return to your workspace.', badge: 'Locked' },
        paused: { title: 'Protection paused', description: 'Enable protection in settings to lock your browser.', badge: 'Paused' },
        setup: { title: 'Set up Browser Lock', description: 'Create a password to start protecting this profile.', badge: 'Setup required' },
        quarantine: { title: 'Browser locked', description: 'Authentication is temporarily paused.', badge: 'Quarantine' },
    }[protection];

    const run = async (action: () => Promise<void>) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setPending(true);
        setActionError('');
        try {
            await action();
            window.close();
        } catch (error) {
            setActionError(errorMessage(error));
        } finally {
            inFlight.current = false;
            setPending(false);
        }
    };

    const lockAction = protection === 'ready' || state.locked;

    return <main className="popup-shell">
        <header className="popup-header">
            <Brand />
            <div className="header-actions"><ThemeToggle theme={settings.theme} refresh={refresh} compact disabled={pending || state.locked || !!error} />
            <button className="icon-button" type="button" title="Open settings" aria-label="Open settings" onClick={() => void run(() => openSettings(!configured))} disabled={pending || state.locked}><Settings2 size={19} /></button></div>
        </header>
        <div className="popup-hero">
            <StatusPill status={protection}>{details.badge}</StatusPill>
            <StatusOrb status={protection} />
            <h1>{details.title}</h1>
            <p>{details.description}</p>
        </div>
        {(error || actionError) && <Notice>{actionError || error}</Notice>}
        <Button className="wide popup-primary" busy={pending} disabled={!!error} onClick={() => void run(lockAction ? lockBrowser : () => openSettings(!configured))}>
            {!pending && (lockAction ? <LockKeyhole size={18} /> : <ArrowRight size={18} />)}
            {state.locked ? 'Show lock screen' : protection === 'ready' ? 'Lock browser' : protection === 'setup' ? 'Create password' : 'Open settings'}
        </Button>
        {configured && <div className="popup-meta">
            <div><Timer size={16} /><span>Idle lock</span><strong>{settings.active && settings.idleMode.active ? `${settings.idleMode.duration} min` : 'Off'}</strong></div>
            <div><Keyboard size={16} /><span>Quick lock</span>{settings.active && settings.shortcutLock.active && shortcut ? <kbd>{shortcut}</kbd> : <strong>{settings.active && settings.shortcutLock.active ? 'Unassigned' : 'Off'}</strong>}</div>
        </div>}
        <footer className="popup-footer">
            <span><ShieldCheck size={14} /> Local profile</span>
            <span>v{chrome.runtime.getManifest().version}</span>
        </footer>
    </main>;
}
