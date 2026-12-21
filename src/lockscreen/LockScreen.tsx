import { useEffect, useRef, useState } from 'react';
import { ArrowRight, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Brand, Button, Loading, Notice, PasswordField, StatusOrb, StatusPill } from '../shared/components';
import { errorMessage, unlockBrowser, type LockState } from '../shared/api';
import { useSnapshot } from '../shared/useSnapshot';

export default function LockScreen() {
    const { snapshot, error: loadError, refresh } = useSnapshot();
    const [responseState, setResponseState] = useState<LockState | null>(null);
    const [password, setPassword] = useState('');
    const [recovery, setRecovery] = useState(false);
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const [now, setNow] = useState(Date.now);
    const inFlight = useRef(false);
    const state = responseState ?? snapshot?.state;
    const deadline = state?.hardLockedUntil ?? null;
    const remaining = deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000));
    const limit = snapshot?.settings.quarantineMode.active ? snapshot.settings.quarantineMode.maxAttempts : 5;

    useEffect(() => {
        const tick = () => setNow(Date.now());
        const interval = setInterval(tick, 1000);
        window.addEventListener('focus', tick);
        return () => {
            clearInterval(interval);
            window.removeEventListener('focus', tick);
        };
    }, []);

    if (!snapshot || !state) return <Loading error={loadError} retry={refresh} />;

    const attempt = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!password || pending || inFlight.current || remaining > 0) return;
        setError('');
        inFlight.current = true;
        setPending(true);
        try {
            const result = await unlockBrowser(password, recovery);
            if (result.state) setResponseState(result.state);
            if (!result.success) setError(result.error || 'Authentication failed. Please try again.');
            setPassword('');
            setNow(Date.now());
        } catch (error) {
            setError(errorMessage(error, 'Could not authenticate. Please try again.'));
            await refresh();
        } finally {
            inFlight.current = false;
            setPending(false);
        }
    };

    const isLocked = state.locked && snapshot.state.locked;
    const quarantine = isLocked && remaining > 0;
    const status = !isLocked ? 'ready' : quarantine ? 'quarantine' : 'locked';
    const timer = `${Math.floor(remaining / 60).toString().padStart(2, '0')}:${(remaining % 60).toString().padStart(2, '0')}`;
    const expired = deadline !== null && remaining === 0;
    const attempts = expired ? 0 : state.failedAttempts;
    const displayError = expired && error.startsWith('Too many failed attempts') ? '' : error;

    const switchMode = () => {
        setRecovery(value => !value);
        setPassword('');
        setError('');
    };

    return <main className="lock-shell">
        <header className="lock-header"><Brand /><StatusPill status={status}>{!isLocked ? 'Unlocked' : quarantine ? 'Cooldown' : 'Locked'}</StatusPill></header>
        <div className="lock-content">
            <StatusOrb status={status} size="medium" />
            <h1>{!isLocked ? 'Browser unlocked' : quarantine ? 'Authentication paused' : recovery ? 'Recover access' : 'Browser locked'}</h1>
            <p className="lock-description">{!isLocked ? 'Your workspace is ready.' : quarantine ? 'Too many incorrect attempts. You can try again when the timer ends.' : recovery ? 'Use your saved single-use recovery code.' : 'Enter your password to restore access.'}</p>
            {quarantine ? <div className="quarantine-timer"><span role="timer" className="timer-value">{timer}</span><span>Until you can try again</span></div>
                : isLocked ? <form className="lock-form" onSubmit={attempt}>
                    <PasswordField label={recovery ? 'Recovery code' : 'Master password'} id="unlock-password" value={password} onChange={event => setPassword(event.target.value)} placeholder={recovery ? 'XXXX-XXXX-XXXX-…' : 'Enter password'} autoComplete={recovery ? 'off' : 'current-password'} autoFocus required disabled={pending} hint={recovery ? 'Successful recovery requires a new password.' : undefined} />
                    {(displayError || loadError) && <Notice>{displayError || loadError}</Notice>}
                    {attempts > 0 && <div className="attempt-status"><span>{Math.max(limit - attempts, 0)} attempts remaining</span><span className="attempt-meter" aria-hidden="true">{Array.from({length: limit}, (_, index) => <i key={index} className={index < attempts ? 'used' : ''} />)}</span></div>}
                    <Button type="submit" busy={pending} disabled={!password} className="wide">{!pending && <LockKeyhole size={18} />} {recovery ? 'Recover and unlock' : 'Unlock browser'} <ArrowRight className="button-end" size={17} /></Button>
                    <button type="button" className="text-button recovery-switch" onClick={switchMode} disabled={pending}>{recovery ? 'Use password instead' : 'Forgot your password?'}</button>
                </form>
                : <Button tone="secondary" onClick={() => window.close()}>Close window</Button>}
            {quarantine && error.includes('cleanup failed') && <Notice>{error}</Notice>}
        </div>
        <footer className="lock-footer"><ShieldCheck size={14} /> Authentication is local to this profile.</footer>
    </main>;
}
