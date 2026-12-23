import crypto from 'crypto';
import express, { Router } from 'express';
import { audit } from './audit';
import { decrypt, encrypt } from './crypto';
import { getServerSettings, saveServerSettings } from './serverSettings';
import { Evenement, evenementsEntre, parseIcs } from './ical';

/**
 * Agenda partagé : calendriers Outlook publiés (lien .ics « Publier un calendrier » d'Outlook) de chaque salarié et des
 * ressources (salle de réception…). Liens réglés par un administrateur, chiffrés, jamais renvoyés au navigateur :
 * le serveur lit les calendriers et ne renvoie que les événements. Lecture seule.
 */
interface Calendrier {
  id: string;
  nom: string;
  couleur: string;
  /** Salarié propriétaire (son calendrier est coché par défaut pour lui) ; vide = ressource partagée */
  profileId?: string;
  /** Adresse de la boîte (salarié ou ressource) : ajout / suppression de rendez-vous depuis l'agenda */
  email?: string;
  urlEnc: string;
  urlFin: string;
}
const liste = (): Calendrier[] => ((getServerSettings() as any).agendas as Calendrier[]) || [];
const enregistrer = (l: Calendrier[]) => saveServerSettings({ ...(getServerSettings() as any), agendas: l });
const vue = (c: Calendrier) => ({ id: c.id, nom: c.nom, couleur: c.couleur, profileId: c.profileId || '', email: c.email || '' });

const cache = new Map<string, { at: number; texte: string }>();
async function lireCalendrier(c: Calendrier, frais = false): Promise<string> {
  const hit = cache.get(c.id);
  // « Actualiser » : relecture au plus toutes les 30 s, sinon cache de 5 min
  if (hit && Date.now() - hit.at < (frais ? 30_000 : 5 * 60_000)) return hit.texte;
  const url = new URL(decrypt(c.urlEnc).replace(/^webcal:/i, 'https:'));
  if (url.protocol !== 'https:') throw new Error('Lien https:// attendu');
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'text/calendar' } });
  if (!r.ok) throw new Error(`Outlook a répondu ${r.status}`);
  const texte = await r.text();
  if (texte.length > 8_000_000 || !texte.includes('BEGIN:VCALENDAR')) throw new Error('Ce lien ne renvoie pas un calendrier (.ics)');
  cache.set(c.id, { at: Date.now(), texte });
  return texte;
}

const emailOk = (v: unknown) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v || '').trim()) ? String(v).trim().slice(0, 120) : undefined);
const urlOk = (v: unknown) => /^(https|webcal):\/\/\S+$/i.test(String(v || '').trim());
const jour = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : '');

