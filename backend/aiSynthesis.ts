import Anthropic from '@anthropic-ai/sdk';
import express, { Router } from 'express';

import { audit } from './audit';
import { requireDossierAccess } from './dossiers';
import { decrypt, encrypt } from './crypto';
import { AiPromptId, AiProvider, getServerSettings, saveServerSettings } from './serverSettings';

/**
 * Rédaction assistée par IA (synthèse d'appel, compte rendu de RDV, proposition d'honoraires, reformulation de mails).
 * Fournisseur au choix dans Paramètres : Claude (Anthropic) ou ChatGPT (OpenAI). La clé est stockée chiffrée sur le
 * serveur et n'est jamais renvoyée au navigateur. Données envoyées : le strict nécessaire, jamais de RIB ni d'identifiants.
 */

const DEFAULT_MODELS: Record<AiProvider, string> = { anthropic: 'claude-opus-5-5', openai: 'gpt-4o', compatible: '' };
export const AI_TASKS = ['synthese_appel', 'compte_rendu_rdv', 'proposition_honoraires', 'reformulation_mail', 'synthese_echange', 'synthese_dossier', 'lecture_pieces'] as const;

const SYSTEM_PROMPT = `Tu es l'assistant d'un cabinet d'expertise comptable français (SAS Q3 EXPERTISE, Hem).
Un collaborateur vient d'avoir un prospect au téléphone. À partir de ses notes (questions/réponses, dictée vocale brute, souvent sans ponctuation) et de la fiche, rédige le mail qu'il envoie à l'expert-comptable pour que celui-ci rappelle le prospect.

Règles :
- Commence par « Bonjour {prénom de l'expert}, » puis une phrase d'introduction qui dit qui a appelé et pourquoi (ex. « Prospect à rappeler concernant un projet de création d'entreprise : » ou « Me. X nous a contactés pour une mission comptable pour 2 sociétés. »).
- Puis des puces courtes commençant par « * » au format « Thème : information » (Activité, Localisation, Forme juridique, Date de création, Diplôme, Expérience, Projet, Situation actuelle, Cabinet actuel, Clôture, Situation sociale, Honoraires actuels, Besoins, Commercial, Développement…). Ne garde que les thèmes réellement évoqués.
- Si plusieurs sociétés sont concernées, numérote-les (« 1 – SASU NOM », « 2 – SAS NOM ») avec leurs puces respectives.
- Ajoute un court paragraphe en prose pour le contexte important (difficultés, insatisfaction vis-à-vis du cabinet actuel, urgence) quand il y en a.
- Termine par les coordonnées et disponibilités (« Disponibilités : » ou « Tel : … / mail : … ») puis « Cordialement » et le prénom du collaborateur, sur deux lignes.
- N'invente rien : uniquement ce qui figure dans les notes et la fiche. Corrige l'orthographe et la ponctuation de la dictée, reformule de façon professionnelle et concise.
- Texte brut uniquement, pas de Markdown (pas de **, pas de #), pas d'objet de mail.

Exemple de style attendu :
Bonjour Farid,
Prospect à rappeler concernant un projet de création d'entreprise :

* Activité : électricité, principalement en sous-traitance.
* Localisation : Douai.
* Diplôme : CAP électricien obtenu en 2022.
* Expérience : 1 an en apprentissage.
* Projet : création d'une SASU au plus vite.
* Commercial : dispose déjà de contacts susceptibles de lui confier des chantiers.
* Développement : objectif d'embaucher 2 à 3 salariés à terme.

Disponibilités :

* Téléphone : à partir de 13h l'après-midi.
* Sinon, disponible par mail - adresse@exemple.fr

Cordialement
Sofiane`;

