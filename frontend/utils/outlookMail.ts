import { logAudit } from '../serverSync';
/**
 * Envoi direct des e-mails par Microsoft 365 / Outlook (API Microsoft Graph).
 *
 * Chaque collaborateur connecte une seule fois son compte Microsoft (fenêtre Microsoft) ;
 * ensuite un clic envoie l'e-mail complet — logo, signature, pièces jointes — depuis SA
 * boîte aux lettres, et le message apparaît dans ses « Éléments envoyés ».
 *
 * Prérequis (une fois, par l'administrateur) : une « inscription d'application » gratuite
 * dans Microsoft Entra (Azure) et son « ID d'application » saisi dans
 * Paramètres › Connexions › Outlook. Voir README.
 */
import { PublicClientApplication, AccountInfo, InteractionRequiredAuthError } from '@azure/msal-browser';
import { getStoredAdvancedSettings } from './cabinetSettingsStorage';
import { generateHtmlWithLogo, generatePlainTextWithLogo, EmailWithLogoParams, logoUrl } from './emailLogoService';

const SCOPES = ['Mail.Send', 'User.Read'];
const LOGO_CID = 'logo-q3';

export interface MailAttachment {
  name: string;
  contentType: string;
  /** Contenu texte (ex : invitation .ics) */
  text?: string;
  /** Contenu binaire encodé en base64 */
  base64?: string;
}

const msals = new Map<string, PublicClientApplication>();

export const isOutlookSendConfigured = () => Boolean(getStoredAdvancedSettings().msGraphClientId?.trim());

/** La boîte de Q3 Social utilise l'application Microsoft de Q3 Social si elle est renseignée. */
const estBoiteSociale = (email?: string) => Boolean(email) && email!.toLowerCase() === (getStoredAdvancedSettings().socialEmail || '').toLowerCase();

async function getMsal(social = false): Promise<PublicClientApplication> {
  const s = getStoredAdvancedSettings();
  const clientId = ((social && s.msGraphClientIdSocial?.trim()) || s.msGraphClientId || '').trim();
  const tenant = ((social && s.msGraphTenantSocial?.trim()) || s.msGraphTenant || 'common').trim() || 'common';
  if (!clientId) throw new Error('Envoi Outlook non configuré (Paramètres › Connexions › Outlook).');
  const cle = `${clientId}|${tenant}`;
  if (msals.has(cle)) return msals.get(cle)!;
  const app = new PublicClientApplication({
    auth: { clientId, authority: `https://login.microsoftonline.com/${tenant}`, redirectUri: `${window.location.origin}/msal-redirect.html` },
    cache: { cacheLocation: 'localStorage' },
  });
  await app.initialize();
  msals.set(cle, app);
  return app;
}

function pickAccount(app: PublicClientApplication, loginHint?: string): AccountInfo | null {
  const accounts = app.getAllAccounts();
  if (!accounts.length) return null;
  const hint = (loginHint || '').toLowerCase();
  return accounts.find((a) => a.username.toLowerCase() === hint) || accounts[0];
}

/** strict : la boîte `loginHint` exactement (ex. Q3 Social), jamais une autre boîte connectée à sa place. */
async function getToken(loginHint?: string, strict = false): Promise<string> {
  const app = await getMsal(estBoiteSociale(loginHint));
  const account = strict
    ? app.getAllAccounts().find((a) => a.username.toLowerCase() === (loginHint || '').toLowerCase()) || null
    : pickAccount(app, loginHint);
  if (account) {
    try {
      const res = await app.acquireTokenSilent({ scopes: SCOPES, account });
      return res.accessToken;
    } catch (e) {
      if (!(e instanceof InteractionRequiredAuthError)) console.warn('[outlook] jeton silencieux impossible', e);
    }
  }
  const res = await app.acquireTokenPopup({ scopes: SCOPES, loginHint, prompt: account ? undefined : 'select_account' });
  if (strict && res.account?.username.toLowerCase() !== (loginHint || '').toLowerCase()) {
    throw new Error(`Connectez-vous avec la boîte ${loginHint} : l'e-mail n'est pas parti depuis une autre boîte.`);
  }
  return res.accessToken;
}

