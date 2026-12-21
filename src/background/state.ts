// Every transition and browser event is serialized through the same queue.
// A failed operation must never poison subsequent work.
let tail: Promise<unknown> = Promise.resolve();

export function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation);
    tail = result.catch(() => undefined);
    return result;
}

export function dispatch(operation: () => Promise<unknown>): void {
    void enqueue(operation).catch(error => console.error('[Browser Lock]', error));
}

export interface WindowSnapshot {
    id: number;
    state: 'normal' | 'maximized' | 'fullscreen';
}

export interface Journal {
    lockedAt: number | null;
    windows: WindowSnapshot[];
    focusedId: number | null;
    startup: boolean;
    screenId: number | null;
    // A closed lock window is recreated on browser activity, never just because it was closed.
    dismissedAt: number | null;
}

const KEY = 'browserlock_window_journal';
export const emptyJournal = (): Journal => ({
    lockedAt: null, windows: [], focusedId: null, startup: false, screenId: null, dismissedAt: null,
});

export async function getJournal(): Promise<Journal> {
    const result = await chrome.storage.session.get(KEY);
    return { ...emptyJournal(), ...(result[KEY] as Partial<Journal> | undefined) };
}

export async function saveJournal(journal: Journal): Promise<void> {
    await chrome.storage.session.set({ [KEY]: journal });
}
