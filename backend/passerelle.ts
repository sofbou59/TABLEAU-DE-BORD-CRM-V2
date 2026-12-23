import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Router } from 'express';
import { audit } from './audit';
import { config, entiteEspace, Espace, Structure } from './config';
import { findDossier, getDossiers, requireDossierAccess } from './dossiers';
import { readFile, sanitizeFileName, saveFile } from './files';
import { createTicket, personnes } from './tickets';
import { findUser, StoredUser } from './users';
import { createSessionCookie } from './session';

/**
 * Passerelle entre les espaces (Q3 Expertise, Q3 Social, Consulting), qui sont des serveurs séparés :
 * - envoi d'un document de la GED vers le même client dans un autre espace (GED + NAS de l'espace destinataire) ;
 * - transmission d'un ticket à un autre espace ;
 * - passage d'un espace à l'autre sans se reconnecter (le compte doit exister dans l'espace d'arrivée).
 * Les serveurs se reconnaissent par un secret partagé (PASSERELLE_SECRET) : chaque message est signé (HMAC) et daté
 * (5 min) ; les adresses des autres espaces viennent du .env (ESPACES), jamais du navigateur.
 */
const MAX_DOC = 20 * 1024 * 1024;
const DOSSIER_RECU = 'RECU_ESPACES';

const signe = (texte: string) => crypto.createHmac('sha256', config.passerelleSecret).update(texte).digest('hex');
const egal = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cible = (s: unknown): Espace | undefined => config.espaces.find((e) => e.structure === s && e.structure !== config.structure);
const siren = (v: unknown) => String(v || '').replace(/\D/g, '').slice(0, 9);

async function envoyer(e: Espace, message: Record<string, unknown>): Promise<{ ok: boolean; detail: string }> {
  const corps = JSON.stringify({ ...message, de: { structure: config.structure, nom: config.structureNom }, pour: e.structure });
  const ts = String(Date.now());
  try {
    const r = await fetch(`${e.urlInterne}/passerelle/recevoir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Q3-Passerelle': `${ts}.${signe(`${ts}.${corps}`)}` },
      body: corps,
      signal: AbortSignal.timeout(30_000),
    });
    const d: any = await r.json().catch(() => ({}));
    return { ok: r.ok && d.ok !== false, detail: String(d.detail || d.error || `${e.nom} a répondu ${r.status}`).slice(0, 300) };
  } catch (err: any) {
    return { ok: false, detail: `${e.nom} injoignable (${err?.name === 'TimeoutError' ? 'délai dépassé' : 'connexion impossible'}).` };
  }
}

/** Destinataire dans l'espace d'arrivée : le collaborateur fixe du dossier, sinon le suppléant, sinon un administrateur. */
function destinataire(p: any): string {
  const ids = personnes();
  const existe = (id?: string) => Boolean(id) && ids.some((x) => x.profileId === id);
  if (p && existe(p.collabFixe)) return p.collabFixe;
  if (p && existe(p.collabSuppleant)) return p.collabSuppleant;
  return ids.find((x) => x.admin)?.profileId || ids[0]?.profileId || '';
}
const auteurPasserelle = (de: string): StoredUser => ({ login: `passerelle:${de}`, profileId: `espace:${de}`, role: 'admin', passwordHash: '', sessionVersion: 0, createdAt: '' }) as StoredUser;
const nomDossier = (p: any) => [p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom || `Dossier ${p.id}`;

/** Copie aussi le document dans le dossier NAS du client (« N° - SOCIÉTÉ »), s'il existe sur le NAS de cet espace. */
function copieNas(p: any, nom: string, data: Buffer, deNom: string): string {
  const root = entiteEspace() === 'social' ? process.env.NAS_ROOT_SOCIAL : process.env.NAS_ROOT;
  const num = entiteEspace() === 'social' ? p.numClientSocial : p.numClient;
  if (!root || !num) return '';
  try {
    const dossier = fs.readdirSync(root).find((d) => d.startsWith(`${num} - `));
    if (!dossier) return '';
    const dir = path.join(path.resolve(root), dossier, `Reçu de ${sanitizeFileName(deNom)}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, nom), data);
    return ` et sur le NAS (${dossier})`;
  } catch {
    return ' (copie sur le NAS impossible)';
  }
}

