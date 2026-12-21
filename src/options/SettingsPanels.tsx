import { useState } from 'react';
import { ArrowUpRight, Globe, Keyboard, ShieldAlert, Timer, Trash2 } from 'lucide-react';
import { Button, Notice, Section, Toggle } from '../shared/components';
import { errorMessage, type Settings, type SettingsPatch } from '../shared/api';

export type Save = (patch: SettingsPatch) => Promise<boolean>;

function NumberControl({ label, value, min, max, suffix, onSave, disabled }: { label: string; value: number; min: number; max: number; suffix: string; onSave: (value: number) => void; disabled: boolean }) {
    const id = label.replaceAll(' ', '-').toLowerCase();
    const [draft, setDraft] = useState<string | null>(null);
    const [error, setError] = useState('');
    const commit = () => {
        if (draft === null) return;
        const next = Number(draft);
        setDraft(null);
        if (!draft.trim() || !Number.isInteger(next) || next < min || next > max) {
            setError(`Enter a whole number from ${min} to ${max}.`);
            return;
        }
        if (next !== value) onSave(next);
    };
    const step = (next: number) => {
        setDraft(null);
        setError('');
        onSave(next);
    };
    return <div className="number-control">
        <label htmlFor={id}>{label}</label>
        <div className="number-stepper">
            <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={disabled || value <= min} onClick={() => step(value - 1)}>−</button>
            <div className="number-value"><input id={id} type="number" min={min} max={max} step={1} value={draft ?? String(value)} disabled={disabled} onChange={event => { setDraft(event.target.value); setError(''); }} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} aria-invalid={!!error} /><span>{suffix}</span></div>
            <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={disabled || value >= max} onClick={() => step(value + 1)}>+</button>
        </div>
        {error && <span className="number-error" role="alert">{error}</span>}
    </div>;
}

function StartUrl({ value, disabled, save }: { value: string; disabled: boolean; save: Save }) {
    const [draft, setDraft] = useState(value);
    const [error, setError] = useState('');
    const commit = async (event: React.FormEvent) => {
        event.preventDefault();
        try {
            const url = new URL(draft.trim());
            if (!['https:', 'http:'].includes(url.protocol)) throw new Error();
            setError('');
            if (await save({ autoLock: { startUrl: url.href } })) setDraft(url.href);
        } catch {
            setError('Enter a valid HTTP or HTTPS address.');
        }
    };
    return <form className="url-form" onSubmit={commit}>
        <label htmlFor="startup-url">Website address</label>
        <div className="inline-input"><input id="startup-url" type="url" maxLength={2048} value={draft} placeholder="https://example.com" onChange={event => { setDraft(event.target.value); setError(''); }} disabled={disabled} required /><Button type="submit" tone="secondary" disabled={disabled || draft === value}>Save URL</Button></div>
        {error && <Notice>{error}</Notice>}
    </form>;
}

export function AutomaticPanel({ settings, save, disabled }: { settings: Settings; save: Save; disabled: boolean }) {
    const { autoLock, idleMode } = settings;
    return <div className="panel-stack">
        <Section title="Startup lock" description="Require authentication when a browser session starts." icon={<Globe size={20} />}>
            <Toggle label="Lock on startup" description="Activate the privacy screen when Chrome starts." checked={autoLock.active} disabled={disabled} onChange={active => void save({ autoLock: { active } })} />
            {autoLock.active && <div className="sub-settings">
                <div className="field">
                    <label htmlFor="start-state">After startup unlock</label>
                    <select id="start-state" value={autoLock.startState} disabled={disabled} onChange={event => void save({ autoLock: { startState: event.target.value as Settings['autoLock']['startState'] } })}>
                        <option value="new_tab">Open a new tab</option>
                        <option value="restore">Restore available windows</option>
                        <option value="url">Open a website</option>
                    </select>
                    <span className="field-hint">Existing tabs restored by Chrome are preserved.</span>
                </div>
                {autoLock.startState === 'url' && <StartUrl key={autoLock.startUrl} value={autoLock.startUrl} save={save} disabled={disabled} />}
            </div>}
        </Section>
        <Section title="Idle lock" description="Automatically lock when you step away." icon={<Timer size={20} />}>
            <Toggle label="Lock after inactivity" description="Audible media delays inactivity locking." checked={idleMode.active} disabled={disabled} onChange={active => void save({ idleMode: { active } })} />
            {idleMode.active && <div className="sub-settings">
                <NumberControl label="Idle duration" value={idleMode.duration} min={1} max={60} suffix="min" disabled={disabled} onSave={duration => void save({ idleMode: { duration } })} />
                <Toggle label="Lock warning" description="Show a five-second notification before locking." checked={idleMode.notify} disabled={disabled} onChange={notify => void save({ idleMode: { notify } })} />
            </div>}
        </Section>
    </div>;
}