/** Compte Microsoft actuellement connecté (pour affichage), ou null. */
export async function getConnectedOutlookAccount(): Promise<string | null> {
  if (!isOutlookSendConfigured()) return null;
  try {
    return pickAccount(await getMsal())?.username || null;
  } catch {
    return null;
  }
}

/** La boîte `email` est-elle connectée sur ce navigateur ? (sinon renvoie null) */
export async function getOutlookAccountFor(email: string): Promise<string | null> {
  if (!isOutlookSendConfigured() || !email) return null;
  try {
    return (await getMsal(estBoiteSociale(email))).getAllAccounts().find((a) => a.username.toLowerCase() === email.toLowerCase())?.username || null;
  } catch {
    return null;
  }
}

export async function connectOutlookAccount(loginHint?: string): Promise<string> {
  await getToken(loginHint);
  return pickAccount(await getMsal(estBoiteSociale(loginHint)), loginHint)?.username || '';
}

export async function disconnectOutlookAccount() {
  const app = await getMsal();
  const account = pickAccount(app);
  if (account) await app.logoutPopup({ account, mainWindowRedirectUri: window.location.href });
}

const toBase64 = (text: string) => btoa(unescape(encodeURIComponent(text)));

async function fetchLogoBase64(structure: 'compta' | 'social'): Promise<{ base64: string; type: string } | null> {
  try {
    const res = await fetch(structure === 'social' ? '/logo-social.png' : '/logo-q3.png', { cache: 'no-store' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return { base64, type: blob.type || 'image/png' };
  } catch {
    return null;
  }
}

const parseRecipients = (to: string) =>
  to
    .split(/[;,\s]+/)
    .map((a) => a.trim())
    .filter((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
    .map((address) => ({ emailAddress: { address } }));

/**
 * Envoie l'e-mail complet en un clic : corps + signature du collaborateur connecté + logo
 * (intégré au message, donc visible même si le destinataire bloque les images distantes).
 */
export async function sendOutlookEmail(params: EmailWithLogoParams & { attachments?: MailAttachment[]; html?: string }) {
  const toRecipients = parseRecipients(params.recipient);
  if (!toRecipients.length) throw new Error('Adresse e-mail du destinataire manquante ou invalide.');

  // Les mails de la structure paie partent toujours de la boîte Q3 Social (connexion demandée si besoin)
  const social = params.structure === 'social';
  const socialBox = getStoredAdvancedSettings().socialEmail;
  const token = social && socialBox ? await getToken(socialBox, true) : await getToken(params.senderEmail);

  let html = params.html || generateHtmlWithLogo(params);
  const attachments: any[] = [];
  for (const structure of ['compta', 'social'] as const) {
    if (!html.includes(logoUrl(structure))) continue;
    const logo = await fetchLogoBase64(structure);
    if (!logo) continue;
    const cid = `${LOGO_CID}-${structure}`;
    html = html.split(logoUrl(structure)).join(`cid:${cid}`);
    attachments.push({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: structure === 'social' ? 'logo-centrale-paye.png' : 'logo-q3.png',
      contentType: logo.type,
      contentBytes: logo.base64,
      contentId: cid,
      isInline: true,
    });
  }
  for (const a of params.attachments || []) {
    attachments.push({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: a.name,
      contentType: a.contentType,
      contentBytes: a.base64 ?? toBase64(a.text || ''),
    });
  }

  const res = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: params.subject,
        body: { contentType: 'HTML', content: html },
        toRecipients,
        attachments,
      },
      saveToSentItems: true,
    }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error?.message || `Envoi refusé par Microsoft (${res.status})`);
  }
}

/**
 * Point d'entrée unique utilisé par les écrans : envoi direct si Outlook est configuré,
 * sinon ouverture de la messagerie avec le texte et la signature (solution de repli).
 */
