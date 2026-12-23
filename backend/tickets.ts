import crypto from 'crypto';
import express, { Router } from 'express';
import type { StoredUser } from './users';
import { loadUsers } from './users';
import { audit } from './audit';
import { canSee, isAdmin, posteOf } from './access';
import { findDossier } from './dossiers';
import { jsonFile } from './jsonFile';
import { getEntryValue } from './store';

/**
 * Tickets internes : les demandes entre collègues (prospect transmis à l'expert, relance d'un client, temps à
 * valider…) passent par une liste de tickets plutôt que par la boîte mail. Chacun voit les tickets qui lui sont
 * attribués et ceux qu'il a créés ; les administrateurs voient tout. Les échanges avec les clients restent par e-mail.
 */
export type TicketStatut = 'a_faire' | 'en_cours' | 'fait' | 'archive' | 'corbeille';
export type TicketType = 'prospect' | 'relance_client' | 'validation_temps' | 'demande';
export interface Ticket {
  id: string;
  numero: number;
  titre: string;
  description: string;
  type: TicketType;
  statut: TicketStatut;
  priorite: 'normale' | 'urgente';
  assigneA: string;
  creePar: string;
  creeLe: string;
  majLe: string;
  echeance?: string;
  dossierId?: number;
  dossierNom?: string;
  relances: { at: string; par: string; note?: string }[];
  commentaires: { at: string; par: string; texte: string }[];
  /** Saisies de temps à valider (ticket « validation_temps ») */
  tempsIds?: string[];
  faitLe?: string;
}

const store = jsonFile<{ seq: number; tickets: Ticket[] }>('tickets.json', () => ({ seq: 0, tickets: [] }));
export const allTickets = () => store.read().tickets;
/** Remise à zéro de la base : plus aucun ticket (la numérotation continue). */
export const viderTickets = () => store.write({ ...store.read(), tickets: [] });
const STATUTS: TicketStatut[] = ['a_faire', 'en_cours', 'fait', 'archive', 'corbeille'];
const TYPES: TicketType[] = ['prospect', 'relance_client', 'validation_temps', 'demande'];
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);

export const activeProfiles = () => loadUsers().filter((u) => !u.disabled);
/** Équipe paramétrée dans l'outil (Paramètres › Équipe), y compris les collaborateurs sans compte de connexion. */
function equipe(): { id: string; poste?: string }[] {
  try {
    const list = JSON.parse(getEntryValue('q3_team_collaborateurs_v1') || '[]');
    return Array.isArray(list) ? list.filter((u: any) => u && typeof u.id === 'string').map((u: any) => ({ id: u.id, poste: u.role })) : [];
  } catch {
    return [];
  }
}
/** Destinataires possibles : comptes actifs + collaborateurs de l'équipe (un ticket reste lisible dès que la personne a son compte). */
export function personnes() {
  const out = activeProfiles().map((u) => ({ profileId: u.profileId, poste: posteOf(u) as string, admin: u.role === 'admin', compte: true }));
  for (const m of equipe()) {
    if (!out.some((p) => p.profileId === m.id)) out.push({ profileId: m.id, poste: /expert/i.test(m.poste || '') ? 'expert' : /chef/i.test(m.poste || '') ? 'chef_mission' : 'collaborateur', admin: false, compte: false });
  }
  return out;
}
const profileExists = (id: string) => personnes().some((p) => p.profileId === id);

export const canSeeTicket = (u: StoredUser, t: Ticket) => isAdmin(u) || t.assigneA === u.profileId || t.creePar === u.profileId;