const RDV_PROMPT = `Tu es l'assistant d'un cabinet d'expertise comptable français (SAS Q3 EXPERTISE).
L'expert-comptable vient de tenir un rendez-vous de découverte avec un prospect. À partir de ses notes (saisies ou dictées, souvent sans ponctuation) et de la fiche, rédige le compte rendu structuré du rendez-vous, destiné au dossier.

Structure, uniquement avec les rubriques réellement abordées, chaque rubrique en majuscules suivie de puces « * » :
CONTEXTE ET PROJET
SITUATION ACTUELLE (structure, activité, chiffres, cabinet actuel)
BESOINS EXPRIMÉS
MISSIONS ENVISAGÉES ET HONORAIRES (seulement ce qui a été dit)
POINTS D'ATTENTION / RISQUES
PROCHAINES ÉTAPES (pièces à demander, décisions, échéances)

Règles : n'invente rien, corrige l'orthographe et la ponctuation, sois concis et professionnel, texte brut sans Markdown (pas de **, pas de #), pas de formule de politesse.`;

const HONORAIRES_PROMPT = `Tu es l'assistant d'un cabinet d'expertise comptable français (SAS Q3 EXPERTISE).
À partir de la fiche du prospect, des notes de rendez-vous et des éléments de chiffrage fournis (missions, volumes, honoraires calculés par le cabinet), rédige le texte de la proposition d'honoraires adressée au dirigeant.

Structure : rappel du contexte et des besoins ; missions proposées (une puce « * » par mission, avec ce qu'elle comprend) ; honoraires (reprends exactement les montants fournis, n'en invente aucun ; si un montant manque, écris « [à compléter] ») ; modalités (périodicité de facturation, prélèvement) ; prochaine étape (signature de la lettre de mission).
Règles : n'invente rien, ton professionnel et chaleureux, vouvoiement, texte brut sans Markdown, pas de signature (elle est ajoutée automatiquement).`;

const REFORMULATION_PROMPT = `Tu es l'assistant d'un cabinet d'expertise comptable français.
Reformule le brouillon d'e-mail fourni : orthographe, ponctuation, ton professionnel et courtois, phrases claires et concises, vouvoiement.
Règles : garde exactement le sens, les dates, montants, noms et les variables entre accolades (ex. {RAISON_SOCIALE}) ; n'ajoute aucune information ; ne mets pas de signature (ajoutée automatiquement) ; texte brut sans Markdown ; réponds uniquement avec le texte reformulé.`;

const ECHANGE_PROMPT = `Tu es l'assistant d'un cabinet d'expertise comptable français.
À partir des notes (souvent dictées, sans ponctuation) d'un échange avec un client (appel, rendez-vous, e-mail), rédige la synthèse à classer dans le registre du dossier.
Structure : une phrase d'objet, puis puces « * » : demande ou problématique du client ; réponses / conseils donnés ; décisions ; actions à faire (qui, quoi, quand).
Règles : n'invente rien, concis, professionnel, texte brut sans Markdown (pas de **, pas de #), aucune formule de politesse.`;

const DOSSIER_PROMPT = `Tu es l'assistant de l'expert-comptable d'un cabinet français. On te donne le registre daté des échanges avec un client (synthèses d'appels, rendez-vous, e-mails), séparé en pôle comptable / fiscal / juridique et pôle social (paie).
Rédige trois parties, chacune introduite par sa ligne de titre exacte :
SYNTHÈSE COMPTABLE
SYNTHÈSE SOCIALE
SYNTHÈSE GLOBALE
Pour chaque partie : faits marquants dans l'ordre chronologique, points en suspens, risques et points de vigilance, ce qu'il faut savoir pour le bilan ; puces « * ». Si un pôle n'a aucun échange, écris « Aucun échange enregistré. ».
Règles : n'invente rien, cite les dates (JJ/MM/AAAA), texte brut sans Markdown.`;

export const DEFAULT_PROMPTS: Record<AiPromptId, string> = {
  synthese_echange: ECHANGE_PROMPT,
  synthese_dossier: DOSSIER_PROMPT,
  synthese_appel: SYSTEM_PROMPT,
  compte_rendu_rdv: RDV_PROMPT,
  proposition_honoraires: HONORAIRES_PROMPT,
  reformulation_mail: REFORMULATION_PROMPT,
};
const PROMPT_IDS = Object.keys(DEFAULT_PROMPTS) as AiPromptId[];
const promptFor = (id: AiPromptId) => getServerSettings().ai.prompts[id]?.trim() || DEFAULT_PROMPTS[id];

