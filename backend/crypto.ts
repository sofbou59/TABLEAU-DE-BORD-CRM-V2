import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from './config';

/**
 * Chiffrement des données sensibles au repos (RIB, clés d'API) : AES-256-GCM.
 * Clé : variable RIB_ENCRYPTION_KEY (32 octets en base64) ou, à défaut, fichier DATA_DIR/.data-key
 * créé au premier démarrage (droits 600). La clé n'est jamais envoyée au navigateur.
 */

const PREFIX = 'enc:v1:';
let key: Buffer | null = null;

function getKey(): Buffer {
  if (key) return key;
  const fromEnv = process.env.RIB_ENCRYPTION_KEY;
  if (fromEnv) {
    const k = Buffer.from(fromEnv, 'base64');
    if (k.length !== 32) throw new Error('RIB_ENCRYPTION_KEY doit contenir 32 octets encodés en base64.');
    return (key = k);
  }
  const file = path.join(config.dataDir, '.data-key');
  try {
    key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
  } catch {
    fs.mkdirSync(config.dataDir, { recursive: true });
    key = crypto.randomBytes(32);
    fs.writeFileSync(file, key.toString('base64'), { mode: 0o600 });
  }
  return key;
}

export const isEncrypted = (v: unknown): v is string => typeof v === 'string' && v.startsWith(PREFIX);

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}

export function decrypt(value: string): string {
  if (!isEncrypted(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** Initialise la clé au démarrage (erreur immédiate si la clé fournie est invalide). */
export const initCrypto = () => void getKey();
