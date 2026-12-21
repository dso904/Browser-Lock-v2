import { useRef, useState } from 'react';
import { ArrowRight, Check, Clipboard, KeyRound } from 'lucide-react';
import { Button, Notice, PasswordField } from '../shared/components';
import { errorMessage, setPassword } from '../shared/api';

export function CredentialForm({ change, onComplete, onBusy }: { change: boolean; onComplete: (code: string) => void; onBusy: (busy: boolean) => void }) {
    const [current, setCurrent] = useState('');
    const [password, setPasswordValue] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const inFlight = useRef(false);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (inFlight.current) return;
        if (password.length < 8 || password.length > 1024) {
            setError('Use a password between 8 and 1024 characters.');
            return;
        }
        if (password !== confirmation) {
            setError('The passwords do not match.');
            return;
        }
        inFlight.current = true;
        setPending(true);
        onBusy(true);
        setError('');
        try {
            const result = await setPassword(password, current);
            setCurrent('');
            setPasswordValue('');
            setConfirmation('');
            onComplete(result.recoveryCode);
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            inFlight.current = false;
            setPending(false);
            onBusy(false);
        }
    };

    return <form className="credential-form" onSubmit={submit}>
        {change && <PasswordField id="current-password" label="Current password" value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" placeholder="Enter current password" required disabled={pending} />}
        <PasswordField id="new-password" label={change ? 'New password' : 'Master password'} value={password} onChange={e => setPasswordValue(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" hint="Choose a password you can remember." minLength={8} required disabled={pending} />
        <PasswordField id="confirm-password" label="Confirm password" value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" placeholder="Repeat your password" minLength={8} required disabled={pending} />
        {error && <Notice>{error}</Notice>}
        <Button type="submit" busy={pending} disabled={!password || !confirmation || (change && !current)} className="wide">{change ? 'Update password' : 'Create password'}<ArrowRight className="button-end" size={18} /></Button>
    </form>;
}

export function RecoveryCard({ code, onDone }: { code: string; onDone: () => void }) {
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState('');
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setError('');
        } catch {
            setError('Copy is unavailable. Select the code below and copy it manually.');
        }
    };
    return <div className="recovery-card">
        <span className="recovery-icon"><KeyRound size={27} strokeWidth={1.7} /></span>
        <h2>Save your recovery code</h2>
        <p>Keep this single-use code somewhere safe. It can restore access if you forget your password.</p>
        <div className="recovery-code"><code data-testid="recovery-code">{code}</code><Button tone="secondary" onClick={copy} aria-label="Copy recovery code">{copied ? <Check size={17} /> : <Clipboard size={17} />}{copied ? 'Copied' : 'Copy'}</Button></div>
        {error && <Notice>{error}</Notice>}
        <Notice kind="warning">This code is displayed once. Changing your password generates a new code.</Notice>
        <Button className="wide" onClick={onDone}>I've saved my recovery code<Check className="button-end" size={19} /></Button>
    </div>;
}

