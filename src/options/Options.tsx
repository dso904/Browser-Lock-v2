import { useRef, useState } from 'react';
import { ThemeToggle } from '../shared/ThemeToggle';
import { ArrowRight, ChevronRight, CircleCheck, Clock3, KeyRound, LockKeyhole, Settings2, Shield, ShieldAlert, ShieldCheck, Timer, Waypoints } from 'lucide-react';
import { Brand, Button, LinkRow, Loading, Notice, Section, StatusOrb, StatusPill, Toggle } from '../shared/components';
import { errorMessage, lockBrowser, saveSettings, type Snapshot } from '../shared/api';
import { useSnapshot } from '../shared/useSnapshot';
import { useShortcut } from '../shared/useShortcut';
import { CredentialForm, RecoveryCard } from './Credentials';
import { AutomaticPanel, QuarantinePanel, ShortcutSection, type Save } from './SettingsPanels';

type Page = 'overview' | 'automatic' | 'credentials' | 'quarantine';

const pages = [
    { id: 'overview' as const, label: 'Overview', Icon: ShieldCheck, description: 'Manage protection for this Chrome profile.' },
    { id: 'automatic' as const, label: 'Auto-lock', Icon: Timer, description: 'Set when your browser locks automatically.' },
    { id: 'credentials' as const, label: 'Password & recovery', Icon: KeyRound, description: 'Manage your master password and recovery code.' },
    { id: 'quarantine' as const, label: 'Quarantine', Icon: ShieldAlert, description: 'Control the response to repeated authentication failures.' },
];

function Setup({ onComplete, code, onDone, onBusy, theme, refresh }: { onComplete: (code: string) => void; code: string | null; onDone: () => void; onBusy: (busy: boolean) => void; theme: Snapshot['settings']['theme']; refresh: () => Promise<void> }) {
    return <main className="setup-shell">
        <header className="setup-header"><Brand /><div className="header-actions"><span className="setup-header-status"><Shield size={15} /> Local profile</span><ThemeToggle theme={theme} refresh={refresh} /></div></header>
        <div className="setup-layout">
            <aside className="setup-art">
                <StatusOrb status="setup" size="large" />
                <div className="setup-art-copy"><h1>Protect your browser<br />workspace.</h1><p>A password-gated privacy screen for the moments you step away.</p></div>
                <div className="setup-feature"><CircleCheck size={17} /> Your workspace stays in place</div>
                <div className="setup-feature"><CircleCheck size={17} /> Authentication stays on this device</div>
            </aside>
            <section className="setup-panel">
                <div className="setup-steps"><span className={code ? 'step-complete' : 'step-active'}><span>{code ? '✓' : '1'}</span>Password</span><i /><span className={code ? 'step-active' : ''}><span>2</span>Recovery</span></div>
                {code ? <RecoveryCard code={code} onDone={onDone} /> : <>
                    <h2>Create your password</h2>
                    <p className="setup-description">Choose the password you'll use to unlock this Chrome profile.</p>
                    <CredentialForm change={false} onComplete={onComplete} onBusy={onBusy} />
                </>}
            </section>
        </div>
    </main>;
}

function Overview({ snapshot, save, disabled, onLock, locking, shortcut, navigate }: { snapshot: Snapshot; save: Save; disabled: boolean; onLock: () => void; locking: boolean; shortcut: string; navigate: (page: Page) => void }) {
    const { settings } = snapshot;
    return <div className="panel-stack">
        <section className="overview-hero">
            <div className="hero-content">
                <StatusPill status={settings.active ? 'ready' : 'paused'}>{settings.active ? 'Protection enabled' : 'Protection paused'}</StatusPill>
                <h2>{settings.active ? 'Your workspace is ready to lock.' : 'Protection is paused.'}</h2>
                <p>{settings.active ? 'Secure this profile with your master password whenever you leave your browser.' : 'Enable protection to use manual and automatic locking.'}</p>
                <Button onClick={onLock} disabled={!settings.active || disabled} busy={locking}><LockKeyhole size={17} /> Lock browser <ArrowRight size={16} className="button-end" /></Button>
            </div>
            <div className="hero-visual"><StatusOrb status={settings.active ? 'ready' : 'paused'} size="large" /></div>
        </section>
        <Section title="Browser protection" icon={<Shield size={20} />}>
            <Toggle label="Protection enabled" description="Allow manual, startup, and idle locking for this profile." checked={settings.active} disabled={disabled} onChange={active => void save({ active })} />
        </Section>
        <div className="overview-grid">
            <Section title="Automatic lock" icon={<Timer size={19} />}>
                <LinkRow label="Startup lock" description="When Chrome starts" icon={<Waypoints size={19} />} status={settings.autoLock.active ? settings.active ? 'On' : 'Paused' : 'Off'} onClick={() => navigate('automatic')} />
                <LinkRow label="Idle lock" description="When you step away" icon={<Clock3 size={19} />} status={settings.idleMode.active ? settings.active ? `${settings.idleMode.duration} min` : 'Paused' : 'Off'} onClick={() => navigate('automatic')} />
            </Section>
            <Section title="Authentication" icon={<KeyRound size={19} />}>
                <LinkRow label="Master password" description="Update credentials" icon={<KeyRound size={19} />} status="Set" onClick={() => navigate('credentials')} />
                <LinkRow label="Quarantine" description="Failed-attempt protection" icon={<ShieldAlert size={19} />} status={settings.quarantineMode.active ? 'Custom' : 'Default'} onClick={() => navigate('quarantine')} />
            </Section>
        </div>
        <ShortcutSection settings={settings} save={save} disabled={disabled} shortcut={shortcut} />
    </div>;
}