/** Clé effective : celle des Paramètres (chiffrée), sinon la variable d'environnement du serveur. */
function resolveKey(): { key: string; source: 'parametres' | 'env' } | null {
  const ai = getServerSettings().ai;
  if (ai.apiKeyEnc) {
    const key = decrypt(ai.apiKeyEnc);
    if (key) return { key, source: 'parametres' };
  }
  const env = ai.provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY;
  return env ? { key: env, source: 'env' } : null;
}

export const isAiConfigured = () => Boolean(resolveKey());

type Profil = { nom: string; provider: AiProvider; model: string; key: string; baseUrl?: string };
/** IA à utiliser : celle choisie pour la tâche (Paramètres › IA), sinon l'IA principale. */
function resolveProfil(task?: string, profilId?: string): Profil | null {
  const ai = getServerSettings().ai;
  const id = profilId || (task ? ai.usage?.[task] : undefined);
  const p = id && id !== 'principal' ? (ai.profils || []).find((x) => x.id === id) : undefined;
  if (p) {
    const key = p.apiKeyEnc ? decrypt(p.apiKeyEnc) : '';
    if (!key) throw new AiError(503, `Clé API absente pour l’IA « ${p.nom} » (Paramètres › Intelligence artificielle).`);
    return { nom: p.nom, provider: p.provider, model: p.model || DEFAULT_MODELS[p.provider], key, baseUrl: p.baseUrl };
  }
  const k = resolveKey();
  return k ? { nom: 'IA principale', provider: ai.provider, model: currentModel(), key: k.key } : null;
}
const currentModel = () => getServerSettings().ai.model.trim() || DEFAULT_MODELS[getServerSettings().ai.provider];

const clip = (v: unknown, max: number) => String(v ?? '').slice(0, max);

/** Champs jamais transmis au fournisseur IA (RIB, identifiants, mots de passe). */
const FORBIDDEN = /iban|bic|rib|sepa|mot ?de ?passe|password|identifiant|login|token|cl[ée] ?api/i;
function ficheText(raw: unknown): string {
  return Object.entries((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>)
    .filter(([k, v]) => !FORBIDDEN.test(k) && v !== '' && v !== null && v !== undefined && v !== 0)
    .map(([k, v]) => `- ${clip(k, 40)} : ${clip(v, 3000)}`)
    .join('\n');
}
/** Masque dans un texte libre tout ce qui ressemble à un IBAN. */
const scrub = (t: string) => t.replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g, '[IBAN retiré]');

class AiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Attachment = { mime: string; base64: string };

async function generate(system: string, user: string, maxTokens = 4000, attachment?: Attachment, task?: string, profilId?: string): Promise<string> {
  const prof = resolveProfil(task, profilId);
  if (!prof) throw new AiError(503, 'Rédaction IA non configurée : renseignez la clé dans Paramètres › Intelligence artificielle.');
  const { provider, model } = prof;
  if (!model) throw new AiError(400, `Modèle non renseigné pour l’IA « ${prof.nom} ».`);
  const k = { key: prof.key };
  const content = scrub(user);

  if (provider === 'openai' || provider === 'compatible') {
    if (attachment && attachment.mime === 'application/pdf') throw new AiError(400, 'Avec cette IA, déposez une photo (JPG ou PNG) de la pièce plutôt qu’un PDF.');
    const url = provider === 'compatible' ? `${String(prof.baseUrl || '').replace(/\/+$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions';
    if (!/^https:\/\//.test(url)) throw new AiError(400, `Adresse de l’API invalide pour l’IA « ${prof.nom} » (https:// obligatoire).`);
    let r: Response;
    try {
      r = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${k.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: system },
            {
              role: 'user',
              content: attachment ? [{ type: 'text', text: content }, { type: 'image_url', image_url: { url: `data:${attachment.mime};base64,${attachment.base64}` } }] : content,
            },
          ],
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new AiError(502, `Service IA (${prof.nom}) injoignable.`);
    }
    const data: any = await r.json().catch(() => ({}));
    if (r.status === 401) throw new AiError(503, `Clé API refusée (${prof.nom}).`);
    if (r.status === 429) throw new AiError(429, 'Service IA momentanément saturé ou quota épuisé, réessayez.');
    if (!r.ok) throw new AiError(502, `${prof.nom} a refusé la demande : ${clip(data?.error?.message || r.status, 200)}`);
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!text) throw new AiError(502, 'Réponse vide.');
    return text;
  }

  try {
    const client = new Anthropic({ apiKey: k.key });
    const response = await client.beta.messages.create({
      model,
      max_tokens: maxTokens,
      // Si le modèle principal refuse une demande, l'API bascule automatiquement sur un modèle de repli
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system,
      messages: [
        {
          role: 'user',
          content: attachment
            ? [
                attachment.mime === 'application/pdf'
                  ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: attachment.base64 } }
                  : { type: 'image' as const, source: { type: 'base64' as const, media_type: attachment.mime as 'image/jpeg' | 'image/png' | 'image/webp', data: attachment.base64 } },
                { type: 'text' as const, text: content },
              ]
            : content,
        },
      ],
    });
    if (response.stop_reason === 'refusal') throw new AiError(422, 'La rédaction automatique a été refusée pour ce contenu.');
    const text = response.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim();
    if (!text) throw new AiError(502, 'Réponse vide.');
    return text;
  } catch (err) {
    if (err instanceof AiError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new AiError(503, 'Clé API Anthropic invalide.');
    if (err instanceof Anthropic.RateLimitError) throw new AiError(429, 'Service IA momentanément saturé, réessayez.');
    if (err instanceof Anthropic.NotFoundError) throw new AiError(400, `Modèle « ${model} » inconnu chez Anthropic.`);
    if (err instanceof Anthropic.APIError) {
      console.error(`[ia] erreur API ${err.status}`, err.message);
      throw new AiError(502, 'Service IA indisponible.');
    }
    console.error('[ia] erreur', err);
    throw new AiError(502, 'Service IA injoignable.');
  }
}