/** Réception (sans session : message signé par un autre espace). */
export function passerellePublicRouter(): Router {
  const r = express.Router();
  const nonces = new Map<string, number>();

  r.post('/recevoir', express.raw({ type: () => true, limit: Math.ceil(MAX_DOC * 1.4) + 100_000 }), (req, res) => {
    if (!config.passerelleSecret) return res.status(404).end();
    const [ts, sig] = String(req.get('X-Q3-Passerelle') || '').split('.');
    const corps = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!ts || !sig || Math.abs(Date.now() - Number(ts)) > 5 * 60_000 || !egal(sig, signe(`${ts}.${corps}`))) {
      audit({ login: 'passerelle', action: 'passerelle.refuse', ip: req.ip });
      return res.status(401).json({ error: 'Message non reconnu.' });
    }
    let m: any;
    try {
      m = JSON.parse(corps);
    } catch {
      return res.status(400).json({ error: 'Message illisible.' });
    }
    if (m.pour !== config.structure) return res.status(400).json({ error: 'Message destiné à un autre espace.' });
    const deNom = String(m.de?.nom || 'autre espace').slice(0, 60);
    const p = siren(m.siren).length === 9 ? getDossiers().find((d) => siren(d.siren) === siren(m.siren) && !d.supprime) : undefined;
    const auteur = String(m.auteur || '').slice(0, 120);
    try {
      if (m.type === 'document') {
        if (!p) return res.json({ ok: false, detail: `Aucun dossier avec le SIREN ${siren(m.siren) || '(absent)'} dans ${config.structureNom} : document non transmis.` });
        const nom = sanitizeFileName(m.fichier?.nom);
        const data = Buffer.from(String(m.fichier?.base64 || ''), 'base64');
        if (!data.length || data.length > MAX_DOC) return res.json({ ok: false, detail: 'Document vide ou trop volumineux (20 Mo maximum).' });
        saveFile(String(p.id), DOSSIER_RECU, nom, data, auteur, `Envoyé depuis ${deNom}`);
        const nas = copieNas(p, nom, data, deNom);
        createTicket(auteurPasserelle(m.de?.structure), {
          titre: `Document reçu de ${deNom} : ${nom}`,
          description: [`Envoyé par ${auteur} depuis ${deNom}.`, m.message ? `Message : ${String(m.message).slice(0, 4000)}` : '', `Rangé dans la GED du dossier (« Reçus des autres espaces »)${nas}.`].filter(Boolean).join('\n'),
          assigneA: destinataire(p),
          dossierId: p.id,
        });
        audit({ login: `passerelle:${m.de?.structure}`, action: 'passerelle.document', dossier: p.id, detail: `${nom} de ${auteur}` });
        return res.json({ ok: true, detail: `Document rangé dans le dossier ${nomDossier(p)} de ${config.structureNom}${nas} ; ticket créé.` });
      }
      if (m.type === 'ticket') {
        const t = createTicket(auteurPasserelle(m.de?.structure), {
          titre: `[${deNom}] ${String(m.titre || '').slice(0, 180)}`,
          description: [`Transmis par ${auteur} depuis ${deNom}.`, m.raisonSociale ? `Client : ${String(m.raisonSociale).slice(0, 200)}${siren(m.siren) ? ` (SIREN ${siren(m.siren)})` : ''}` : '', '', String(m.description || '').slice(0, 15_000)].filter((x) => x !== '').join('\n'),
          assigneA: destinataire(p),
          dossierId: p?.id,
          priorite: m.urgent ? 'urgente' : 'normale',
        });
        audit({ login: `passerelle:${m.de?.structure}`, action: 'passerelle.ticket', dossier: p?.id, detail: `#${t.numero} de ${auteur}` });
        return res.json({ ok: true, detail: `Ticket #${t.numero} créé dans ${config.structureNom}${p ? ` (dossier ${nomDossier(p)})` : ''}.` });
      }
      res.status(400).json({ error: 'Type de message inconnu.' });
    } catch (e: any) {
      res.json({ ok: false, detail: e?.message || 'Réception impossible.' });
    }
  });

  /** Arrivée depuis un autre espace : jeton signé, valable 60 s, utilisable une fois ; le compte doit exister ici. */
  r.get('/connexion', (req, res) => {
    if (!config.passerelleSecret) return res.status(404).end();
    const [b64, sig] = String(req.query.t || '').split('.');
    let t: any = null;
    try {
      if (b64 && sig && egal(sig, signe(b64))) t = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    } catch {
      t = null;
    }
    const now = Date.now();
    for (const [k, exp] of nonces) if (exp < now) nonces.delete(k);
    if (!t || t.to !== config.structure || !(t.exp > now) || nonces.has(t.nonce)) return res.redirect('/login');
    nonces.set(t.nonce, t.exp);
    const user = findUser(String(t.login || ''));
    if(user?.role!=='admin')return res.redirect('/login');
    if (!user || user.disabled) {
      audit({ login: String(t.login || '').slice(0, 120), action: 'passerelle.connexion_refusee', ip: req.ip });
      return res.status(403).type('text').send(`Pas de compte actif pour ${String(t.login || '')} dans ${config.structureNom} : demandez à un administrateur de cet espace de vous créer un accès.`);
    }
    createSessionCookie(req, res, user);
    audit({ login: user.login, action: 'connexion', detail: `depuis l'espace ${t.from}`, ip: req.ip });
    // Page intermédiaire : le cookie de session (SameSite=Strict) n'est envoyé qu'après une navigation interne au site
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>Connexion…</title><a href="/">Continuer</a>');
  });
  return r;
}

