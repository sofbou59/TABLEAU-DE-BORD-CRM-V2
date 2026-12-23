import { config } from './config';
import crypto from 'crypto';
import express, { Router } from 'express';
import { audit } from './audit';
import { getRevision, setEntry } from './store';
import { PROSPECTS_KEY, getDossiers } from './dossiers';
import { jsonFile } from './jsonFile';
import { activeProfiles, createTicket } from './tickets';
import { posteOf } from './access';
import { loadUsers } from './users';

/**
 * Sites internet du cabinet : le formulaire de contact d'un site envoie la demande au CRM, qui crée la fiche
 * prospect (source « Site … ») et un ticket pour l'expert-comptable. Chaque site a sa clé ; l'envoi est limité
 * (anti-robot : champ piège, limite par adresse IP, origine du site vérifiée quand le navigateur l'indique).
 */
export interface Site {
  id: string;
  nom: string;
  url: string;
  cle: string;
  actif: boolean;
  creeLe: string;
  /** Structure qui reçoit les demandes : Q3 Expertise (compta, par défaut) ou Q3 Social (social) */
  structure?: 'compta' | 'social';
}
const store = jsonFile<Site[]>('sites.json', () => []);
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const hits = new Map<string, { n: number; reset: number }>();
const tooMany = (ip: string) => {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { n: 1, reset: now + 3_600_000 });
    return false;
  }
  return ++h.n > 10;
};
const origin = (u: string) => {
  try {
    return new URL(u).origin;
  } catch {
    return '';
  }
};

/** Réception publique (sans connexion) : POST /public/site/:id — formulaire HTML ou JSON. */
export function sitesPublicRouter(): Router {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '32kb' }), express.json({ limit: '32kb' }));
  const cors = (req: express.Request, res: express.Response, site?: Site) => {
    const o = req.get('origin');
    if (site && o && o === origin(site.url)) {
      res.setHeader('Access-Control-Allow-Origin', o);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Site-Key');
      res.setHeader('Access-Control-Allow-Methods', 'POST');
    }
  };
  r.options('/site/:id', (req, res) => {
    cors(req, res, store.read().find((s) => s.id === req.params.id && s.actif));
    res.sendStatus(204);
  });
  r.post('/site/:id', (req, res) => {
    const site = store.read().find((s) => s.id === req.params.id && s.actif);
    cors(req, res, site);
    const b = req.body || {};
    const html = !req.is('application/json');
    const done = (status: number, msg: string) =>
      html
        ? res.status(status).type('html').send(`<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif">${msg}</p>${status < 300 && site ? `<p><a href="${site.url.replace(/"/g, '')}">Retour au site</a></p>` : ''}`)
        : res.status(status).json(status < 300 ? { ok: true, message: msg } : { error: msg });
    if (!site) return done(404, 'Formulaire inconnu.');
    if (tooMany(req.ip || '?')) return done(429, 'Trop de demandes : réessayez plus tard ou appelez-nous.');
    const key = String(req.get('x-site-key') || b.cle || '');
    if (key.length !== site.cle.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(site.cle))) return done(403, 'Clé du formulaire invalide.');
    const o = req.get('origin');
    if (o && o !== origin(site.url)) return done(403, 'Origine non autorisée.');
    if (clean(b.website, 200)) return done(200, 'Merci, votre demande a bien été envoyée.'); // champ piège (robots)
    const email = clean(b.email, 200);
    const nom = clean(b.nom, 100);
    const tel = clean(b.telephone, 30);
    if (!nom || (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !tel)) return done(400, 'Merci d’indiquer votre nom et un e-mail ou un téléphone.');
    const besoins = (Array.isArray(b.besoins) ? b.besoins : String(b.besoins || '').split(','))
      .map((x: string) => clean(x, 40))
      .filter((x: string) => ['presentation_comptes', 'social', 'juridique', 'conseil'].includes(x));
    const now = new Date();
    const dossiers = getDossiers();
    const id = Math.max(Date.now(), ...dossiers.map((d) => Number(d.id) || 0)) + 1;
    const p = {
      id,
      stage: 1,
      statut: 'PROSPECT',
      forme: clean(b.forme, 40),
      raisonSociale: clean(b.societe, 150).toUpperCase(),
      isSocieteACreer: String(b.creation || '') === 'oui',
      siren: clean(b.siret, 20).replace(/\D/g, '').slice(0, 9),
      siret: clean(b.siret, 20).replace(/\D/g, '').slice(0, 14),
      rcs: '',
      codeApe: '',
      activite: clean(b.activite, 200),
      siegeSociale: '',
      cpSiege: clean(b.codePostal, 10),
      villeSiege: clean(b.ville, 80).toUpperCase(),
      capital: 0,
      paysBq: 'FR',
      iban: '',
      codeBic: '',
      banqueNom: '',
      repCiv: '',
      repNom: nom.toUpperCase(),
      repPrenom: clean(b.prenom, 80),
      repTel: tel,
      repMail: email,
      collaborateur: '',
      expertComptable: '',
      source: `Site ${site.nom}`,
      structures: config.structure === 'social' ? { compta: false, social: true } : { compta: true, social: false },
      sourceSite: site.id,
      caEstime: Math.max(0, Math.round(Number(b.ca) || 0)),
      effectif: Math.max(0, Math.round(Number(b.effectif) || 0)),
      nbrEcritures: Math.max(0, Math.round(Number(b.ecritures) || 0)),
      honoHT: 0,
      ttcMois: 0,
      periodicite: 'Mensuelle',
      exercice: '',
      tva: '',
      callNotes: clean(b.message, 4000),
      callSynthese: '',
      besoinsIdentifies: besoins,
      demandeSite: { recueLe: now.toISOString(), message: clean(b.message, 4000), besoins },
      missionsSelectionnees: [],
      creeRev: getRevision() + 1,
      historique: [{ at: now.toLocaleString('fr-FR'), msg: `Demande reçue par le site ${site.nom}` }],
    };
    setEntry(PROSPECTS_KEY, JSON.stringify([...dossiers, p]), `site:${site.id}`);
    audit({ login: `site:${site.nom}`.slice(0, 80), action: 'prospect.site', dossier: id, detail: `${p.raisonSociale || nom} — ${email || tel}`, ip: req.ip });
    // Ticket pour l'expert-comptable (sinon un administrateur)
    const users = loadUsers().filter((u) => !u.disabled);
    const expert = users.find((u) => posteOf(u) === 'expert') || users.find((u) => u.role === 'admin');
    if (expert && activeProfiles().length) {
      try {
        createTicket(expert, {
          type: 'prospect',
          titre: `Nouveau prospect (site ${site.nom}) : ${p.raisonSociale || `${p.repPrenom} ${p.repNom}`}`,
          description: [`E-mail : ${email}`, `Téléphone : ${tel}`, p.activite && `Activité : ${p.activite}`, besoins.length ? `Besoins : ${besoins.join(', ')}` : '', '', p.callNotes].filter(Boolean).join('\n'),
          assigneA: expert.profileId,
          dossierId: id,
        });
      } catch (e) {
        console.warn('[sites] ticket non créé', e);
      }
    }
    done(200, 'Merci, votre demande a bien été envoyée. Nous vous recontactons rapidement.');
  });
  return r;
}

