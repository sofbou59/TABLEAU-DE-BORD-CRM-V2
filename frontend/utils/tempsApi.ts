import { api } from '../serverSync';
import { TICKETS_EVENT } from './ticketsApi';

export interface Prestation {
  id: string;
  libelle: string;
  pole: 'social' | 'presentation_comptes' | 'juridique' | 'conseil';
  unite: 'acte' | 'heure';
  prixHT: number;
  code?: string;
  pennylaneId?: string;
  description?: string;
  actif: boolean;
}
export type TempsStatut = 'saisi' | 'a_valider' | 'valide' | 'refuse' | 'facture';
export interface Temps {
  id: string;
  dossierId: number;
  dossierNom: string;
  profileId: string;
  date: string;
  prestationId: string;
  libelle: string;
  unite: 'acte' | 'heure';
  quantite: number;
  prixHT: number;
  commentaire?: string;
  statut: TempsStatut;
  ticketId?: string;
  motifRefus?: string;
  factureRef?: string;
  factureErreur?: string;
}
export interface ResultatFacture {
  dossier: string;
  ok: boolean;
  detail: string;
}
export const TEMPS_STATUTS: Record<TempsStatut, { label: string; cls: string }> = {
  saisi: { label: 'Saisi', cls: 'bg-slate-100 text-slate-700' },
  a_valider: { label: 'À valider', cls: 'bg-amber-100 text-amber-800' },
  valide: { label: 'Validé (à facturer)', cls: 'bg-blue-100 text-blue-800' },
  refuse: { label: 'Refusé', cls: 'bg-rose-100 text-rose-800' },
  facture: { label: 'Facturé', cls: 'bg-emerald-100 text-emerald-800' },
};

const json = async (r: Response) => {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
  return d;
};
const notify = <T,>(d: T) => {
  window.dispatchEvent(new CustomEvent(TICKETS_EVENT));
  return d;
};
export const fetchPrestations = async (): Promise<Prestation[]> => json(await api('/api/temps/prestations'));
export const fetchTemps = async (dossierId?: number): Promise<Temps[]> => json(await api(`/api/temps${dossierId !== undefined ? `?dossierId=${dossierId}` : ''}`));
export const saisirTemps = async (dossierId: number, date: string, lignes: { prestationId: string; quantite: number; commentaire?: string }[]): Promise<Temps[]> =>
  json(await api('/api/temps', { method: 'POST', body: JSON.stringify({ dossierId, date, lignes }) }));
export const supprimerTemps = async (id: string) => json(await api(`/api/temps/${id}`, { method: 'DELETE' }));
export const soumettreTemps = async (ids: string[], validateur: string) => notify(await json(await api('/api/temps/soumettre', { method: 'POST', body: JSON.stringify({ ids, validateur }) })));
export const deciderTemps = async (ticketId: string, decision: 'valider' | 'refuser', motif?: string): Promise<{ facturation: ResultatFacture[] }> =>
  notify(await json(await api('/api/temps/decision', { method: 'POST', body: JSON.stringify({ ticketId, decision, motif }) })));
export const facturerTemps = async (ids: string[]): Promise<{ facturation: ResultatFacture[] }> => json(await api('/api/temps/facturer', { method: 'POST', body: JSON.stringify({ ids }) }));
