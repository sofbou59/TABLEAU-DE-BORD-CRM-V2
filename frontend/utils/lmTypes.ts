import type { ProspectClient } from '../types';
import type { LmTaskOverrides } from '../components/LmTasksEditor';

export interface LmTypeInfo {
  id: string;
  nom: string;
  description?: string;
  critereTva: 'tous' | 'assujetti' | 'non_assujetti';
  taches: LmTaskOverrides;
  builtin?: boolean;
}

export async function fetchLmTypes(): Promise<LmTypeInfo[]> {
  const r = await fetch('/api/documents/lm-types', { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`Erreur ${r.status}`);
  return r.json();
}

/** Client non soumis à la TVA : régime « Franchise » (franchise en base). */
export const isNonAssujetti = (p: ProspectClient) => p.tva === 'Franchise';

/** Type choisi pour le client, sinon type proposé selon son régime de TVA, sinon le premier. */
export function lmTypeFor(p: ProspectClient, types: LmTypeInfo[]): LmTypeInfo | undefined {
  const chosen = types.find((t) => t.id === p.lmType);
  if (chosen) return chosen;
  const wanted = isNonAssujetti(p) ? 'non_assujetti' : 'assujetti';
  return types.find((t) => t.critereTva === wanted) || types.find((t) => t.critereTva === 'tous') || types[0];
}