/** Paramètres › Sites internet (administrateurs). */
export function sitesAdminRouter(): Router {
  const r = express.Router();
  r.use((req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Réservé aux administrateurs.' })));
  r.get('/', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(store.read());
  });
  r.post('/', (req, res) => {
    const nom = clean(req.body?.nom, 80);
    const url = clean(req.body?.url, 200);
    if (!nom || !/^https:\/\/[^\s/]+/i.test(url)) return res.status(400).json({ error: 'Nom et adresse https:// du site obligatoires.' });
    const s: Site = { id: crypto.randomBytes(5).toString('hex'), nom, url, cle: crypto.randomBytes(18).toString('base64url'), actif: true, creeLe: new Date().toISOString(), structure: req.body?.structure === 'social' ? 'social' : 'compta' };
    store.write([...store.read(), s]);
    audit({ login: req.user!.login, action: 'parametres.sites', detail: `ajout ${nom}` });
    res.json(s);
  });
  r.patch('/:id', (req, res) => {
    const list = store.read();
    const i = list.findIndex((s) => s.id === req.params.id);
    if (i < 0) return res.status(404).json({ error: 'Site inconnu.' });
    const s = { ...list[i] };
    if (typeof req.body?.actif === 'boolean') s.actif = req.body.actif;
    if (req.body?.nouvelleCle) s.cle = crypto.randomBytes(18).toString('base64url');
    list[i] = s;
    store.write([...list]);
    audit({ login: req.user!.login, action: 'parametres.sites', detail: `${s.nom} ${req.body?.nouvelleCle ? 'nouvelle clé' : s.actif ? 'activé' : 'désactivé'}` });
    res.json(s);
  });
  r.delete('/:id', (req, res) => {
    store.write(store.read().filter((s) => s.id !== req.params.id));
    audit({ login: req.user!.login, action: 'parametres.sites', detail: `suppression ${req.params.id}` });
    res.json({ ok: true });
  });
  return r;
}