export async function sendCabinetEmail(
  params: EmailWithLogoParams & { attachments?: MailAttachment[]; html?: string },
): Promise<'sent' | 'opened'> {
  if (isOutlookSendConfigured()) {
    await sendOutlookEmail(params);
    logAudit('mail.envoi', undefined, `${params.recipient} : ${params.subject}`);
    return 'sent';
  }
  logAudit('mail.preparation', undefined, `${params.recipient} : ${params.subject}`);
  const text = generatePlainTextWithLogo(params);
  window.location.href = `mailto:${params.recipient}?subject=${encodeURIComponent(params.subject)}&body=${encodeURIComponent(text)}`;
  return 'opened';
}

// ─── Créations Outlook après signature de la lettre de mission ─────────────

async function graph(path: string, init: RequestInit, scopes: string[], loginHint?: string) {
  const app = await getMsal(estBoiteSociale(loginHint));
  const account = pickAccount(app, loginHint);
  let token: string;
  try {
    if (!account) throw new InteractionRequiredAuthError('no_account');
    token = (await app.acquireTokenSilent({ scopes, account })).accessToken;
  } catch {
    token = (await app.acquireTokenPopup({ scopes, loginHint })).accessToken;
  }
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error?.message || `Microsoft a répondu ${res.status}`);
  }
  if (res.status === 204) return null;
  return (res.headers.get('content-type') || '').includes('json') ? res.json() : res.text();
}

/**
 * À appeler en tout premier dans le clic « Signée » : la fenêtre Microsoft éventuelle s'ouvre
 * pendant que le geste de l'utilisateur est encore valable (sinon le navigateur la bloque).
 */
export async function prepareOutlookAutomations(loginHint?: string): Promise<void> {
  await graph('/me', { method: 'GET' }, ['User.Read', 'Contacts.ReadWrite', 'Mail.ReadWrite'], loginHint);
}

export interface ContactInput {
  givenName: string;
  surname: string;
  companyName: string;
  email?: string;
  phone?: string;
  street?: string;
  postalCode?: string;
  city?: string;
  fileAs: string;
}

/** Crée (ou retrouve) le contact du dirigeant dans les contacts Outlook. */
export async function createOutlookContact(c: ContactInput, loginHint?: string): Promise<string> {
  const scopes = ['Contacts.ReadWrite'];
  if (c.email) {
    const existing = await graph(
      `/me/contacts?$filter=${encodeURIComponent(`emailAddresses/any(a:a/address eq '${c.email.replace(/'/g, "''")}')`)}&$top=1`,
      { method: 'GET' },
      scopes,
      loginHint,
    ).catch(() => null);
    if (existing?.value?.length) return 'Contact déjà présent dans Outlook';
  }
  await graph(
    '/me/contacts',
    {
      method: 'POST',
      body: JSON.stringify({
        givenName: c.givenName,
        surname: c.surname,
        companyName: c.companyName,
        fileAs: c.fileAs,
        emailAddresses: c.email ? [{ address: c.email, name: `${c.givenName} ${c.surname}`.trim() }] : [],
        businessPhones: c.phone ? [c.phone] : [],
        businessAddress: { street: c.street || '', postalCode: c.postalCode || '', city: c.city || '', countryOrRegion: 'France' },
      }),
    },
    scopes,
    loginHint,
  );
  return 'Contact créé dans Outlook';
}