export function agendaRouter(): Router {
  const r = express.Router();
  const admin = (req: express.Request, res: express.Response) => {
    if (req.user?.role === 'admin') return true;
    res.status(403).json({ error: 'Réservé aux administrateurs.' });
    return false;
  };

  /** Calendriers (noms, couleurs) : pour tous. */
  r.get('/calendriers', (_req, res) => res.json(liste().map(vue)));

  /** Événements de la période, tous calendriers ; un calendrier injoignable est signalé, pas masqué. */
  r.get('/evenements', async (req, res) => {
    const du = jour(req.query.du);
    const au = jour(req.query.au);
    if (!du || !au || au < du || Date.parse(au) - Date.parse(du) > 62 * 86_400_000) return res.status(400).json({ error: 'Période invalide.' });
    res.setHeader('Cache-Control', 'no-store');
    const out: (Evenement & { cal: string })[] = [];
    const erreurs: { cal: string; detail: string }[] = [];
    await Promise.all(
      liste().map(async (c) => {
        try {
          for (const e of evenementsEntre(parseIcs(await lireCalendrier(c, req.query.frais === '1')), du, au)) out.push({ ...e, cal: c.id });
        } catch (e: any) {
          erreurs.push({ cal: c.id, detail: e?.name === 'TimeoutError' ? 'Outlook ne répond pas' : e?.message || 'Lecture impossible' });
        }
      }),
    );
    res.json({ evenements: out.sort((a, b) => a.debut.localeCompare(b.debut)), erreurs });
  });

  /**
   * Mon agenda : chaque salarié relie lui-même le calendrier publié de SA boîte (adresse personnalisée ou commune).
   * Il remplace son calendrier précédent ; il ne peut ni voir ni modifier ceux des autres.
   */
  r.get('/mon-calendrier', (req, res) => {
    const c = liste().find((x) => x.profileId && x.profileId === req.user!.profileId);
    res.json(c ? { ...vue(c), urlFin: c.urlFin } : null);
  });
  r.post('/mon-calendrier', (req, res) => {
    const pid = req.user!.profileId;
    if (!pid) return res.status(400).json({ error: 'Compte non relié à une fiche de l’équipe.' });
    const b = req.body || {};
    const url = String(b.url || '').trim();
    if (!urlOk(url)) return res.status(400).json({ error: 'Lien du calendrier publié (.ics) obligatoire.' });
    // Lien saisi par un non-administrateur : seulement un calendrier publié par Microsoft (le serveur va le lire)
    let hote = '';
    try {
      hote = new URL(url.replace(/^webcal:/i, 'https:')).hostname.toLowerCase();
    } catch {
      /* lien invalide */
    }
    if (!/(^|\.)(outlook\.live\.com|outlook\.office365\.com|outlook\.office\.com|outlook\.com)$/.test(hote)) {
      return res.status(400).json({ error: 'Lien attendu : calendrier publié par Outlook (outlook.live.com ou outlook.office365.com).' });
    }
    const ancien = liste().find((x) => x.profileId === pid);
    const c: Calendrier = {
      id: ancien?.id || crypto.randomBytes(5).toString('hex'),
      nom: String(b.nom || '').trim().slice(0, 60) || ancien?.nom || req.user!.login,
      couleur: /^#[0-9a-f]{6}$/i.test(String(b.couleur)) ? String(b.couleur) : ancien?.couleur || '#2563eb',
      profileId: pid,
      email: emailOk(b.email),
      urlEnc: encrypt(url),
      urlFin: url.slice(-8),
    };
    enregistrer([...liste().filter((x) => x.id !== c.id), c]);
    cache.delete(c.id);
    audit({ login: req.user!.login, action: 'parametres.agenda', detail: 'mon calendrier relié' });
    res.json({ ...vue(c), urlFin: c.urlFin });
  });
  r.delete('/mon-calendrier', (req, res) => {
    const pid = req.user!.profileId;
    enregistrer(liste().filter((x) => !(pid && x.profileId === pid)));
    audit({ login: req.user!.login, action: 'parametres.agenda', detail: 'mon calendrier retiré' });
    res.json({ ok: true });
  });

  /** Réglages (administrateurs) : les liens restent chiffrés, seule leur fin est affichée. */
  r.get('/reglages', (req, res) => {
    if (!admin(req, res)) return;
    res.json(liste().map((c) => ({ ...vue(c), urlFin: c.urlFin })));
  });
  r.post('/reglages', (req, res) => {
    if (!admin(req, res)) return;
    const b = req.body || {};
    const nom = String(b.nom || '').trim().slice(0, 60);
    const url = String(b.url || '').trim();
    if (!nom || !urlOk(url)) return res.status(400).json({ error: 'Nom et lien du calendrier publié (.ics) obligatoires.' });
    const c: Calendrier = {
      id: crypto.randomBytes(5).toString('hex'),
      nom,
      couleur: /^#[0-9a-f]{6}$/i.test(String(b.couleur)) ? String(b.couleur) : '#2563eb',
      profileId: String(b.profileId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || undefined,
      email: emailOk(b.email),
      urlEnc: encrypt(url),
      urlFin: url.slice(-8),
    };
    enregistrer([...liste(), c]);
    audit({ login: req.user!.login, action: 'parametres.agenda', detail: `ajout ${nom}` });
    res.json(vue(c));
  });
  r.delete('/reglages/:id', (req, res) => {
    if (!admin(req, res)) return;
    enregistrer(liste().filter((c) => c.id !== req.params.id));
    cache.delete(req.params.id);
    audit({ login: req.user!.login, action: 'parametres.agenda', detail: `suppression ${req.params.id}` });
    res.json({ ok: true });
  });
  return r;
}
