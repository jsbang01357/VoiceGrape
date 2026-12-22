/**
 * `pbkdf2$sha256$<iterations>$<base64 salt>$<base64 key>`, the format jCloud uses.
 * Workers' WebCrypto caps PBKDF2 at 100,000 iterations.
 */
const ITERATIONS = 100_000;
const encoder = new TextEncoder();

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$sha256$${ITERATIONS}$${toBase64(salt)}$${toBase64(await derive(password, salt, ITERATIONS))}`;
}

/** Verified when the user does not exist, so response time does not reveal which names are taken. */
export const DUMMY_HASH = `pbkdf2$sha256$${ITERATIONS}$${toBase64(new Uint8Array(16))}$${toBase64(new Uint8Array(32))}`;

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, , iterations, salt, key] = stored.split("$");
  const expected = fromBase64(key);
  const actual = await derive(password, fromBase64(salt), Number(iterations));
  return crypto.subtle.timingSafeEqual(actual, expected);
}
