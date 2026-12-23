import { MissionPole } from '../types';
import { getStoredAdvancedSettings } from './cabinetSettingsStorage';

/** Noms des pôles métiers, modifiables par l'administrateur (Paramètres › Grille des prestations). */
export const POLE_ORDER: MissionPole[] = ['presentation_comptes', 'social', 'juridique', 'conseil'];
/**
 * Pôles de l'espace (fixés au démarrage, avant le premier affichage) : Q3 Expertise = comptable, juridique, conseil ;
 * Q3 Social = social, juridique ; Consulting = conseil. Grille, pièces et missions ne montrent que ces pôles.
 */
export function fixerPolesEspace(structure: 'compta' | 'social' | 'conseil') {
  const poles: MissionPole[] = structure === 'social' ? ['social', 'juridique'] : structure === 'conseil' ? ['conseil'] : ['presentation_comptes', 'juridique', 'conseil'];
  POLE_ORDER.splice(0, POLE_ORDER.length, ...poles);
}

export const DEFAULT_POLE_LABELS: Record<MissionPole, string> = {
  presentation_comptes: 'Présentation des comptes',
  social: 'Social & RH',
  juridique: 'Juridique',
  conseil: 'Conseil & gestion',
};

const normalize = (pole: string): MissionPole =>
  pole === 'comptable' || pole === 'fiscal' ? 'presentation_comptes' : (pole as MissionPole);

export function getPoleName(pole: string): string {
  const p = normalize(pole);
  const custom = getStoredAdvancedSettings().poleLabels?.[p];
  return (custom && custom.trim()) || DEFAULT_POLE_LABELS[p] || pole;
}

/** Libellé numéroté : « 1. Présentation des comptes ». */
export function getPoleLabel(pole: string): string {
  const p = normalize(pole);
  const i = POLE_ORDER.indexOf(p);
  return i >= 0 ? `${i + 1}. ${getPoleName(p)}` : getPoleName(p);
}

/** Besoins repérés dans un texte (notes d'appel, synthèse) : pôles concernés. */
export function detectBesoins(text: string): MissionPole[] {
  const t = ` ${(text || '').toLowerCase()} `;
  const out: MissionPole[] = [];
  if (/compta|tenue|bilan|liasse|tva|fiscal|déclaration|declaration|comptes annuels|présentation des comptes/.test(t)) out.push('presentation_comptes');
  if (/paie|paye|salari|social|embauche|dsn|bulletin|rh\b/.test(t)) out.push('social');
  if (/juridique|statuts|ag[o ]|assemblée|assemblee|transfert de siège|cession de parts|formalit/.test(t)) out.push('juridique');
  if (/conseil|prévisionnel|previsionnel|business plan|optimis|financement|gestion|tableau de bord/.test(t)) out.push('conseil');
  return out;
}
