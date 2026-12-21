import { useRef, useState, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { errorMessage, setTheme, type Settings } from './api';

const colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
const subscribe = (notify: () => void) => {
    colorScheme.addEventListener('change', notify);
    return () => colorScheme.removeEventListener('change', notify);
};
const systemIsDark = () => colorScheme.matches;

export function ThemeToggle({ theme, refresh, compact = false, disabled = false }: {
    theme: Settings['theme'];
    refresh: () => Promise<void>;
    compact?: boolean;
    disabled?: boolean;
}) {
    const prefersDark = useSyncExternalStore(subscribe, systemIsDark);
    const dark = theme === 'dark' || (theme === 'system' && prefersDark);
    const destination = dark ? 'light' : 'dark';
    const label = dark ? 'Light mode' : 'Dark mode';
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const inFlight = useRef(false);

    const toggle = async () => {
        if (inFlight.current || disabled) return;
        inFlight.current = true;
        setPending(true);
        setError('');
        try {
            await setTheme(destination);
            await refresh();
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            inFlight.current = false;
            setPending(false);
        }
    };

    return <div className="theme-control">
        <button type="button" className={compact ? 'theme-toggle theme-toggle-compact' : 'theme-toggle'}
            data-theme-toggle aria-label={`Switch to ${destination} mode`} title={`Switch to ${destination} mode`}
            disabled={disabled || pending} onClick={() => void toggle()}>
            {dark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            <span>{label}</span>
        </button>
        {error && <span className="theme-error" role="alert">{error}</span>}
    </div>;
}
