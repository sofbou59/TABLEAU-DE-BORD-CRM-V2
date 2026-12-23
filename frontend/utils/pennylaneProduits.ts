import { MissionItem, MissionPole } from '../types';

/**
 * Export « Produits » de Pennylane (Identifiant produit, Dénomination du produit, Description, Type d'unité, Prix HT,
 * Référence produit, Code comptable) → prestations de la grille. Le pôle vient de la référence / du code comptable :
 * 7061 comptable, 7062 juridique (et ses débours 4671), 7063 conseil, 7064 social.
 * Partagé par le serveur (grille par défaut) et la grille des prestations (import Excel).
 */
export const estExportPennylane = (row: Record<string, any>) => 'Dénomination du produit' in row;

const texte = (v: unknown) => {
  const t = String(v ?? '').trim();
  try {
    // Description Pennylane au format riche : [{"type":"paragraph","children":[{"text":"…"}]}]
    if (t.startsWith('[')) return JSON.parse(t).flatMap((b: any) => (b.children || []).map((c: any) => c.text || '')).join(' ').trim();
  } catch {
    /* texte simple */
  }
  return t;
};

export function missionsDepuisProduits(rows: Record<string, any>[]): MissionItem[] {
  return rows
    .filter((r) => String(r['Dénomination du produit'] || '').trim())
    .slice(0, 300)
    .map((r, i) => {
      const ref = String(r['Référence produit'] || '').trim();
      const compte = String(r['Code comptable'] || '');
      const pole: MissionPole = ref.startsWith('7064') ? 'social' : ref.startsWith('7062') || compte.startsWith('7062') ? 'juridique' : ref.startsWith('7063') ? 'conseil' : 'presentation_comptes';
      return {
        id: /^[a-z0-9_-]{1,60}$/i.test(ref) ? `pl_${ref}` : `pl_${i}`,
        code: ref,
        label: String(r['Dénomination du produit']).trim().slice(0, 200),
        pole,
        category: pole,
        priceAnnualHT: Math.max(0, Math.round((Number(r['Prix HT']) || 0) * 100) / 100),
        isFavorite: false,
        included: false,
        description: texte(r['Description']).slice(0, 1500),
        unite: /heure/i.test(String(r['Type d’unité'] || r["Type d'unité"] || '')) ? 'heure' : 'acte',
        pennylaneId: String(r['Identifiant produit'] || '').trim().slice(0, 60) || undefined,
      };
    });
}
