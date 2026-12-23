import { ProspectClient } from '../types';

/**
 * Synthèse d'appel au format « mail à l'expert-comptable ».
 * - Version IA (Claude, côté serveur) : rédaction fluide à partir des notes questions/réponses.
 * - Version locale (sans clé IA ou en cas d'indisponibilité) : même présentation, construite
 *   uniquement à partir des informations saisies (aucun texte inventé).
 */

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Points distincts issus des notes (dictée ou saisie), sans doublons. */
function notePoints(notes: string): string[] {
  const seen = new Set<string>();
  return notes
    .split(/\n+/)
    .map((l) => l.replace(/^[\s•\-–*]+/, '').trim())
    .filter((l) => l.length >= 4)
    .filter((l) => {
      const k = l.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((l) => capitalize(l.replace(/\s+/g, ' ')).replace(/([^.!?])$/, '$1.'));
}

function introduction(p: ProspectClient, text: string): string {
  const who = p.repNom?.trim() ? [p.repCiv, p.repNom.toUpperCase()].filter(Boolean).join(' ') : '';
  if (p.isSocieteACreer || /création|creation|créer|creer|projet/.test(text)) {
    return 'Prospect à rappeler concernant un projet de création d’entreprise :';
  }
  if (/changement|ancien cabinet|actuel cabinet|reprise|quitter/.test(text)) {
    return `${who || 'Un prospect'} nous a contactés pour reprendre la mission comptable de sa société, actuellement suivie par un autre cabinet :`;
  }
  return `${who || 'Un prospect'} nous a contactés pour une mission comptable :`;
}

const firstName = (full?: string) => (full || '').replace(/^[A-Z]\.\s*/i, '').split(/\s+/)[0] || '';

export interface SynthesisContext {
  expertFirstName: string;
  collaboratorFirstName: string;
}

/** Version locale, présentée comme le mail que l'on envoie à l'expert. */
export function buildCallSynthesis(p: ProspectClient, ctx: SynthesisContext): string {
  const notes = (p.callNotes || '').trim();
  const text = ` ${notes.toLowerCase()} `;
  const societe = [p.forme, p.raisonSociale].filter(Boolean).join(' ');

  const facts: string[] = [];
  if (societe) facts.push(`Société : ${societe}${p.siren ? ` (SIREN ${p.siren})` : p.isSocieteACreer ? ' (en création)' : ''}.`);
  if (p.activite || p.codeApe) facts.push(`Activité : ${p.activite || `code APE ${p.codeApe}`}.`);
  if (p.villeSiege) facts.push(`Localisation : ${p.villeSiege}.`);
  if (p.caEstime) facts.push(`Chiffre d’affaires estimé : ${p.caEstime.toLocaleString('fr-FR')} €.`);
  if (p.effectif) facts.push(`Effectif : ${p.effectif} salarié(s).`);
  const points = [...facts, ...notePoints(notes)];

  const contacts: string[] = [];
  if (p.repTel) contacts.push(`Téléphone : ${p.repTel}`);
  if (p.repMail) contacts.push(`Mail : ${p.repMail}`);

  return [
    `Bonjour ${ctx.expertFirstName || 'Farid'},`,
    introduction(p, text),
    '',
    ...(points.length ? points.map((l) => `* ${l}`) : ['* (aucune note prise pendant l’appel)']),
    '',
    ...(contacts.length ? ['Coordonnées :', '', ...contacts.map((c) => `* ${c}`), ''] : []),
    'Cordialement',
    ctx.collaboratorFirstName,
  ]
    .join('\n')
    .trim();
}

/** Prénom de l'expert à partir du libellé de la fiche (« F. Morouche ») et de l'équipe. */
export function expertFirstNameFrom(label: string | undefined, team: { prenom: string; nom: string }[]): string {
  if (!label) return 'Farid';
  const nom = label.replace(/^[A-Z]\.\s*/i, '').trim().toUpperCase();
  const member = team.find((t) => t.nom.toUpperCase() === nom);
  return member?.prenom || firstName(label) || 'Farid';
}

/** Rédaction par l'IA (serveur). Retourne null si l'IA n'est pas configurée ou indisponible. */
export async function generateAiSynthesis(p: ProspectClient, ctx: SynthesisContext): Promise<{ text: string } | { error: string } | null> {
  const fiche = {
    'Forme et raison sociale': [p.forme, p.raisonSociale].filter(Boolean).join(' '),
    'Société en création': p.isSocieteACreer ? 'oui' : '',
    SIREN: p.siren,
    Activité: p.activite,
    'Code APE': p.codeApe,
    Adresse: [p.siegeSociale, p.cpSiege, p.villeSiege].filter(Boolean).join(' '),
    Dirigeant: [p.repCiv, p.repPrenom, p.repNom].filter(Boolean).join(' '),
    Téléphone: p.repTel,
    Mail: p.repMail,
    'CA estimé (€)': p.caEstime,
    Salariés: p.effectif,
  };
  try {
    const res = await fetch('/api/ai/synthesis', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
      body: JSON.stringify({ notes: p.callNotes || '', fiche, ...ctx }),
    });
    if (res.status === 503) return null; // pas de clé IA : version locale
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || `Erreur ${res.status}` };
    return { text: data.text };
  } catch {
    return null;
  }
}

/**
 * Compte rendu structuré du rendez-vous expert, rédigé par l'IA à partir des notes de l'expert.
 * null : IA non configurée (aucune simulation, l'expert rédige lui-même).
 */
export async function generateAiRdvSynthesis(p: ProspectClient): Promise<{ text: string } | { error: string } | null> {
  const fiche = {
    'Forme et raison sociale': [p.forme, p.raisonSociale].filter(Boolean).join(' '),
    'Société en création': p.isSocieteACreer ? 'oui' : '',
    Activité: p.activite,
    Dirigeant: [p.repCiv, p.repPrenom, p.repNom].filter(Boolean).join(' '),
    'CA estimé (€)': p.caEstime,
    Salariés: p.effectif,
    "Synthèse de l'appel initial": (p.callSynthese || '').slice(0, 3000),
  };
  try {
    const res = await fetch('/api/ai/synthesis', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
      body: JSON.stringify({ kind: 'rdv', notes: p.rdvCompteRendu || '', fiche }),
    });
    if (res.status === 503) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || `Erreur ${res.status}` };
    return { text: data.text };
  } catch {
    return { error: 'Serveur injoignable' };
  }
}

/** L'IA de rédaction est-elle configurée sur le serveur ? */
export async function isAiAvailable(): Promise<boolean> {
  try {
    const r = await fetch('/api/ai/status', { credentials: 'same-origin' });
    return Boolean((await r.json()).enabled);
  } catch {
    return false;
  }
}
