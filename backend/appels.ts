import crypto from 'crypto';
import express, { Router } from 'express';
import { audit } from './audit';
import { getServerSettings, saveServerSettings } from './serverSettings';

/**
 * Appels entrants : la téléphonie (Keyyo ou autre) appelle une adresse du CRM à chaque appel reçu, avec le numéro
 * de l'appelant. Les navigateurs connectés relèvent ces appels et ouvrent la bonne fiche (client connu → appel client,
 * numéro inconnu → nouvelle fiche prospect). Le serveur ne garde que les 50 derniers appels, en mémoire.
 */
type Appel = { id: number; at: string; numero: string; ligne?: string };
const appels: Appel[] = [];
let seq = 0;
const cle = (): string => {
  const s = getServerSettings() as any;
  if (!s.appelsCle) saveServerSettings({ ...s, appelsCle: crypto.randomBytes(18).toString('base64url') });
  return (getServerSettings() as any).appelsCle;
};
const norm = (v: unknown) => String(v ?? '').replace(/[^\d+]/g, '').slice(0, 20);

export function appelsPublicRouter(): Router {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '8kb' }), express.json({ limit: '8kb' }));
  // GET ou POST : /public/appel?cle=…&numero=… (noms acceptés : numero, caller, from, callerid, ani)
  r.all('/appel', (req, res) => {
    const q = { ...(req.query as any), ...(req.body || {}) };
    const k = String(q.cle || req.get('x-appel-key') || '');
    const ref = cle();
    if (k.length !== ref.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(ref))) return res.status(403).json({ error: 'Clé invalide' });
    // Keyyo : une notification par changement d'état (SETUP = sonnerie, CONNECT = décroché, RELEASE = raccroché) ;
    // seule la sonnerie ouvre la fiche. Numéros au format international (33…) ramenés au format français (0…).
    const type = String(q.type || '').toUpperCase();
    if (type && type !== 'SETUP' && !type.startsWith('_')) return res.json({ ok: true, ignore: type });
    let numero = norm(q.numero || q.caller || q.from || q.callerid || q.ani);
    if (/^\+?33\d{9}$/.test(numero)) numero = `0${numero.replace(/^\+?33/, '')}`;
    if (numero.replace(/\D/g, '').length < 6) return res.status(400).json({ error: 'Numéro manquant' });
    // Même appel notifié deux fois en quelques secondes : une seule ouverture de fiche
    const last = appels[appels.length - 1];
    if (last && last.numero === numero && Date.now() - Date.parse(last.at) < 15_000) return res.json({ ok: true, doublon: true });
    appels.push({ id: ++seq, at: new Date().toISOString(), numero, ligne: String(q.ligne || q.callee || q.to || q.called || '').slice(0, 30) || undefined });
    if (appels.length > 50) appels.shift();
    res.json({ ok: true });
  });
  return r;
}

export function appelsRouter(): Router {
  const r = express.Router();
  /** Appels reçus depuis le dernier relevé (le navigateur garde le dernier numéro vu). */
  r.get('/entrants', (req, res) => {
    // since = -1 : premier relevé du navigateur (on ne rejoue pas les appels déjà reçus)
    const since = Number(req.query.since);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ dernier: seq, appels: Number.isFinite(since) && since >= 0 ? appels.filter((a) => a.id > since && Date.now() - Date.parse(a.at) < 120_000) : [] });
  });
  /** Réglages (administrateurs) : adresse à donner à la téléphonie. */
  r.get('/reglages', (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ cle: cle() });
  });
  r.post('/reglages/nouvelle-cle', (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    saveServerSettings({ ...(getServerSettings() as any), appelsCle: crypto.randomBytes(18).toString('base64url') });
    audit({ login: req.user.login, action: 'parametres.appels', detail: 'nouvelle clé' });
    res.json({ cle: cle() });
  });
  return r;
}