export function ShortcutSection({ settings, save, disabled, shortcut }: { settings: Settings; save: Save; disabled: boolean; shortcut: string }) {
    const [error, setError] = useState('');
    const open = async () => {
        try { await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); }
        catch (error) { setError(errorMessage(error)); }
    };
    return <Section title="Quick lock" description="Lock instantly using your keyboard." icon={<Keyboard size={20} />}>
        <Toggle label="Keyboard shortcut" description="Enable the Browser Lock command." checked={settings.shortcutLock.active} disabled={disabled} onChange={active => void save({ shortcutLock: { active } })} />
        <div className="shortcut-row"><div><span className="control-label">Current shortcut</span><div className="shortcut-keys">{shortcut ? shortcut.split('+').map((key, index) => <kbd key={index}>{key.trim()}</kbd>) : <span className="field-hint">Unassigned</span>}</div></div><Button tone="secondary" onClick={() => void open()} disabled={disabled}>Configure <ArrowUpRight size={15} /></Button></div>
        {error && <Notice>{error}</Notice>}
    </Section>;
}

export function QuarantinePanel({ settings, disabled, save }: { settings: Settings; disabled: boolean; save: Save }) {
    const { quarantineMode: quarantine } = settings;
    const [confirming, setConfirming] = useState(false);
    const [requesting, setRequesting] = useState(false);
    const [error, setError] = useState('');
    const requestClearPermission = async (patch: SettingsPatch) => {
        setRequesting(true);
        setError('');
        try {
            const granted = await chrome.permissions.request({ permissions: ['browsingData'] });
            if (!granted) throw new Error('Chrome did not grant browsing-data permission.');
            if (await save(patch)) setConfirming(false);
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setRequesting(false);
        }
    };
    const busy = disabled || requesting;
    const categories: [keyof Settings['quarantineMode']['clearOptions'], string, string][] = [
        ['history', 'Browsing history', 'Visited page history'],
        ['cookies', 'Cookies', 'Website sessions and cookies'],
        ['downloads', 'Download history', 'Records of downloads'],
        ['formData', 'Form data', 'Saved form suggestions'],
    ];
    return <div className="panel-stack">
        <Section title="Quarantine" description="Pause authentication after repeated incorrect attempts." icon={<ShieldAlert size={20} />}>
            <Toggle label="Custom quarantine" description="Set your own attempt limit and lock duration." checked={quarantine.active} disabled={busy} onChange={active => {
                if (active && quarantine.clearHistory) void requestClearPermission({ quarantineMode: { active } });
                else void save({ quarantineMode: { active } });
            }} />
            {quarantine.active ? <div className="sub-settings">
                <NumberControl label="Failed attempts" suffix="tries" value={quarantine.maxAttempts} min={3} max={10} disabled={busy} onSave={maxAttempts => void save({ quarantineMode: { maxAttempts } })} />
                <NumberControl label="Quarantine duration" suffix="min" value={quarantine.hardLockDuration} min={1} max={30} disabled={busy} onSave={hardLockDuration => void save({ quarantineMode: { hardLockDuration } })} />
            </div> : <p className="field-hint inset-hint">The default cooldown is 30 seconds after five incorrect attempts.</p>}
        </Section>
        {quarantine.active && <Section title="Browsing data" description="Optionally clear selected browser data when quarantine begins." icon={<Trash2 size={19} />}>
            <Toggle label="Clear browsing data" description="Irreversible deletion after the attempt limit is reached." checked={quarantine.clearHistory} disabled={busy} onChange={clearHistory => {
                setError('');
                if (clearHistory) setConfirming(true);
                else { setConfirming(false); void save({ quarantineMode: { clearHistory } }); }
            }} />
            {confirming && !quarantine.clearHistory && <div className="confirmation-box">
                <Notice kind="warning">Anyone who enters enough incorrect passwords can trigger deletion. Select only data you are willing to lose.</Notice>
                <div className="button-row"><Button tone="secondary" onClick={() => setConfirming(false)} disabled={busy}>Cancel</Button><Button tone="danger" busy={requesting} disabled={disabled} onClick={() => void requestClearPermission({ quarantineMode: { clearHistory: true } })}>Enable clearing</Button></div>
            </div>}
            {quarantine.clearHistory && <div className="checkbox-group">
                {categories.map(([key, label, description]) => <label key={key} className="checkbox-row"><input type="checkbox" checked={quarantine.clearOptions[key]} disabled={busy} onChange={event => void save({ quarantineMode: { clearOptions: { [key]: event.target.checked } } })} /><span><strong>{label}</strong><small>{description}</small></span></label>)}
                <Notice kind="warning">Clearing selected data is irreversible.</Notice>
            </div>}
            {error && <Notice>{error}</Notice>}
        </Section>}
    </div>;
}

