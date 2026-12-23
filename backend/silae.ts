import express, { Router } from 'express';
import { audit } from './audit';
import { decrypt, encrypt } from './crypto';
import { Entite, entiteOf, keyFor } from './entite';
import { getServerSettings, saveServerSettings } from './serverSettings';

/**
 * API Silae (paie) : réglages et test de connexion réel. L'adresse, le mode d'authentification et les chemins
 * viennent de la documentation remise par Silae avec l'accès API : rien n'est supposé ici. La clé est chiffrée
 * et jamais renvoyée au navigateur. La récupération automatique du nombre de bulletins par dossier sera branchée
 * sur le chemin indiqué par cette documentation.
 */
export interface SilaeSettings {
  baseUrl: string;
  /** En-tête d'authentification : « Authorization: Bearer <clé> » ou un en-tête propre à Silae */
  authHeader: string;
  authPrefix: string;
  tokenEnc?: string;
  tokenLast4?: string;
  testPath: string;
  /** Chemin listant les bulletins d'un dossier pour une période ({DOSSIER_SILAE}, {PERIODE} AAAA-MM) */
  bulletinsPath: string;
}
const EMPTY: SilaeSettings = { baseUrl: '', authHeader: 'Authorization', authPrefix: 'Bearer ', testPath: '', bulletinsPath: '' };
export const silaeSettings = (e: Entite = 'compta'): SilaeSettings => ({ ...EMPTY, ...((getServerSettings() as any)[keyFor('silae', e)] || {}) });

const view = (e: Entite) => {
  const s = silaeSettings(e);
  return { baseUrl: s.baseUrl, authHeader: s.authHeader, authPrefix: s.authPrefix, testPath: s.testPath, bulletinsPath: s.bulletinsPath, tokenLast4: s.tokenEnc ? s.tokenLast4 || '' : '', configured: Boolean(s.baseUrl && s.tokenEnc) };
};

export async function silaeCall(p: string, e: Entite = 'compta'): Promise<{ status: number; text: string }> {
  const s = silaeSettings(e);
  const url = new URL(p.replace(/^\/?/, ''), s.baseUrl.endsWith('/') ? s.baseUrl : `${s.baseUrl}/`);
  if (url.protocol !== 'https:') throw new Error('L’adresse de l’API doit commencer par https://');
  const token = s.tokenEnc ? decrypt(s.tokenEnc) : '';
  const r = await fetch(url, { headers: { [s.authHeader || 'Authorization']: `${s.authPrefix ?? ''}${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 600) };
}

export function silaeRouter(): Router {
  const r = express.Router();
  r.use((req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Réservé aux administrateurs.' })));
  r.get('/settings', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(view(entiteOf(req.query.entite)));
  });
  r.put('/settings', (req, res) => {
    const b = req.body || {};
    const e = entiteOf(req.query.entite);
    const next: SilaeSettings = { ...silaeSettings(e) };
    if (typeof b.baseUrl === 'string') {
      const u = b.baseUrl.trim();
      if (u && !/^https:\/\/[^\s]+$/i.test(u)) return res.status(400).json({ error: 'L’adresse doit commencer par https://' });
      if (u !== next.baseUrl) {
        delete next.tokenEnc; // nouvelle adresse : la clé enregistrée n'y est jamais envoyée, elle est à ressaisir
        delete next.tokenLast4;
      }
      next.baseUrl = u;
    }
    if (typeof b.authHeader === 'string') {
      const h = b.authHeader.trim();
      if (h && !/^[A-Za-z0-9-]{1,60}$/.test(h)) return res.status(400).json({ error: 'Nom d’en-tête invalide.' });
      next.authHeader = h || 'Authorization';
    }
    if (typeof b.authPrefix === 'string') next.authPrefix = b.authPrefix.slice(0, 30);
    for (const k of ['testPath', 'bulletinsPath'] as const) if (typeof b[k] === 'string') next[k] = b[k].trim().slice(0, 300);
    if (typeof b.token === 'string') {
      const t = b.token.trim();
      if (t) {
        if (t.length < 8 || /\s/.test(t)) return res.status(400).json({ error: 'Clé invalide.' });
        next.tokenEnc = encrypt(t);
        next.tokenLast4 = t.slice(-4);
      } else {
        delete next.tokenEnc;
        delete next.tokenLast4;
      }
    }
    saveServerSettings({ ...getServerSettings(), [keyFor('silae', e)]: next } as any);
    audit({ login: req.user!.login, action: 'parametres.silae', detail: (e === 'social' ? 'Q3 Social : ' : '') + typeof b.token === 'string' ? (b.token ? 'clé remplacée' : 'clé supprimée') : 'réglages' });
    res.json(view(e));
  });
  /** Vrai appel à Silae (GET sur le chemin de test) avec la clé enregistrée. */
  r.post('/test', async (req, res) => {
    const e = entiteOf(req.query.entite);
    const s = silaeSettings(e);
    if (!s.baseUrl || !s.tokenEnc || !s.testPath) return res.status(400).json({ error: 'Renseignez l’adresse, la clé et le chemin de test.' });
    try {
      const out = await silaeCall(s.testPath, e);
      if (out.status === 401 || out.status === 403) return res.json({ ok: false, detail: `Clé refusée par Silae (${out.status}).` });
      if (out.status >= 200 && out.status < 300) return res.json({ ok: true, detail: `Connexion Silae réussie (réponse ${out.status}).` });
      res.json({ ok: false, detail: `Silae a répondu ${out.status} : ${out.text.slice(0, 200)}` });
    } catch (e: any) {
      res.json({ ok: false, detail: e?.name === 'TimeoutError' ? 'Silae ne répond pas.' : `Silae injoignable (${e?.message || 'erreur'}).` });
    }
  });
  return r;
}
