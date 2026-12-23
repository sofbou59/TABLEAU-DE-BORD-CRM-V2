import express, { Router } from 'express';
import { audit } from './audit';
import { decrypt, encrypt } from './crypto';
import { Entite, entiteOf, keyFor } from './entite';
import { getServerSettings, saveServerSettings } from './serverSettings';

/**
 * API Pennylane « Groupe » (Firm Group API) : création des dossiers clients (« companies ») depuis le CRM.
 * Pennylane n'expose pas les « prospects » de son CRM Cabinet par API : seule la création du dossier client est automatisée.
 * Tout est réglable dans Paramètres › 3 (adresse, jeton, chemins, contenu de la requête), d'après la documentation
 * fournie par Pennylane à l'activation : rien n'est supposé ici. Le jeton est chiffré et jamais renvoyé au navigateur.
 */
export interface PennylaneSettings {
  baseUrl: string;
  tokenEnc?: string;
  tokenLast4?: string;
  /** Chemin de test (GET), ex. une liste lue avec le jeton */
  testPath: string;
  /** Chemin de création d'un dossier client (POST) */
  createPath: string;
  /** Corps JSON de la création, avec variables {RAISON_SOCIALE}, {SIREN}… (selon la documentation Pennylane) */
  bodyTemplate: string;
}
const EMPTY: PennylaneSettings = { baseUrl: '', testPath: '', createPath: '', bodyTemplate: '' };

export const pennylaneSettings = (e: Entite = 'compta'): PennylaneSettings => ({ ...EMPTY, ...((getServerSettings() as any)[keyFor('pennylane', e)] || {}) });
export const isPennylaneApiConfigured = (e: Entite = 'compta') => {
  const s = pennylaneSettings(e);
  return Boolean(s.baseUrl && s.tokenEnc && s.createPath && s.bodyTemplate);
};

export const PENNYLANE_VARIABLES = [
  'NUM_DOSSIER',
  'NOM_DOSSIER',
  'RAISON_SOCIALE',
  'FORME',
  'SIREN',
  'SIRET',
  'ADRESSE',
  'CODE_POSTAL',
  'VILLE',
  'DIRIGEANT',
  'EMAIL',
  'TELEPHONE',
  'CLOTURE',
  'EXPERT_COMPTABLE',
  'COLLABORATEUR',
];

const jsonEscape = (v: unknown) => JSON.stringify(String(v ?? '')).slice(1, -1);
/** Remplit le modèle JSON ; le résultat doit rester un JSON valide. */
export function buildPennylaneBody(tpl: string, values: Record<string, unknown>): unknown {
  const filled = tpl.replace(/\{([A-Z_]+)\}/g, (m, k) => (k in values ? jsonEscape(values[k]) : m));
  return JSON.parse(filled);
}

async function call(method: 'GET' | 'POST', p: string, body?: unknown, e: Entite = 'compta'): Promise<{ status: number; text: string }> {
  const s = pennylaneSettings(e);
  const token = s.tokenEnc ? decrypt(s.tokenEnc) : '';
  const url = new URL(p.replace(/^\/?/, ''), s.baseUrl.endsWith('/') ? s.baseUrl : `${s.baseUrl}/`);
  if (url.protocol !== 'https:') throw new Error('L’adresse de l’API doit commencer par https://');
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 600) };
}

/** Création réelle du dossier client dans Pennylane ; le statut renvoyé est celui de Pennylane. */
export async function createPennylaneCompany(values: Record<string, unknown>, e: Entite = 'compta'): Promise<{ ok: boolean; detail: string }> {
  const s = pennylaneSettings(e);
  let body: unknown;
  try {
    body = buildPennylaneBody(s.bodyTemplate, values);
  } catch {
    return { ok: false, detail: 'Modèle de requête Pennylane invalide (JSON) : corrigez-le dans Paramètres › 3.' };
  }
  try {
    const r = await call('POST', s.createPath, body, e);
    if (r.status >= 200 && r.status < 300) return { ok: true, detail: `Dossier créé dans Pennylane (réponse ${r.status}).` };
    return { ok: false, detail: `Pennylane a refusé la création (${r.status}) : ${r.text.slice(0, 200)}` };
  } catch (e: any) {
    return { ok: false, detail: e?.name === 'TimeoutError' ? 'Pennylane ne répond pas.' : `Pennylane injoignable (${e?.message || 'erreur'}).` };
  }
}

// ─── Facturation : factures clientes dans le Pennylane du cabinet (API « entreprise » de Q3 Expertise) ─────
/**
 * Compte Pennylane du cabinet lui-même (distinct de l'API Groupe) : création des factures à partir des temps
 * validés. Adresse, jeton, chemin et contenu de la requête viennent de la documentation Pennylane (Paramètres › 3).
 * Dans le modèle, "{LIGNES}" est remplacé par la liste des lignes, chacune construite avec le modèle de ligne.
 */
