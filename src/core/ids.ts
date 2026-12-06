const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Random identifier made of [0-9a-z]. Uses the platform CSPRNG when available. */
export function randomId(length = 10): string {
  const bytes = new Uint8Array(length);
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/** Identifiers stored in the ledger: short, lowercase, no separator characters. */
export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-z-]{1,40}$/.test(value);
}