function Dashboard({ snapshot, refresh, loadError }: { snapshot: Snapshot; refresh: () => Promise<void>; loadError: string }) {
    const [page, setPage] = useState<Page>('overview');
    const [setup, setSetup] = useState(!snapshot.settings.passwordHash);
    const [code, setCode] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [locking, setLocking] = useState(false);
    const [credentialBusy, setCredentialBusy] = useState(false);
    const [feedback, setFeedback] = useState<{ kind: 'error' | 'success'; message: string } | null>(null);
    const actionInFlight = useRef(false);
    const shortcut = useShortcut();
    const { settings, state } = snapshot;

    const save: Save = async patch => {
        if (actionInFlight.current) return false;
        actionInFlight.current = true;
        setPending(true);
        setFeedback(null);
        try {
            await saveSettings(patch);
            await refresh();
            setFeedback({ kind: 'success', message: 'Settings saved.' });
            return true;
        } catch (error) {
            setFeedback({ kind: 'error', message: errorMessage(error) });
            return false;
        } finally {
            actionInFlight.current = false;
            setPending(false);
        }
    };

    const lock = async () => {
        if (actionInFlight.current) return;
        actionInFlight.current = true;
        setLocking(true);
        setFeedback(null);
        try { await lockBrowser(); await refresh(); }
        catch (error) { setFeedback({ kind: 'error', message: errorMessage(error) }); }
        finally { actionInFlight.current = false; setLocking(false); }
    };

    const onCredentials = (recoveryCode: string) => { setCode(recoveryCode); void refresh(); };
    const onRecoveryDone = () => { setCode(null); setSetup(false); void refresh(); };

    if (state.locked) return <main className="settings-locked"><Brand /><StatusOrb status="locked" /><h1>Browser locked</h1><p>Unlock your profile to change its settings.</p>{feedback && <Notice kind={feedback.kind}>{feedback.message}</Notice>}<Button busy={locking} onClick={() => void lock()}>Show lock screen <ArrowRight size={18} /></Button></main>;
    if (setup || !settings.passwordHash) return <Setup onComplete={onCredentials} code={code} onDone={onRecoveryDone} theme={settings.theme} refresh={refresh} onBusy={busy => { if (busy) setSetup(true); setCredentialBusy(busy); }} />;

    const currentPage = pages.find(item => item.id === page)!;
    const disabled = pending || locking || credentialBusy || !!loadError;
    const lockedOrPending = pending || locking || !!loadError;
    const navigate = (destination: Page) => { setPage(destination); setFeedback(null); window.scrollTo(0, 0); };

    return <div className="dashboard">
        <aside className="sidebar">
            <div className="sidebar-brand"><Brand /></div>
            <nav className="side-nav" aria-label="Settings navigation">
                {pages.map(({ id, Icon, label }) => <button key={id} type="button" className={page === id ? 'nav-item nav-active' : 'nav-item'} aria-current={page === id ? 'page' : undefined} disabled={credentialBusy || !!code} onClick={() => navigate(id)}><Icon size={19} strokeWidth={1.75} /><span>{label}</span>{page === id && <ChevronRight className="nav-chevron" size={15} />}</button>)}
            </nav>
            <div className="sidebar-footer"><span className="sidebar-profile"><Shield size={17} /> Current Chrome profile</span><span className="version">Browser Lock {chrome.runtime.getManifest().version}</span></div>
        </aside>
        <main className="dashboard-main">
            <header className="dashboard-header"><div><div className="breadcrumb"><Settings2 size={15} /><span>Settings</span><ChevronRight size={14} /><span>{currentPage.label}</span></div><h1>{currentPage.label}</h1><p>{currentPage.description}</p></div><div className="header-actions dashboard-actions"><ThemeToggle theme={settings.theme} refresh={refresh} disabled={lockedOrPending} /><StatusPill status={settings.active ? 'ready' : 'paused'}>{settings.active ? 'Unlocked' : 'Paused'}</StatusPill></div></header>
            {loadError && <Notice>{loadError} <button type="button" className="text-button" onClick={() => void refresh()}>Retry</button></Notice>}
            {feedback && <Notice kind={feedback.kind}>{feedback.message}</Notice>}
            <div aria-busy={pending || locking}>
                {page === 'overview' && <Overview snapshot={snapshot} disabled={pending || !!loadError} save={save} locking={locking} onLock={() => void lock()} shortcut={shortcut} navigate={navigate} />}
                {page === 'automatic' && <AutomaticPanel settings={settings} save={save} disabled={disabled} />}
                {page === 'credentials' && <Section title="Master password" description="Changing the master password generates a new recovery code." icon={<KeyRound size={20} />}>
                    {code ? <RecoveryCard code={code} onDone={onRecoveryDone} /> : <CredentialForm change={true} onComplete={onCredentials} onBusy={setCredentialBusy} />}
                </Section>}
                {page === 'quarantine' && <QuarantinePanel settings={settings} save={save} disabled={disabled} />}
            </div>
        </main>
    </div>;
}

export default function Options() {
    const { snapshot, error, refresh } = useSnapshot();
    if (!snapshot) return <Loading error={error} retry={refresh} />;
    return <Dashboard snapshot={snapshot} refresh={refresh} loadError={error} />;
}
