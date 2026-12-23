import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { LmTaskOverride, sanitizeOverrides } from './lmTasks';
import { templatePath } from './wordMerge';

/**
 * Types de lettre de mission (ex. « client soumis à la TVA », « client non soumis ») :
 * chaque type a son propre fichier Word, conservé tel quel (publipostage relié à BDD.xlsm),
 * et sa répartition des travaux de base, que l'on adapte ensuite client par client.
 */

export interface LmType {
  id: string;
  nom: string;
  description?: string;
  /** Proposé automatiquement selon le régime de TVA du client */
  critereTva: 'tous' | 'assujetti' | 'non_assujetti';
  /** Répartition de base : écarts par rapport au tableau du fichier Word du type */
  taches: Record<string, LmTaskOverride>;
  /** Type d'origine : son fichier Word est la lettre de mission du cabinet */
  builtin?: boolean;
  createdAt?: string;
}

const dir = () => path.join(config.dataDir, 'templates');
const file = () => path.join(dir(), 'lm-types.json');
export const lmTypeWordPath = (id: string) => (id === 'standard' ? templatePath('lettre-de-mission') : path.join(dir(), `lm-${id}.docx`));

const DEFAULT: LmType[] = [
  {
    id: 'standard',
    nom: 'Lettre de mission du cabinet',
    description: 'Modèle Word du cabinet, relié à BDD.xlsm',
    critereTva: 'tous',
    taches: {},
    builtin: true,
  },
];

export function listLmTypes(): LmType[] {
  try {
    const list: LmType[] = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return list.length ? list : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function save(list: LmType[]) {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(file() + '.tmp', JSON.stringify(list, null, 2), { mode: 0o600 });
  fs.renameSync(file() + '.tmp', file());
}

export const getLmType = (id: string) => listLmTypes().find((t) => t.id === id);

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const critere = (v: unknown): LmType['critereTva'] => (v === 'assujetti' || v === 'non_assujetti' ? v : 'tous');

/** Nouveau type : copie exacte (octet pour octet) du fichier Word et de la répartition du type choisi. */
export function createLmType(input: { nom?: unknown; description?: unknown; critereTva?: unknown; copyFrom?: unknown }): LmType {
  const nom = clean(input.nom, 120);
  if (!nom) throw new Error('Nom du type obligatoire');
  const list = listLmTypes();
  const from = list.find((t) => t.id === input.copyFrom) || list[0];
  const id = crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(dir(), { recursive: true });
  fs.copyFileSync(lmTypeWordPath(from.id), lmTypeWordPath(id));
  const type: LmType = { id, nom, description: clean(input.description, 300), critereTva: critere(input.critereTva), taches: { ...from.taches }, createdAt: new Date().toISOString() };
  save([...list, type]);
  return type;
}

export function updateLmType(id: string, input: { nom?: unknown; description?: unknown; critereTva?: unknown; taches?: unknown }): LmType {
  const list = listLmTypes();
  const i = list.findIndex((t) => t.id === id);
  if (i < 0) throw new Error('Type inconnu');
  const t = { ...list[i] };
  if (input.nom !== undefined) t.nom = clean(input.nom, 120) || t.nom;
  if (input.description !== undefined) t.description = clean(input.description, 300);
  if (input.critereTva !== undefined) t.critereTva = critere(input.critereTva);
  if (input.taches !== undefined) t.taches = sanitizeOverrides(input.taches);
  list[i] = t;
  save(list);
  return t;
}

export function deleteLmType(id: string) {
  const list = listLmTypes();
  const t = list.find((x) => x.id === id);
  if (!t) throw new Error('Type inconnu');
  if (t.builtin) throw new Error('Le type d’origine ne peut pas être supprimé');
  save(list.filter((x) => x.id !== id));
  fs.rmSync(lmTypeWordPath(id), { force: true });
}

/** Remplace le fichier Word d'un type (administrateurs). Le type d'origine passe par « Modèles Word ». */
export function saveLmTypeWord(id: string, data: Buffer) {
  if (!getLmType(id)) throw new Error('Type inconnu');
  if (id === 'standard') {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(path.join(dir(), 'lettre-de-mission.docx'), data, { mode: 0o600 });
    return;
  }
  fs.writeFileSync(lmTypeWordPath(id), data, { mode: 0o600 });
}

/**
 * Fichier Word et répartition à utiliser pour un document : pour la lettre de mission, le fichier du type
 * choisi, et la répartition de base du type complétée des adaptations propres au client.
 */
export function resolveLmDocument(templateId: string, lmTypeId: unknown, clientTaches: unknown): { file?: string; taches: Record<string, LmTaskOverride> } {
  const client = sanitizeOverrides(clientTaches);
  if (templateId !== 'lettre-de-mission') return { taches: {} };
  const type = getLmType(String(lmTypeId || 'standard')) || listLmTypes()[0];
  const taches: Record<string, LmTaskOverride> = { ...type.taches };
  for (const [k, v] of Object.entries(client)) taches[k] = { ...(taches[k] || {}), ...v };
  const file = lmTypeWordPath(type.id);
  return { file: fs.existsSync(file) ? file : undefined, taches };
}