/** Crée un ticket (aussi utilisé par la validation des temps). */
export function createTicket(by: StoredUser, input: Partial<Ticket>): Ticket {
  const titre = clean(input.titre, 200);
  if (!titre) throw new Error('Titre obligatoire.');
  const assigneA = clean(input.assigneA, 80);
  if (!profileExists(assigneA)) throw new Error('Destinataire inconnu.');
  let dossierNom: string | undefined;
  let dossierId: number | undefined;
  if (input.dossierId !== undefined && input.dossierId !== null && String(input.dossierId) !== '') {
    const p = findDossier(input.dossierId as number);
    if (!p || !canSee(by, p)) throw new Error('Dossier inconnu ou non attribué.');
    dossierId = p.id;
    dossierNom = [p.forme, p.raisonSociale].filter(Boolean).join(' ') || p.repNom || `Dossier ${p.id}`;
  }
  const data = store.read();
  const now = new Date().toISOString();
  const t: Ticket = {
    id: crypto.randomBytes(8).toString('hex'),
    numero: data.seq + 1,
    titre,
    description: clean(input.description, 20_000),
    type: TYPES.includes(input.type as TicketType) ? (input.type as TicketType) : 'demande',
    statut: 'a_faire',
    priorite: input.priorite === 'urgente' ? 'urgente' : 'normale',
    assigneA,
    creePar: by.profileId,
    creeLe: now,
    majLe: now,
    echeance: /^\d{4}-\d{2}-\d{2}$/.test(String(input.echeance || '')) ? String(input.echeance) : undefined,
    dossierId,
    dossierNom,
    relances: [],
    commentaires: [],
    tempsIds: Array.isArray(input.tempsIds) ? input.tempsIds.map(String).slice(0, 500) : undefined,
  };
  store.write({ seq: t.numero, tickets: [...data.tickets, t] });
  audit({ login: by.login, action: 'ticket.creation', dossier: dossierId, detail: `#${t.numero} ${t.type} → ${assigneA} : ${titre}`.slice(0, 300) });
  return t;
}

export function updateTicket(id: string, fn: (t: Ticket) => Ticket): Ticket | undefined {
  const data = store.read();
  const i = data.tickets.findIndex((t) => t.id === id);
  if (i < 0) return undefined;
  const next = { ...fn(data.tickets[i]), majLe: new Date().toISOString() };
  const tickets = [...data.tickets];
  tickets[i] = next;
  store.write({ ...data, tickets });
  return next;
}

/** Ticket ouvert d'un type donné pour un dossier (ex. prospect transmis à l'expert), s'il existe. */
export const openTicketFor = (dossierId: number, type: TicketType) =>
  allTickets().find((t) => t.dossierId === dossierId && t.type === type && (t.statut === 'a_faire' || t.statut === 'en_cours'));

