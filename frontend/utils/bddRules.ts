import { structuresOf } from './lmValues';
import type { ProspectClient } from '../types';

/** Informations obligatoires avant l'entrée en base (mêmes règles côté serveur). */
export function missingForBdd(p: ProspectClient): string[] {
  const missing: string[] = [];
  if (!String(p.raisonSociale || '').trim()) missing.push(p.isSocieteACreer ? 'Nom du projet / raison sociale envisagée' : 'Raison sociale');
  if (!p.isSocieteACreer && !/^\d{9}$/.test(String(p.siren || '').replace(/\s/g, ''))) missing.push('SIREN (9 chiffres)');
  if (!String(p.forme || '').trim()) missing.push('Forme juridique');
  if (!String(p.repNom || '').trim()) missing.push('Nom du dirigeant');
  if (!String(p.repMail || '').trim() && !String(p.repTel || '').trim()) missing.push('E-mail ou téléphone du dirigeant');
  const st = structuresOf(p);
  if (!st.compta && !st.social) missing.push('Structure (comptabilité et/ou paie)');
  return missing;
}