export interface PennylaneFacturation {
  baseUrl: string;
  tokenEnc?: string;
  tokenLast4?: string;
  path: string;
  bodyTemplate: string;
  lineTemplate: string;
}
const EMPTY_FACT: PennylaneFacturation = { baseUrl: '', path: '', bodyTemplate: '', lineTemplate: '' };
export const facturationSettings = (e: Entite = 'compta'): PennylaneFacturation => ({ ...EMPTY_FACT, ...((getServerSettings() as any)[keyFor('pennylaneFacturation', e)] || {}) });
export const isFacturationConfigured = (e: Entite = 'compta') => {
  const s = facturationSettings(e);
  return Boolean(s.baseUrl && s.tokenEnc && s.path && s.bodyTemplate && s.lineTemplate);
};
export const FACTURE_VARIABLES = ['PENNYLANE_CLIENT_ID', 'NUM_DOSSIER', 'RAISON_SOCIALE', 'DATE', 'ECHEANCE', 'LIBELLE', 'TOTAL_HT', 'LIGNES'];
export const LIGNE_VARIABLES = ['LIBELLE', 'QUANTITE', 'PRIX_HT', 'MONTANT_HT', 'UNITE', 'TVA', 'CODE', 'PRODUIT_ID'];

export function buildFactureBody(s: PennylaneFacturation, values: Record<string, unknown>, lignes: Record<string, unknown>[]): unknown {
  const lines = lignes.map((l) => buildPennylaneBody(s.lineTemplate, l));
  const tpl = s.bodyTemplate.replace(/"\{LIGNES\}"/g, JSON.stringify(lines));
  return buildPennylaneBody(tpl, values);
}

/** Création réelle de la facture ; renvoie la réponse de Pennylane (identifiant ou numéro si fourni). */
export async function createPennylaneInvoice(values: Record<string, unknown>, lignes: Record<string, unknown>[], e: Entite = 'compta'): Promise<{ ok: boolean; detail: string; ref?: string }> {
  const s = facturationSettings(e);
  if (!isFacturationConfigured(e)) return { ok: false, detail: 'Facturation Pennylane non configurée (Paramètres › 3 › Facturation).' };
  let body: unknown;
  try {
    body = buildFactureBody(s, values, lignes);
  } catch {
    return { ok: false, detail: 'Modèle de facture Pennylane invalide (JSON) : corrigez-le dans Paramètres › 3.' };
  }
  try {
    const token = s.tokenEnc ? decrypt(s.tokenEnc) : '';
    const url = new URL(s.path.replace(/^\/?/, ''), s.baseUrl.endsWith('/') ? s.baseUrl : `${s.baseUrl}/`);
    if (url.protocol !== 'https:') return { ok: false, detail: 'L’adresse de l’API doit commencer par https://' };
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = (await r.text().catch(() => '')).slice(0, 2000);
    if (r.status < 200 || r.status >= 300) return { ok: false, detail: `Pennylane a refusé la facture (${r.status}) : ${text.slice(0, 200)}` };
    let ref = '';
    try {
      const j = JSON.parse(text);
      ref = String(j.invoice_number || j.number || j.id || j.invoice?.id || '');
    } catch {
      /* réponse non JSON */
    }
    return { ok: true, detail: `Facture créée dans Pennylane (réponse ${r.status}${ref ? `, réf. ${ref}` : ''}).`, ref };
  } catch (e: any) {
    return { ok: false, detail: e?.name === 'TimeoutError' ? 'Pennylane ne répond pas.' : `Pennylane injoignable (${e?.message || 'erreur'}).` };
  }
}

const viewFact = (e: Entite) => {
  const s = facturationSettings(e);
  return { baseUrl: s.baseUrl, path: s.path, bodyTemplate: s.bodyTemplate, lineTemplate: s.lineTemplate, tokenLast4: s.tokenEnc ? s.tokenLast4 || '' : '', configured: isFacturationConfigured(e), variables: FACTURE_VARIABLES, lineVariables: LIGNE_VARIABLES };
};

const view = (e: Entite) => {
  const s = pennylaneSettings(e);
  return { baseUrl: s.baseUrl, testPath: s.testPath, createPath: s.createPath, bodyTemplate: s.bodyTemplate, tokenLast4: s.tokenEnc ? s.tokenLast4 || '' : '', configured: isPennylaneApiConfigured(e), variables: PENNYLANE_VARIABLES, webhook: Boolean(process.env.PENNYLANE_WEBHOOK_URL) };
};