export function ticketsRouter(): Router {
  const r = express.Router();

  /** Personnes à qui attribuer un ticket (comptes actifs). */
  r.get('/personnes', (_req, res) => {
    res.json(personnes());
  });

  r.get('/', (req, res) => {
    const u = req.user!;
    res.setHeader('Cache-Control', 'no-store');
    res.json(allTickets().filter((t) => canSeeTicket(u, t)));
  });

  r.post('/', (req, res) => {
    try {
      res.json(createTicket(req.user!, req.body || {}));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  const editable = (u: StoredUser, t: Ticket) => isAdmin(u) || t.assigneA === u.profileId || t.creePar === u.profileId;

  r.patch('/:id', (req, res) => {
    const u = req.user!;
    const cur = allTickets().find((t) => t.id === req.params.id);
    if (!cur || !canSeeTicket(u, cur)) return res.status(404).json({ error: 'Ticket introuvable.' });
    if (!editable(u, cur)) return res.status(403).json({ error: 'Modification non autorisée.' });
    const b = req.body || {};
    if (b.assigneA !== undefined && !profileExists(String(b.assigneA))) return res.status(400).json({ error: 'Destinataire inconnu.' });
    if (b.statut !== undefined && !STATUTS.includes(b.statut)) return res.status(400).json({ error: 'Statut inconnu.' });
    // Un ticket de validation des temps se clôt par la validation elle-même
    if (cur.type === 'validation_temps' && b.statut === 'corbeille' && cur.statut !== 'fait' && cur.statut !== 'archive') return res.status(400).json({ error: 'Validez ou refusez d’abord les temps de ce ticket.' });
    if (cur.type === 'validation_temps' && b.statut === 'fait') return res.status(400).json({ error: 'Validez ou refusez les temps depuis le ticket.' });
    const t = updateTicket(cur.id, (t) => ({
      ...t,
      ...(b.statut ? { statut: b.statut, faitLe: b.statut === 'fait' ? new Date().toISOString() : t.faitLe } : {}),
      ...(b.priorite === 'urgente' || b.priorite === 'normale' ? { priorite: b.priorite } : {}),
      ...(b.assigneA ? { assigneA: String(b.assigneA) } : {}),
      ...(typeof b.titre === 'string' && clean(b.titre, 200) ? { titre: clean(b.titre, 200) } : {}),
      ...(typeof b.description === 'string' ? { description: clean(b.description, 20_000) } : {}),
      ...(b.echeance !== undefined ? { echeance: /^\d{4}-\d{2}-\d{2}$/.test(String(b.echeance)) ? String(b.echeance) : undefined } : {}),
    }))!;
    audit({ login: u.login, action: 'ticket.modification', dossier: t.dossierId, detail: `#${t.numero} ${JSON.stringify({ statut: b.statut, priorite: b.priorite, assigneA: b.assigneA }).slice(0, 200)}` });
    res.json(t);
  });

  /** Suppression : par son auteur ou un administrateur ; un ticket de validation des temps se clôt en validant ou refusant. */
  r.delete('/:id', (req, res) => {
    const u = req.user!;
    const cur = allTickets().find((t) => t.id === req.params.id);
    if (!cur || !canSeeTicket(u, cur)) return res.status(404).json({ error: 'Ticket introuvable.' });
    if (!isAdmin(u) && cur.creePar !== u.profileId) return res.status(403).json({ error: 'Seul l’auteur du ticket ou un administrateur peut le supprimer.' });
    if (cur.type === 'validation_temps' && cur.statut !== 'fait') return res.status(400).json({ error: 'Validez ou refusez d’abord les temps de ce ticket.' });
    store.write({ ...store.read(), tickets: allTickets().filter((t) => t.id !== cur.id) });
    audit({ login: u.login, action: 'ticket.suppression', dossier: cur.dossierId, detail: `#${cur.numero} ${cur.titre}`.slice(0, 200) });
    res.json({ ok: true });
  });

  r.post('/:id/commentaires', (req, res) => {
    const u = req.user!;
    const cur = allTickets().find((t) => t.id === req.params.id);
    if (!cur || !canSeeTicket(u, cur)) return res.status(404).json({ error: 'Ticket introuvable.' });
    const texte = clean(req.body?.texte, 5000);
    if (!texte) return res.status(400).json({ error: 'Commentaire vide.' });
    res.json(updateTicket(cur.id, (t) => ({ ...t, commentaires: [...t.commentaires, { at: new Date().toISOString(), par: u.profileId, texte }] })));
  });

  /** Relance : le ticket revient « à faire », passe en urgent si demandé, et garde la trace de chaque relance. */
  r.post('/:id/relance', (req, res) => {
    const u = req.user!;
    const cur = allTickets().find((t) => t.id === req.params.id);
    if (!cur || !canSeeTicket(u, cur)) return res.status(404).json({ error: 'Ticket introuvable.' });
    const note = clean(req.body?.note, 2000) || undefined;
    const t = updateTicket(cur.id, (t) => ({
      ...t,
      statut: t.statut === 'en_cours' ? 'en_cours' : 'a_faire',
      priorite: req.body?.urgent ? 'urgente' : t.priorite,
      relances: [...t.relances, { at: new Date().toISOString(), par: u.profileId, note }],
    }))!;
    audit({ login: u.login, action: 'ticket.relance', dossier: t.dossierId, detail: `#${t.numero} relance n°${t.relances.length}` });
    res.json(t);
  });

  return r;
}