/** Envois (avec session) : document, ticket, passage vers un autre espace. */
export function passerelleRouter(): Router {
  const r = express.Router();
  const ouverte = (res: express.Response) => {
    if (config.passerelleSecret) return true;
    res.status(400).json({ error: 'Passerelle entre espaces non configurée (PASSERELLE_SECRET et ESPACES dans le .env).' });
    return false;
  };

  r.post('/document', async (req, res) => {
    if (!ouverte(res)) return;
    const b = req.body || {};
    if (!requireDossierAccess(req, res, b.clientId)) return;
    const e = cible(b.cible);
    if (!e) return res.status(400).json({ error: 'Espace de destination inconnu.' });
    const p = findDossier(b.clientId);
    if (!p || siren(p.siren).length !== 9) return res.status(400).json({ error: 'SIREN du dossier absent : impossible de retrouver le client dans l’autre espace.' });
    const data = readFile(String(b.clientId), String(b.dossier || ''), String(b.nom || ''));
    if (!data) return res.status(404).json({ error: 'Document introuvable.' });
    if (data.length > MAX_DOC) return res.status(400).json({ error: 'Document trop volumineux (20 Mo maximum).' });
    const out = await envoyer(e, {
      type: 'document',
      auteur: req.user!.login,
      siren: p.siren,
      raisonSociale: nomDossier(p),
      message: String(b.message || '').slice(0, 4000),
      fichier: { nom: sanitizeFileName(String(b.nom)), base64: data.toString('base64') },
    });
    audit({ login: req.user!.login, action: out.ok ? 'passerelle.envoi_document' : 'passerelle.echec', dossier: p.id, detail: `${b.nom} → ${e.nom} : ${out.detail}` });
    res.json(out);
  });

  r.post('/ticket', async (req, res) => {
    if (!ouverte(res)) return;
    const b = req.body || {};
    const e = cible(b.cible);
    if (!e) return res.status(400).json({ error: 'Espace de destination inconnu.' });
    let p: any;
    if (b.clientId !== undefined && b.clientId !== null && b.clientId !== '') {
      if (!requireDossierAccess(req, res, b.clientId)) return;
      p = findDossier(b.clientId);
    }
    if (!String(b.titre || '').trim()) return res.status(400).json({ error: 'Titre obligatoire.' });
    const out = await envoyer(e, {
      type: 'ticket',
      auteur: req.user!.login,
      titre: String(b.titre).slice(0, 180),
      description: String(b.description || '').slice(0, 15_000),
      urgent: Boolean(b.urgent),
      siren: p?.siren,
      raisonSociale: p ? nomDossier(p) : undefined,
    });
    audit({ login: req.user!.login, action: out.ok ? 'passerelle.envoi_ticket' : 'passerelle.echec', dossier: p?.id, detail: `→ ${e.nom} : ${out.detail}` });
    res.json(out);
  });

  /** Lien de connexion à un autre espace (60 s, une fois). */
  r.post('/connexion', (req, res) => {
    if(req.user?.role!=='admin')return res.status(403).json({error:'Changement réservé aux administrateurs.'});
    if (!ouverte(res)) return;
    const e = cible(req.body?.cible);
    if (!e) return res.status(400).json({ error: 'Espace inconnu.' });
    const b64 = Buffer.from(
      JSON.stringify({ login: req.user!.login, to: e.structure as Structure, from: config.structure, exp: Date.now() + 60_000, nonce: crypto.randomBytes(12).toString('hex') }),
    ).toString('base64url');
    audit({ login: req.user!.login, action: 'passerelle.vers_espace', detail: e.nom, ip: req.ip });
    res.json({ url: `${e.url}/passerelle/connexion?t=${b64}.${signe(b64)}` });
  });
  return r;
}