/** Crée le dossier de messagerie « N° - NOM » sous le dossier racine des clients (créé si besoin). */
export async function createOutlookClientFolder(folderName: string, rootName: string, loginHint?: string): Promise<string> {
  const scopes = ['Mail.ReadWrite'];
  const esc = (v: string) => v.replace(/'/g, "''");
  const findChild = async (parent: string, name: string) => {
    const list = await graph(
      `/me/mailFolders/${parent}/childFolders?$filter=${encodeURIComponent(`displayName eq '${esc(name)}'`)}&$top=1`,
      { method: 'GET' },
      scopes,
      loginHint,
    );
    return list?.value?.[0]?.id as string | undefined;
  };
  // Racine : premier niveau de la boîte (ex. « Clients ») ou sous la boîte de réception (« Boîte de réception / Clients »)
  const parts = rootName.split('/').map((p) => p.trim()).filter(Boolean);
  let parent = 'msgfolderroot';
  for (const part of parts) {
    const wellKnown = /^(boîte de réception|boite de reception|inbox)$/i.test(part) ? 'inbox' : null;
    if (wellKnown) {
      parent = wellKnown;
      continue;
    }
    parent =
      (await findChild(parent, part)) ||
      (await graph(`/me/mailFolders/${parent}/childFolders`, { method: 'POST', body: JSON.stringify({ displayName: part }) }, scopes, loginHint)).id;
  }
  if (await findChild(parent, folderName)) return `Dossier « ${folderName} » déjà présent`;
  await graph(`/me/mailFolders/${parent}/childFolders`, { method: 'POST', body: JSON.stringify({ displayName: folderName }) }, scopes, loginHint);
  return `Dossier « ${rootName} / ${folderName} » créé`;
}

/** Fournisseur de réunion en ligne du calendrier (Teams professionnel, Teams personnel…), lu chez Microsoft. */
async function onlineMeetingProvider(loginHint?: string): Promise<string> {
  const cal = await graph('/me/calendar', { method: 'GET' }, ['Calendars.ReadWrite'], loginHint);
  const def = cal?.defaultOnlineMeetingProvider;
  if (def && def !== 'unknown') return def;
  return (cal?.allowedOnlineMeetingProviders || []).find((x: string) => x && x !== 'unknown') || 'teamsForBusiness';
}

const parisRange = (startLocal: string, durationMinutes: number) => {
  const start = new Date(`${startLocal}Z`);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const local = (d: Date) => d.toISOString().slice(0, 19);
  return { start: { dateTime: local(start), timeZone: 'Europe/Paris' }, end: { dateTime: local(end), timeZone: 'Europe/Paris' } };
};

/**
 * Réunion Teams créée automatiquement dès que la date et l'heure du rendez-vous sont choisies :
 * événement dans le calendrier Outlook de la personne connectée, avec son lien Teams unique.
 * Aucun invité à ce stade (l'invitation part au clic « Envoyer l'invitation »). Le lien renvoyé vient de Microsoft.
 */
export async function createTeamsMeeting(params: { subject: string; startLocal: string; durationMinutes: number; organizerEmail?: string }): Promise<{ joinUrl: string; eventId: string }> {
  const provider = await onlineMeetingProvider(params.organizerEmail);
  const event = await graph(
    '/me/events',
    {
      method: 'POST',
      headers: { Prefer: 'outlook.timezone="Europe/Paris"' },
      body: JSON.stringify({ subject: params.subject, ...parisRange(params.startLocal, params.durationMinutes), isOnlineMeeting: true, onlineMeetingProvider: provider }),
    },
    ['Calendars.ReadWrite'],
    params.organizerEmail,
  );
  const joinUrl = event?.onlineMeeting?.joinUrl;
  if (!joinUrl) {
    // Pas de réunion en ligne générée : on retire l'événement vide plutôt que de laisser croire que c'est fait
    if (event?.id) await graph(`/me/events/${encodeURIComponent(event.id)}`, { method: 'DELETE' }, ['Calendars.ReadWrite'], params.organizerEmail).catch(() => undefined);
    throw new Error(
      'Microsoft n’a pas généré de lien Teams pour ce compte (compte sans Teams activé pour le calendrier ?). Créez la réunion dans Teams et collez son lien.',
    );
  }
  return { joinUrl, eventId: event.id };
}

/** Déplace la réunion (nouvelle date / heure) : le lien Teams reste le même. */
export async function moveTeamsMeeting(eventId: string, params: { startLocal: string; durationMinutes: number; organizerEmail?: string }): Promise<string | null> {
  const event = await graph(
    `/me/events/${encodeURIComponent(eventId)}`,
    { method: 'PATCH', headers: { Prefer: 'outlook.timezone="Europe/Paris"' }, body: JSON.stringify(parisRange(params.startLocal, params.durationMinutes)) },
    ['Calendars.ReadWrite'],
    params.organizerEmail,
  );
  return event?.onlineMeeting?.joinUrl || null;
}

/**
 * Invitation sur la réunion déjà créée : ajoute les invités et le message ; Outlook envoie l'invitation
 * (avec le lien Teams) aux participants.
 */
export async function inviteToTeamsMeeting(eventId: string, params: EmailWithLogoParams & { attendees: string[] }): Promise<void> {
  let html = generateHtmlWithLogo(params);
  for (const structure of ['compta', 'social'] as const) html = html.split(logoUrl(structure)).join('');
  await graph(
    `/me/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        subject: params.subject,
        body: { contentType: 'HTML', content: html },
        attendees: params.attendees.filter(Boolean).map((address) => ({ emailAddress: { address }, type: 'required' })),
        allowNewTimeProposals: true,
      }),
    },
    ['Calendars.ReadWrite'],
    params.senderEmail,
  );
}

/**
 * Crée le rendez-vous dans le calendrier Outlook du collaborateur avec une VRAIE réunion Teams
 * (Microsoft Graph). Outlook envoie lui-même l'invitation aux participants, avec le lien Teams.
 * Nécessite un compte Microsoft 365 professionnel (Teams) et l'autorisation Calendars.ReadWrite.
 */
export async function createTeamsMeetingInvitation(params: EmailWithLogoParams & {
  attendees: string[];
  startLocal: string; // AAAA-MM-JJTHH:mm:ss (heure de Paris)
  durationMinutes: number;
}): Promise<{ joinUrl: string; eventId: string }> {
  const start = new Date(`${params.startLocal}Z`);
  const end = new Date(start.getTime() + params.durationMinutes * 60_000);
  const local = (d: Date) => d.toISOString().slice(0, 19);
  let html = generateHtmlWithLogo(params);
  // Logo distant non joignable dans une invitation : on garde le texte et la signature, sans image
  for (const structure of ['compta', 'social'] as const) html = html.split(logoUrl(structure)).join('');
  const event = await graph(
    '/me/events',
    {
      method: 'POST',
      headers: { Prefer: 'outlook.timezone="Europe/Paris"' },
      body: JSON.stringify({
        subject: params.subject,
        body: { contentType: 'HTML', content: html },
        start: { dateTime: local(start), timeZone: 'Europe/Paris' },
        end: { dateTime: local(end), timeZone: 'Europe/Paris' },
        attendees: params.attendees.filter(Boolean).map((address) => ({ emailAddress: { address }, type: 'required' })),
        isOnlineMeeting: true,
        onlineMeetingProvider: await onlineMeetingProvider(params.senderEmail),
        allowNewTimeProposals: true,
      }),
    },
    ['Calendars.ReadWrite'],
    params.senderEmail,
  );
  const joinUrl = event?.onlineMeeting?.joinUrl;
  if (!joinUrl) {
    throw new Error(
      'Le rendez-vous a été créé dans votre calendrier, mais Microsoft n’a pas généré de réunion Teams (compte sans Teams professionnel ?). Ajoutez le lien Teams manuellement.',
    );
  }
  return { joinUrl, eventId: event.id };
}

// ─── Agenda : rendez-vous ajoutés / supprimés dans le calendrier Outlook de la personne connectée ──────────────

/**
 * Ajoute un rendez-vous dans le calendrier Outlook de la personne connectée, ou dans celui d'une autre boîte
 * (collègue, salle) qu'elle a le droit de modifier (calendrier partagé en modification, Microsoft 365).
 * Les invités reçoivent une invitation : le rendez-vous apparaît dans leur propre agenda, quelle que soit leur boîte.
 */
export async function createCalendarEvent(p: {
  subject: string;
  startLocal: string;
  durationMinutes: number;
  location?: string;
  teams?: boolean;
  boite?: string;
  invites?: string[];
}): Promise<{ id: string; joinUrl?: string }> {
  const provider = p.teams ? await onlineMeetingProvider() : undefined;
  const chemin = p.boite ? `/users/${encodeURIComponent(p.boite)}/calendar/events` : '/me/events';
  const ev = await graph(
    chemin,
    {
      method: 'POST',
      headers: { Prefer: 'outlook.timezone="Europe/Paris"' },
      body: JSON.stringify({
        subject: p.subject,
        ...parisRange(p.startLocal, p.durationMinutes),
        ...(p.location ? { location: { displayName: p.location } } : {}),
        ...(p.teams ? { isOnlineMeeting: true, onlineMeetingProvider: provider } : {}),
        ...(p.invites?.length ? { attendees: p.invites.map((address) => ({ emailAddress: { address }, type: 'required' })) } : {}),
      }),
    },
    p.boite ? ['Calendars.ReadWrite.Shared'] : ['Calendars.ReadWrite'],
  );
  return { id: ev.id, joinUrl: ev?.onlineMeeting?.joinUrl };
}

/**
 * Supprime un rendez-vous retrouvé par l'identifiant du calendrier publié (UID iCalendar) : dans SON calendrier, ou dans
 * celui d'une autre boîte qu'on a le droit de modifier. Un rendez-vous répétitif est supprimé en entier (série).
 */
export async function deleteCalendarEventByUid(uid: string, boite?: string): Promise<void> {
  const base = boite ? `/users/${encodeURIComponent(boite)}` : '/me';
  const scopes = boite ? ['Calendars.ReadWrite.Shared'] : ['Calendars.ReadWrite'];
  const q = encodeURIComponent(`iCalUId eq '${uid.replace(/'/g, "''")}'`);
  const found = await graph(`${base}/events?$filter=${q}&$select=id,subject`, { method: 'GET' }, scopes);
  const id = found?.value?.[0]?.id;
  if (!id) throw new Error(boite ? `Rendez-vous introuvable dans le calendrier de ${boite} (droit de modification nécessaire).` : 'Rendez-vous introuvable dans VOTRE calendrier Outlook.');
  await graph(`${base}/events/${encodeURIComponent(id)}`, { method: 'DELETE' }, scopes);
}

