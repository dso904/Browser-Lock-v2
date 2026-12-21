import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, readSnapshot, type Snapshot } from './api';

export function useSnapshot() {
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const [error, setError] = useState('');
    const generation = useRef(0);
    const refresh = useCallback(async () => {
        const revision = ++generation.current;
        try {
            const data = await readSnapshot();
            if (revision !== generation.current) return;
            setSnapshot(data);
            setError('');
        } catch (error) {
            if (revision === generation.current) setError(errorMessage(error));
        }
    }, []);

    const invalidate = useCallback(() => { generation.current++; }, []);

    useEffect(() => {
        let active = true;
        queueMicrotask(() => { if (active) void refresh(); });
        const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
            if (area === 'local' && (changes.browserlock_settings || changes.browserlock_lockstate)) {
                void refresh();
            }
        };
        globalThis.chrome?.storage?.onChanged?.addListener(listener);
        return () => {
            active = false;
            invalidate();
            globalThis.chrome?.storage?.onChanged?.removeListener(listener);
        };
    }, [refresh, invalidate]);

    useEffect(() => {
        document.documentElement.dataset.theme = snapshot?.settings.theme ?? 'system';
    }, [snapshot?.settings.theme]);

    return { snapshot, error, refresh };
}

