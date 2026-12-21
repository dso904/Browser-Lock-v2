const ITERATIONS = 600_000;
const encoder = new TextEncoder();

function hex(buffer: ArrayBuffer | Uint8Array): string {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function legacyDigest(password: string): Promise<string> {
    return hex(await crypto.subtle.digest('SHA-256', encoder.encode(password)));
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256,
    ));
}

async function createVerifier(input: string, scheme: 'pbkdf2-sha256' | 'pbkdf2-sha256-legacy'): Promise<string> {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return `${scheme}$${ITERATIONS}$${hex(salt)}$${await derive(input, salt, ITERATIONS)}`;
}

export function hashPassword(password: string): Promise<string> {
    return createVerifier(password, 'pbkdf2-sha256');
}

export function isBareLegacyHash(hash: string): boolean {
    return /^[a-f0-9]{64}$/.test(hash);
}

export function isLegacyHash(hash: string): boolean {
    return isBareLegacyHash(hash) || hash.startsWith('pbkdf2-sha256-legacy$');
}

// Protect existing SHA-256 verifiers immediately without knowing the user's password.
// The first successful authentication replaces the wrapped verifier with a direct one.
export function wrapLegacyHash(hash: string): Promise<string> {
    if (!isBareLegacyHash(hash)) return Promise.resolve(hash);
    return createVerifier(hash, 'pbkdf2-sha256-legacy');
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    let expected: string;
    let actual: string;
    if (isBareLegacyHash(storedHash)) {
        expected = storedHash;
        actual = await legacyDigest(password);
    } else {
        const match = /^pbkdf2-sha256(-legacy)?\$(\d+)\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(storedHash);
        if (!match) return false;
        const iterations = Number(match[2]);
        if (iterations < ITERATIONS || iterations > 2_000_000) return false;
        const salt = Uint8Array.from(match[3].match(/../g)!, byte => parseInt(byte, 16));
        expected = match[4];
        actual = await derive(match[1] ? await legacyDigest(password) : password, salt, iterations);
    }
    let difference = 0;
    for (let i = 0; i < expected.length; i++) {
        difference |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
    }
    return difference === 0;
}

export function generateRecoveryCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const code = Array.from(bytes, byte => alphabet[byte & 31]).join('');
    return code.match(/.{4}/g)!.join('-');
}

export function normalizeRecoveryCode(code: string): string {
    return code.replace(/[\s-]/g, '').toUpperCase();
}

export function verifyRecoveryCode(code: string, storedHash: string): Promise<boolean> {
    return verifyPassword(normalizeRecoveryCode(code), storedHash);
}