const sendError = (res: express.Response, err: unknown) => {
  if (err instanceof AiError) return res.status(err.status).json({ error: err.message });
  console.error('[ia] erreur', err);
  res.status(502).json({ error: 'Service IA indisponible.' });
};

const settingsView = () => {
  const ai = getServerSettings().ai;
  const k = resolveKey();
  return {
    provider: ai.provider,
    model: ai.model,
    defaultModels: DEFAULT_MODELS,
    keyLast4: ai.apiKeyEnc ? ai.apiKeyLast4 || '' : k?.source === 'env' ? k.key.slice(-4) : '',
    keySource: k?.source || null,
    lecturePieces: Boolean(ai.lecturePieces),
    prompts: Object.fromEntries(PROMPT_IDS.map((id) => [id, promptFor(id)])),
    defaultPrompts: DEFAULT_PROMPTS,
    profils: (ai.profils || []).map(({ apiKeyEnc, ...p }) => ({ ...p, apiKeyLast4: apiKeyEnc ? p.apiKeyLast4 || '' : '' })),
    usage: ai.usage || {},
    tasks: AI_TASKS,
  };
};

export function aiRouter(): Router {
  const r = express.Router();
  const adminOnly = (req: express.Request, res: express.Response) => {
    if (req.user?.role === 'admin') return true;
    res.status(403).json({ error: 'Réservé aux administrateurs.' });
    return false;
  };

  r.get('/status', (_req, res) =>
    res.json({ enabled: isAiConfigured(), provider: getServerSettings().ai.provider, lecturePieces: isAiConfigured() && Boolean(getServerSettings().ai.lecturePieces) }),
  );

  /**
   * Lecture d'une pièce d'identité : seuls le type de pièce, son format et la date d'expiration sont demandés à l'IA
   * (ni nom, ni numéro, ni date de naissance ne sont extraits). Le fichier n'est pas conservé par le serveur.
   */
  r.post('/lire-piece', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], limit: 8 * 1024 * 1024 }), async (req, res) => {
    if (!getServerSettings().ai.lecturePieces) {
      return res.status(403).json({ error: 'Lecture automatique désactivée : l’administrateur l’active dans Paramètres › 14. Intelligence artificielle.' });
    }
    const clientId = String(req.query.clientId || '');
    if (!/^\d{1,15}$/.test(clientId)) return res.status(400).json({ error: 'Dossier invalide' });
    if (!requireDossierAccess(req, res, clientId)) return;
    const mime = String(req.headers['content-type'] || '').split(';')[0];
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'Fichier manquant ou format non pris en charge (JPG, PNG, WEBP ou PDF).' });
    const magic: Record<string, (b: Buffer) => boolean> = {
      'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
      'image/png': (b) => b.subarray(0, 4).toString('latin1') === '\x89PNG',
      'image/webp': (b) => b.subarray(8, 12).toString('latin1') === 'WEBP',
      'application/pdf': (b) => b.subarray(0, 4).toString('latin1') === '%PDF',
    };
    if (!magic[mime]?.(buf)) return res.status(400).json({ error: 'Le contenu du fichier ne correspond pas à son type.' });
    const system = `Tu lis une pièce d'identité (carte nationale d'identité française, passeport ou titre de séjour) pour un cabinet comptable qui doit suivre sa date de validité.
Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"type":"cni"|"passeport"|"titre_sejour"|"autre","format_cni":"ancienne"|"nouvelle"|null,"date_expiration":"JJ/MM/AAAA"|null,"lisible":true|false}
- "format_cni" : "ancienne" pour l'ancienne carte cartonnée plastifiée, "nouvelle" pour la carte au format carte bancaire (depuis 2021), null si ce n'est pas une CNI.
- "date_expiration" : la date de fin de validité imprimée (« Valable jusqu'au », « Date d'expiration », ou la zone de lecture automatique). null si elle n'est pas lisible.
- Ne recopie aucune autre information (ni nom, ni numéro, ni date de naissance).`;
    try {
      const text = await generate(system, 'Pièce jointe : document à lire.', 300, { mime, base64: buf.toString('base64') }, 'lecture_pieces');
      const m = text.match(/\{[\s\S]*\}/);
      const j = m ? JSON.parse(m[0]) : null;
      const date = typeof j?.date_expiration === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(j.date_expiration) ? j.date_expiration : null;
      const type = ['cni', 'passeport', 'titre_sejour'].includes(j?.type) ? j.type : null;
      audit({ login: req.user!.login, action: 'ia.lecture_piece', dossier: clientId, detail: `${type || 'type inconnu'} — ${date ? 'date lue' : 'date non lue'}` });
      res.json({ type, formatCni: j?.format_cni === 'ancienne' || j?.format_cni === 'nouvelle' ? j.format_cni : null, dateExpiration: date, lisible: Boolean(j?.lisible && date) });
    } catch (err) {
      if (err instanceof SyntaxError) return res.status(502).json({ error: 'Réponse de l’IA illisible : saisissez la date à la main.' });
      sendError(res, err);
    }
  });

  r.get('/settings', (req, res) => {
    if (!adminOnly(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(settingsView());
  });

  r.put('/settings', (req, res) => {
    if (!adminOnly(req, res)) return;
    const b = req.body || {};
    const cur = getServerSettings();
    const ai = { ...cur.ai, prompts: { ...cur.ai.prompts } };
    const changes: string[] = [];
    if (b.provider === 'anthropic' || b.provider === 'openai') {
      if (b.provider !== ai.provider) changes.push(`fournisseur ${b.provider}`);
      ai.provider = b.provider;
    }
    if (typeof b.model === 'string') ai.model = b.model.trim().slice(0, 100);
    if (typeof b.apiKey === 'string') {
      const key = b.apiKey.trim();
      if (key && (key.length < 20 || key.length > 300 || /\s/.test(key))) return res.status(400).json({ error: 'Clé API invalide.' });
      if (key) {
        ai.apiKeyEnc = encrypt(key);
        ai.apiKeyLast4 = key.slice(-4);
        changes.push('clé API remplacée');
      } else {
        delete ai.apiKeyEnc;
        delete ai.apiKeyLast4;
        changes.push('clé API supprimée');
      }
    }
    if (b.usage && typeof b.usage === 'object') {
      const ids = new Set((ai.profils || []).map((p) => p.id));
      ai.usage = Object.fromEntries(AI_TASKS.filter((t) => ids.has(b.usage[t])).map((t) => [t, b.usage[t]]));
      changes.push('IA par tâche');
    }
    if (typeof b.lecturePieces === 'boolean') {
      ai.lecturePieces = b.lecturePieces;
      changes.push(`lecture des pièces d'identité ${b.lecturePieces ? 'activée' : 'désactivée'}`);
    }
    if (b.prompts && typeof b.prompts === 'object') {
      for (const id of PROMPT_IDS) {
        if (typeof b.prompts[id] !== 'string') continue;
        const v = b.prompts[id].slice(0, 20_000);
        if (v.trim() && v.trim() !== DEFAULT_PROMPTS[id]) ai.prompts[id] = v;
        else delete ai.prompts[id];
      }
      changes.push('consignes');
    }
    saveServerSettings({ ...cur, ai });
    audit({ login: req.user!.login, action: 'parametres.ia', detail: changes.join(', ') || 'modèle' });
    res.json(settingsView());
  });

  /** IA supplémentaires : ajout / modification (clé chiffrée, jamais renvoyée). */
  r.put('/profils', (req, res) => {
    if (!adminOnly(req, res)) return;
    const b = req.body || {};
    const cur = getServerSettings();
    const profils = [...(cur.ai.profils || [])];
    const provider: AiProvider = b.provider === 'openai' || b.provider === 'compatible' ? b.provider : 'anthropic';
    const nom = String(b.nom || '').trim().slice(0, 60);
    if (!nom) return res.status(400).json({ error: 'Nom de l’IA obligatoire.' });
    const baseUrl = String(b.baseUrl || '').trim().slice(0, 200);
    if (provider === 'compatible' && !/^https:\/\/\S+$/.test(baseUrl)) return res.status(400).json({ error: 'Adresse de l’API https:// obligatoire.' });
    const i = profils.findIndex((p) => p.id === b.id);
    const p = { ...(i >= 0 ? profils[i] : { id: `ia_${Date.now().toString(36)}` }), nom, provider, model: String(b.model || '').trim().slice(0, 100), baseUrl: provider === 'compatible' ? baseUrl : undefined } as any;
    const prev = i >= 0 ? profils[i] : undefined;
    if (prev && (prev.provider !== p.provider || (prev.baseUrl || '') !== (p.baseUrl || ''))) {
      delete p.apiKeyEnc; // nouvelle adresse ou fournisseur : clé à ressaisir
      delete p.apiKeyLast4;
    }
    if (typeof b.apiKey === 'string' && b.apiKey.trim()) {
      const key = b.apiKey.trim();
      if (key.length < 10 || key.length > 300 || /\s/.test(key)) return res.status(400).json({ error: 'Clé API invalide.' });
      p.apiKeyEnc = encrypt(key);
      p.apiKeyLast4 = key.slice(-4);
    }
    if (i >= 0) profils[i] = p;
    else profils.push(p);
    saveServerSettings({ ...cur, ai: { ...cur.ai, profils } });
    audit({ login: req.user!.login, action: 'parametres.ia', detail: `IA « ${nom} » ${i >= 0 ? 'modifiée' : 'ajoutée'}${b.apiKey ? ' (clé remplacée)' : ''}` });
    res.json(settingsView());
  });
  r.delete('/profils/:id', (req, res) => {
    if (!adminOnly(req, res)) return;
    const cur = getServerSettings();
    const usage = Object.fromEntries(Object.entries(cur.ai.usage || {}).filter(([, v]) => v !== req.params.id));
    saveServerSettings({ ...cur, ai: { ...cur.ai, profils: (cur.ai.profils || []).filter((p) => p.id !== req.params.id), usage } });
    audit({ login: req.user!.login, action: 'parametres.ia', detail: `IA ${req.params.id} supprimée` });
    res.json(settingsView());
  });

  /** Vrai appel au fournisseur, pour vérifier la clé et le modèle. */
  r.post('/test', async (req, res) => {
    if (!adminOnly(req, res)) return;
    try {
      const profil = typeof req.body?.profil === 'string' ? req.body.profil : undefined;
      const text = await generate('Réponds uniquement par le mot OK.', 'Test de connexion.', 20, undefined, undefined, profil);
      const p = resolveProfil(undefined, profil)!;
      res.json({ ok: true, provider: p.provider, model: p.model, nom: p.nom, reponse: text.slice(0, 40) });
    } catch (err) {
      sendError(res, err);
    }
  });

  r.post('/synthesis', async (req, res) => {
    const b = req.body || {};
    const notes = clip(b.notes, 20_000).trim();
    if (!notes) return res.status(400).json({ error: 'Aucune note à synthétiser.' });
    const fiche = ficheText(b.fiche);
    const rdv = b.kind === 'rdv';
    const userContent = (
      rdv
        ? ['Fiche du prospect :', fiche || '(vide)', '', "Notes de l'expert-comptable pendant le rendez-vous :", notes]
        : [
            `Prénom de l'expert-comptable destinataire : ${clip(b.expertFirstName, 60) || 'Farid'}`,
            `Prénom du collaborateur qui signe : ${clip(b.collaboratorFirstName, 60)}`,
            '',
            'Fiche du prospect :',
            fiche || '(vide)',
            '',
            "Notes de l'appel :",
            notes,
          ]
    ).join('\n');
    try {
      res.json({ text: await generate(promptFor(rdv ? 'compte_rendu_rdv' : 'synthese_appel'), userContent, 4000, undefined, rdv ? 'compte_rendu_rdv' : 'synthese_appel') });
    } catch (err) {
      sendError(res, err);
    }
  });

  /** Synthèse d'un échange client (registre du dossier). */
  r.post('/echange', async (req, res) => {
    // Transcription d'une réunion Teams d'une heure : environ 60 000 caractères
    const notes = clip(req.body?.notes, 150_000).trim();
    if (!notes) return res.status(400).json({ error: 'Aucune note à synthétiser.' });
    const ctx = [`Pôle : ${clip(req.body?.pole, 30)}`, `Thème : ${clip(req.body?.theme, 40)}`, `Canal : ${clip(req.body?.canal, 30)}`].join('\n');
    try {
      res.json({ text: await generate(promptFor('synthese_echange'), `${ctx}\n\nNotes de l'échange :\n${notes}`, 4000, undefined, 'synthese_echange') });
    } catch (err) {
      sendError(res, err);
    }
  });

  /** Synthèse globale du dossier à partir du registre (seulement dates, pôles, thèmes et résumés). */
  r.post('/synthese-dossier', async (req, res) => {
    const list = (Array.isArray(req.body?.echanges) ? req.body.echanges : []).slice(0, 400);
    if (!list.length) return res.status(400).json({ error: 'Aucun échange dans le registre.' });
    const lignes = (pole: string) =>
      list
        .filter((e: any) => (pole === 'social' ? e.pole === 'social' : e.pole !== 'social'))
        .map((e: any) => `- ${clip(e.date, 10)} · ${clip(e.theme, 40)} · ${clip(e.resume, 3000)}`)
        .join('\n') || '(aucun)';
    const user = [`Activité du client : ${clip(req.body?.activite, 200) || 'non précisée'}`, '', 'PÔLE COMPTABLE / FISCAL / JURIDIQUE :', lignes('compta'), '', 'PÔLE SOCIAL :', lignes('social')].join('\n');
    try {
      res.json({ text: await generate(promptFor('synthese_dossier'), user, 6000, undefined, 'synthese_dossier') });
    } catch (err) {
      sendError(res, err);
    }
  });

  /** Reformulation d'un e-mail ou proposition d'honoraires. */
  r.post('/generate', async (req, res) => {
    const b = req.body || {};
    const task: AiPromptId | null = b.task === 'reformulation_mail' || b.task === 'proposition_honoraires' ? b.task : null;
    if (!task) return res.status(400).json({ error: 'Tâche inconnue.' });
    const text = clip(b.text, 20_000).trim();
    const fiche = ficheText(b.fiche);
    if (!text && !fiche) return res.status(400).json({ error: 'Rien à rédiger.' });
    const userContent =
      task === 'reformulation_mail' ? `Brouillon à reformuler :\n${text}` : ['Fiche et chiffrage :', fiche || '(vide)', '', 'Notes :', text || '(aucune)'].join('\n');
    try {
      res.json({ text: await generate(promptFor(task), userContent, 4000, undefined, task) });
    } catch (err) {
      sendError(res, err);
    }
  });

  return r;
}
