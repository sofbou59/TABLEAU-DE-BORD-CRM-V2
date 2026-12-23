import type { ProspectClient } from '../types';

/** Résultat de l'analyse BODACC calculée par le serveur (reprise de la requête « CA BODACC 2 » du cabinet). */
export interface DepotsComptes {
  siren: string;
  situation: string;
  lignes: { exercice: string; statut: string; dateDepot?: string }[];
  annees: { annee: number; cellule: string }[];
  nbManquants: number;
  controle: string;
  clotureActuelle: string;
  diagnostic: string;
  verifieLe: string;
}

export async function fetchDepots(clientId: number, refresh = false): Promise<DepotsComptes> {
  const r = await fetch(`/api/clients/${clientId}/depots-comptes${refresh ? '?refresh=1' : ''}`, { credentials: 'same-origin' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
  return d;
}

export async function fetchAllCachedDepots(): Promise<Record<string, DepotsComptes | null>> {
  const r = await fetch('/api/clients/depots-comptes', { credentials: 'same-origin' });
  return r.ok ? r.json() : {};
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const frDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR') : '');

/** Dernier exercice clos d'après la date de clôture du dossier (« 31/12 ») : AAAA-MM-JJ, ou null. */
export function dernierExerciceClos(p: ProspectClient, today = new Date()): string | null {
  const m = String(p.exercice || '').match(/^\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return null;
  const at = (y: number) => new Date(y, month, Math.min(day, new Date(y, month + 1, 0).getDate()));
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let d = at(t.getFullYear());
  if (d >= t) d = at(t.getFullYear() - 1);
  return isoDate(d);
}

/** AGO d'approbation : à tenir dans les 6 mois suivant la clôture. */
export function agoEtat(p: ProspectClient, exercice: string | null, today = new Date()) {
  if (!exercice) return { etat: 'inconnu' as const, label: 'Clôture inconnue' };
  const tenue = p.ago?.[exercice];
  if (tenue) return { etat: 'tenue' as const, label: `Tenue${tenue.tenueLe ? ` le ${frDate(tenue.tenueLe)}` : ''}` };
  const limite = new Date(`${exercice}T12:00:00`);
  limite.setMonth(limite.getMonth() + 6);
  return limite < today
    ? { etat: 'retard' as const, label: `Non tenue — date limite dépassée (${limite.toLocaleDateString('fr-FR')})` }
    : { etat: 'a_tenir' as const, label: `À tenir avant le ${limite.toLocaleDateString('fr-FR')}` };
}

export function setAgo(p: ProspectClient, exercice: string, tenue: boolean, par: string, tenueLe?: string): ProspectClient {
  const ago = { ...(p.ago || {}) };
  if (tenue) ago[exercice] = { tenueLe: tenueLe || isoDate(new Date()), par, at: new Date().toISOString() };
  else delete ago[exercice];
  return {
    ...p,
    ago,
    historique: [
      ...(p.historique || []),
      { at: new Date().toLocaleString('fr-FR'), msg: `AGO de l'exercice clos le ${frDate(exercice)} ${tenue ? `marquée tenue${tenueLe ? ` le ${frDate(tenueLe)}` : ''}` : 'marquée non tenue'} par ${par}` },
    ],
  };
}

export const situationCouleur = (s?: string) =>
  s === 'OK' ? 'bg-emerald-100 text-emerald-800' : s === 'Dépôt manquant' ? 'bg-red-100 text-red-800' : s === 'À vérifier' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700';

/** Formes sans dépôt de comptes ni AGO (comme « FormesNonConcernees » du classeur VERIF_COMPTES_ANNUELS) */
export const FORMES_NON_CONCERNEES = ['BNC', 'EI', 'ASSOCIATION', 'MICRO-ENTREPRISE', 'EIRL'];
export const formeNonConcernee = (forme?: string) => FORMES_NON_CONCERNEES.includes(String(forme || '').trim().toUpperCase());
