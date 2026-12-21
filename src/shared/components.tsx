import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Check, ChevronRight, Eye, EyeOff, KeyRound, LockKeyhole, LockKeyholeOpen, Shield, ShieldAlert, ShieldCheck, CircleAlert, LoaderCircle } from 'lucide-react';

export function Brand() {
    return (
        <div className="brand">
            <span className="brand-mark" aria-hidden="true"><Shield size={20} strokeWidth={1.75} /><span /></span>
            <span className="brand-name">Browser<span>Lock</span></span>
        </div>
    );
}

export type ProtectionStatus = 'ready' | 'locked' | 'paused' | 'setup' | 'quarantine';

export function StatusOrb({ status, size = 'medium' }: { status: ProtectionStatus; size?: 'medium' | 'large' }) {
    const Glyph = status === 'locked' ? LockKeyhole : status === 'quarantine' ? ShieldAlert : status === 'ready' ? ShieldCheck : status === 'setup' ? KeyRound : LockKeyholeOpen;
    return (
        <div className={`status-orb orb-${size} orb-${status}`} aria-hidden="true">
            <div className="orb-grid" />
            <div className="orb-track orb-track-outer" />
            <div className="orb-track orb-track-inner" />
            <div className="orb-axis orb-axis-x" />
            <div className="orb-axis orb-axis-y" />
            <div className="orb-center"><Glyph strokeWidth={1.35} /></div>
            <span className="orb-marker orb-marker-top" />
            <span className="orb-marker orb-marker-bottom" />
            <span className="orb-marker orb-marker-left" />
            <span className="orb-marker orb-marker-right" />
        </div>
    );
}

export function StatusPill({ children, status = 'ready' }: { children: ReactNode; status?: ProtectionStatus }) {
    return <span className={`status-pill status-${status}`}><span className="status-dot" />{children}</span>;
}

export function Button({ children, tone = 'primary', busy = false, disabled, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'secondary' | 'ghost' | 'danger'; busy?: boolean }) {
    return <button type="button" className={`button button-${tone} ${className}`} disabled={disabled || busy} {...props}>
        {busy && <LoaderCircle className="spinner" size={17} aria-hidden="true" />}
        {children}
    </button>;
}

export function Notice({ children, kind = 'error' }: { children: ReactNode; kind?: 'error' | 'success' | 'info' | 'warning' }) {
    const Icon = kind === 'success' ? Check : CircleAlert;
    return <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon size={17} aria-hidden="true" /><div>{children}</div></div>;
}

export function Loading({ error, retry }: { error?: string; retry: () => void }) {
    return <div className="loading-screen"><Brand />{error ? <><Notice>{error}</Notice><Button tone="secondary" onClick={retry}>Retry</Button></> : <><LoaderCircle className="spinner" aria-hidden="true" size={24} /><span role="status">Loading Browser Lock…</span></>}</div>;
}

export function PasswordField({ label, id, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; hint?: string }) {
    const [visible, setVisible] = useState(false);
    return <div className="field">
        <label htmlFor={id}>{label}</label>
        <div className="password-wrap">
            <input id={id} spellCheck={false} autoCapitalize="off" type={visible ? 'text' : 'password'} maxLength={1024} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
            <button type="button" className="password-eye" onClick={() => setVisible(value => !value)} aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={visible}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {hint && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
    </div>;
}

export function Toggle({ label, description, checked, onChange, disabled = false }: { label: string; description?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
    return <label className="toggle-row">
        <span className="toggle-text"><span className="control-label">{label}</span>{description && <span className="control-description">{description}</span>}</span>
        <span className="switch"><input type="checkbox" role="switch" checked={checked} onChange={event => onChange(event.target.checked)} disabled={disabled} /><span className="switch-track" aria-hidden="true" /></span>
    </label>;
}

export function Section({ title, description, children, icon }: { title: string; description?: string; children: ReactNode; icon?: ReactNode }) {
    return <section className="section-card">
        <header className="section-heading">{icon && <span className="section-icon">{icon}</span>}<div><h2>{title}</h2>{description && <p>{description}</p>}</div></header>
        <div className="section-content">{children}</div>
    </section>;
}

export function LinkRow({ label, description, icon, onClick, status }: { label: string; description?: string; icon: ReactNode; onClick: () => void; status?: string }) {
    return <button type="button" className="link-row" onClick={onClick}>
        <span className="row-icon">{icon}</span><span className="row-copy"><strong>{label}</strong>{description && <small>{description}</small>}</span>{status && <span className="row-status">{status}</span>}<ChevronRight size={17} className="row-arrow" />
    </button>;
}