// ─── Transcription d'une réunion Teams (bilan avec l'expert-comptable) ─────────────────────────────────────

/** Transcription Teams (.vtt) → texte « Nom : propos ». */
export function vttEnTexte(vtt: string): string {
  return vtt
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => l.trim() && !/^WEBVTT/.test(l) && !/-->/.test(l) && !/^[0-9a-f-]{8,}(\/\d+-\d+)?$/i.test(l.trim()) && !/^\d+$/.test(l.trim()))
    .map((l) => l.replace(/<v ([^>]+)>(.*?)(<\/v>)?$/, '$1 : $2').replace(/<[^>]+>/g, '').trim())
    .join('\n');
}

/**
 * Récupère la transcription d'une réunion Teams dont on est l'organisateur (transcription démarrée pendant la réunion).
 * Microsoft ne l'autorise qu'avec un compte Microsoft 365 professionnel (pas un compte outlook.fr personnel).
 */
export async function fetchTeamsTranscript(joinUrl: string): Promise<string> {
  const scopes = ['OnlineMeetings.Read', 'OnlineMeetingTranscript.Read.All'];
  const q = encodeURIComponent(`JoinWebUrl eq '${joinUrl.trim()}'`);
  const m = await graph(`/me/onlineMeetings?$filter=${q}`, { method: 'GET' }, scopes);
  const id = m?.value?.[0]?.id;
  if (!id) throw new Error('Réunion introuvable : seul l’organisateur de la réunion Teams peut récupérer sa transcription.');
  const t = await graph(`/me/onlineMeetings/${encodeURIComponent(id)}/transcripts`, { method: 'GET' }, scopes);
  const last = [...(t?.value || [])].sort((a: any, b: any) => String(b.createdDateTime).localeCompare(String(a.createdDateTime)))[0];
  if (!last) throw new Error('Aucune transcription pour cette réunion : lancez « Démarrer la transcription » dans Teams pendant le rendez-vous.');
  const vtt = await graph(`/me/onlineMeetings/${encodeURIComponent(id)}/transcripts/${encodeURIComponent(last.id)}/content?$format=text/vtt`, { method: 'GET', headers: { Accept: 'text/vtt' } }, scopes);
  return vttEnTexte(String(vtt || ''));
}
