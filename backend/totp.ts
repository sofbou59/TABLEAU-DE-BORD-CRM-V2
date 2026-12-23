import crypto from 'crypto';

/**
 * Double authentification par code à 6 chiffres (TOTP, RFC 6238), compatible avec
 * Microsoft Authenticator, Google Authenticator, etc.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function base32Decode(secret: string): Buffer {
  const clean = secret.replace(/[\s=]/g, '').toUpperCase();
  let bits = '';
  for (const c of clean) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error('secret invalide');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function hotp(key: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = h[h.length - 1] & 0x0f;
  const code = ((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString();
  return code.padStart(6, '0');
}

const lastUsedStep = new Map<string, number>();

/**
 * Vérifie un code (tolérance ±30 s). Un même code ne peut servir qu'une fois
 * (protection contre la réutilisation d'un code intercepté).
 */
export function verifyTotp(secret: string, code: string, accountKey: string): boolean {
  const clean = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const key = base32Decode(secret);
  const step = Math.floor(Date.now() / 30_000);
  for (const delta of [0, -1, 1]) {
    const s = step + delta;
    const expected = hotp(key, s);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) {
      if ((lastUsedStep.get(accountKey) ?? -1) >= s) return false;
      lastUsedStep.set(accountKey, s);
      return true;
    }
  }
  return false;
}

export const totpUri = (secret: string, login: string) =>
  `otpauth://totp/${encodeURIComponent(`Q3 Expertise CRM:${login}`)}?secret=${secret}&issuer=${encodeURIComponent('Q3 Expertise CRM')}&algorithm=SHA1&digits=6&period=30`;
