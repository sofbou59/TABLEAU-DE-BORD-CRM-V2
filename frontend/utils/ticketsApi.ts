import { useEffect, useState } from 'react';
import { api } from '../serverSync';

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
  tempsIds?: string[];
  faitLe?: string;
}
export interface Personne {
  profileId: string;
  poste: 'expert' | 'chef_mission' | 'collaborateur';
  admin: boolean;
  /** Possède un compte de connexion (sinon : collaborateur de l'équipe sans compte) */
  compte?: boolean;
}

export const TICKET_COLONNES: { id: TicketStatut; label: string }[] = [
  { id: 'a_faire', label: 'En attente' },
  { id: 'en_cours', label: 'En cours' },
  { id: 'fait', label: 'Fait' },
  { id: 'archive', label: 'Archivé' },
];
export const TICKET_TYPES: Record<TicketType, string> = {
  prospect: 'Prospect',
  relance_client: 'Relance client',
  validation_temps: 'Temps à valider',
  demande: 'Demande',
};

export const TICKETS_EVENT = 'q3:tickets';
const json = async (r: Response) => {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
  return d;
};
const changed = <T,>(d: T) => {
  window.dispatchEvent(new CustomEvent(TICKETS_EVENT));
  return d;
};

export const fetchTickets = async (poll = false): Promise<Ticket[]> => json(await api('/api/tickets', poll ? { headers: { 'X-Q3-Poll': '1' } } : {}));
export const fetchPersonnes = async (): Promise<Personne[]> => json(await api('/api/tickets/personnes'));
export const createTicket = async (t: Partial<Ticket>): Promise<Ticket> => changed(await json(await api('/api/tickets', { method: 'POST', body: JSON.stringify(t) })));
export const patchTicket = async (id: string, patch: Partial<Ticket>): Promise<Ticket> =>
  changed(await json(await api(`/api/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })));
export const deleteTicket = async (id: string): Promise<unknown> => changed(await json(await api(`/api/tickets/${id}`, { method: 'DELETE' })));
export const commentTicket = async (id: string, texte: string): Promise<Ticket> =>
  changed(await json(await api(`/api/tickets/${id}/commentaires`, { method: 'POST', body: JSON.stringify({ texte }) })));
export const relanceTicket = async (id: string, note: string, urgent: boolean): Promise<Ticket> =>
  changed(await json(await api(`/api/tickets/${id}/relance`, { method: 'POST', body: JSON.stringify({ note, urgent }) })));

/** Expert-comptable destinataire par défaut des prospects et des temps à valider. */
export const expertParDefaut = (personnes: Personne[]) => personnes.find((p) => p.poste === 'expert' && p.compte !== false)?.profileId || personnes.find((p) => p.admin)?.profileId || personnes.find((p) => p.poste === 'expert')?.profileId || '';

/** Tickets visibles, relus toutes les 20 s (sans prolonger la session) et après chaque modification. */
export function useTickets(): { tickets: Ticket[]; reload: () => void; error: string | null } {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = (poll = false) =>
    fetchTickets(poll)
      .then((t) => {
        setTickets(t);
        setError(null);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(() => load(true), 20_000);
    const on = () => load();
    window.addEventListener(TICKETS_EVENT, on);
    return () => {
      clearInterval(t);
      window.removeEventListener(TICKETS_EVENT, on);
    };
  }, []);
  return { tickets, reload: () => load(), error };
}