export function pennylaneRouter(): Router {
  const r = express.Router();
  r.use((req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Réservé aux administrateurs.' })));
  r.get('/settings', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(view(entiteOf(req.query.entite)));
  });
  r.put('/settings', (req, res) => {
    const b = req.body || {};
    const e = entiteOf(req.query.entite);
    const cur = pennylaneSettings(e);
    const next: PennylaneSettings = { ...cur };
    if (typeof b.baseUrl === 'string') {
      const u = b.baseUrl.trim();
      if (u && !/^https:\/\/[^\s]+$/i.test(u)) return res.status(400).json({ error: 'L’adresse doit commencer par https://' });
      if (u !== next.baseUrl) {
        delete next.tokenEnc; // nouvelle adresse : la clé enregistrée n'y est jamais envoyée, elle est à ressaisir
        delete next.tokenLast4;
      }
      next.baseUrl = u;
    }
    for (const k of ['testPath', 'createPath'] as const) if (typeof b[k] === 'string') next[k] = b[k].trim().slice(0, 300);
    if (typeof b.bodyTemplate === 'string') {
      const t = b.bodyTemplate.slice(0, 5000);
      if (t.trim()) {
        try {
          buildPennylaneBody(t, Object.fromEntries(PENNYLANE_VARIABLES.map((v) => [v, 'x'])));
        } catch {
          return res.status(400).json({ error: 'Le modèle de requête doit être un JSON valide (les variables entre guillemets).' });
        }
      }
      next.bodyTemplate = t;
    }
    if (typeof b.token === 'string') {
      const t = b.token.trim();
      if (t) {
        if (t.length < 10 || /\s/.test(t)) return res.status(400).json({ error: 'Jeton invalide.' });
        next.tokenEnc = encrypt(t);
        next.tokenLast4 = t.slice(-4);
      } else {
        delete next.tokenEnc;
        delete next.tokenLast4;
      }
    }
    saveServerSettings({ ...getServerSettings(), [keyFor('pennylane', e)]: next } as any);
    audit({ login: req.user!.login, action: 'parametres.pennylane', detail: (e === 'social' ? 'Q3 Social : ' : '') + typeof b.token === 'string' ? (b.token ? 'jeton remplacé' : 'jeton supprimé') : 'réglages' });
    res.json(view(e));
  });
  r.get('/facturation', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(viewFact(entiteOf(req.query.entite)));
  });
  r.put('/facturation', (req, res) => {
    const b = req.body || {};
    const e = entiteOf(req.query.entite);
    const next: PennylaneFacturation = { ...facturationSettings(e) };
    if (typeof b.baseUrl === 'string') {
      const u = b.baseUrl.trim();
      if (u && !/^https:\/\/[^\s]+$/i.test(u)) return res.status(400).json({ error: 'L’adresse doit commencer par https://' });
      if (u !== next.baseUrl) {
        delete next.tokenEnc; // nouvelle adresse : la clé enregistrée n'y est jamais envoyée, elle est à ressaisir
        delete next.tokenLast4;
      }
      next.baseUrl = u;
    }
    if (typeof b.path === 'string') next.path = b.path.trim().slice(0, 300);
    for (const k of ['bodyTemplate', 'lineTemplate'] as const) if (typeof b[k] === 'string') next[k] = b[k].slice(0, 5000);
    if (next.bodyTemplate.trim() && next.lineTemplate.trim()) {
      try {
        const v = Object.fromEntries([...FACTURE_VARIABLES, ...LIGNE_VARIABLES].map((x) => [x, 'x']));
        buildFactureBody(next, v, [v]);
      } catch {
        return res.status(400).json({ error: 'Les modèles doivent être du JSON valide (variables entre guillemets, "{LIGNES}" pour la liste des lignes).' });
      }
    }
    if (typeof b.token === 'string') {
      const t = b.token.trim();
      if (t) {
        if (t.length < 10 || /\s/.test(t)) return res.status(400).json({ error: 'Jeton invalide.' });
        next.tokenEnc = encrypt(t);
        next.tokenLast4 = t.slice(-4);
      } else {
        delete next.tokenEnc;
        delete next.tokenLast4;
      }
    }
    saveServerSettings({ ...getServerSettings(), [keyFor('pennylaneFacturation', e)]: next } as any);
    audit({ login: req.user!.login, action: 'parametres.pennylane_facturation', detail: (e === 'social' ? 'Q3 Social : ' : '') + typeof b.token === 'string' ? (b.token ? 'jeton remplacé' : 'jeton supprimé') : 'réglages' });
    res.json(viewFact(e));
  });

  /** Vrai appel à Pennylane (GET sur le chemin de test) avec le jeton enregistré. */
  r.post('/test', async (req, res) => {
    const e = entiteOf(req.query.entite);
    const s = pennylaneSettings(e);
    if (!s.baseUrl || !s.tokenEnc || !s.testPath) return res.status(400).json({ error: 'Renseignez l’adresse, le jeton et le chemin de test.' });
    try {
      const out = await call('GET', s.testPath, undefined, e);
      if (out.status === 401 || out.status === 403) return res.json({ ok: false, detail: `Jeton refusé par Pennylane (${out.status}).` });
      if (out.status >= 200 && out.status < 300) return res.json({ ok: true, detail: `Connexion réussie (réponse ${out.status}).` });
      res.json({ ok: false, detail: `Pennylane a répondu ${out.status} : ${out.text.slice(0, 200)}` });
    } catch (e: any) {
      res.json({ ok: false, detail: e?.name === 'TimeoutError' ? 'Pennylane ne répond pas.' : `Pennylane injoignable (${e?.message || 'erreur'}).` });
    }
  });
  return r;
}
