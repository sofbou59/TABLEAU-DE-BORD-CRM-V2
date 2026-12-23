import fs from 'fs';
import path from 'path';
import { config } from './config';

/**
 * Réglages techniques conservés uniquement sur le serveur (jamais dans la base partagée lue par les navigateurs) :
 * durée d'inactivité avant déconnexion, fournisseur IA et sa clé (chiffrée), consignes (prompts) de l'IA.
 */
export type AiProvider = 'anthropic' | 'openai' | 'compatible';
/** IA supplémentaire (autre fournisseur, autre clé), choisie tâche par tâche */
export interface AiProfil {
  id: string;
  nom: string;
  provider: AiProvider;
  model: string;
  /** Fournisseur « compatible OpenAI » (Mistral, Gemini…) : adresse de l'API, ex. https://api.mistral.ai/v1 */
  baseUrl?: string;
  apiKeyEnc?: string;
  apiKeyLast4?: string;
}
export type AiPromptId = 'synthese_appel' | 'compte_rendu_rdv' | 'proposition_honoraires' | 'reformulation_mail' | 'synthese_echange' | 'synthese_dossier';

export interface ServerSettings {
  idleMinutes: number;
  ai: {
    provider: AiProvider;
    model: string;
    /** Clé chiffrée (enc:v1:…) ; jamais renvoyée au navigateur */
    apiKeyEnc?: string;
    apiKeyLast4?: string;
    prompts: Partial<Record<AiPromptId, string>>;
    /** Lecture de la date d'expiration sur les pièces d'identité (image envoyée au fournisseur IA) : activée par l'admin */
    lecturePieces?: boolean;
    /** IA supplémentaires */
    profils?: AiProfil[];
    /** IA utilisée pour chaque tâche (identifiant de profil ; absent = IA principale) */
    usage?: Record<string, string>;
  };
}

const DEFAULTS: ServerSettings = { idleMinutes: 30, ai: { provider: 'anthropic', model: '', prompts: {} } };
const file = () => path.join(config.dataDir, 'server-settings.json');
let cache: ServerSettings | null = null;

export function getServerSettings(): ServerSettings {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    cache = { ...DEFAULTS, ...raw, ai: { ...DEFAULTS.ai, ...(raw.ai || {}), prompts: { ...(raw.ai?.prompts || {}) } } };
  } catch {
    cache = structuredClone(DEFAULTS);
  }
  return cache!;
}

export function saveServerSettings(next: ServerSettings) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file());
  cache = next;
}

export const idleMinutes = () => {
  const n = Number(getServerSettings().idleMinutes);
  return Number.isFinite(n) && n >= 5 && n <= 480 ? n : 30;
};
