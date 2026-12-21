import { useEffect, useState } from 'react';

export function useShortcut() {
    const [shortcut, setShortcut] = useState('');
    useEffect(() => {
        let mounted = true;
        const refresh = async () => {
            try {
                const commands = await chrome.commands.getAll();
                if (mounted) setShortcut(commands.find(command => command.name === 'lock_browser')?.shortcut ?? '');
            } catch {
                if (mounted) setShortcut('');
            }
        };
        void refresh();
        window.addEventListener('focus', refresh);
        return () => {
            mounted = false;
            window.removeEventListener('focus', refresh);
        };
    }, []);
    return shortcut;
}

