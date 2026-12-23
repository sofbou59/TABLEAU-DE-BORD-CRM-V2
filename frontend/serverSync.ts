/**
 * Synchronisation avec le serveur du cabinet.
 *
 * L'application historique enregistre tout dans le localStorage du navigateur : chaque
 * collaborateur avait donc SA propre base, invisible des autres. Ce module fait du serveur
 * la source de vérité : au démarrage il recharge les données partagées, chaque écriture
 * locale est renvoyée au serveur, et les modifications des collègues sont récupérées
 * toutes les quelques secondes.
 */
import { fixerStructureEspace } from './utils/lmValues';
import { fixerPolesEspace } from './utils/poles';

export const SHARED_KEYS = [
  'q3_prospects_crm_v8',
  'q3_clients_docs_v1',
  'q3_missions_crm_v8',
  'q3_advanced_cabinet_settings_v1',
  'q3_team_collaborateurs_v1',
  'q3_pieces_demandees_catalog_v1',
  'q3_email_template_custom',
  'q3_outlook_folders_created_log',
  'q3_mail_queue',
];

export const REMOTE_UPDATE_EVENT = 'q3:remote-update';
const POLL_MS = 4000;
const WRITE_DEBOUNCE_MS = 400;

export interface ServerIdentity {
  login: string;
  profileId: string;
  role: 'admin' | 'user';
  twoFactorEnabled: boolean;
  /** Double authentification obligatoire mais pas encore activée : aucun accès aux données */
  twoFactorRequired: boolean;
  /** Administrateurs : nombre de demandes « mot de passe oublié » en attente */
  pendingPasswordRequests?: number;
  /** Poste dans le cabinet (le droit d'administration se cumule avec le poste) */
  poste?: 'expert' | 'chef_mission' | 'collaborateur';
  /** Voit tous les dossiers (administrateur, expert-comptable, chef de mission) */
  seesAll?: boolean;
  /** Déconnexion automatique après ce nombre de minutes sans activité */
  idleMinutes?: number;
  /** Espace de ce serveur (une structure = un espace séparé) et liens vers les autres */
  espace?: EspaceInfo;
}
export interface EspaceInfo {
  structure: 'compta' | 'social' | 'conseil';
  nom: string;
  autres: { structure: 'compta' | 'social' | 'conseil'; nom: string; url: string }[];
  passerelle: boolean;
}
/** Espace courant (Q3 Expertise par défaut tant que l'identité n'est pas chargée). */
export const getEspace = (): EspaceInfo => identity?.espace || { structure: 'compta', nom: 'Q3 Expertise', autres: [], passerelle: false };

let identity: ServerIdentity | null = null;
let lastRev = 0;
const pendingWrites = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Set<string>();

const originalSetItem = Storage.prototype.setItem;
const originalRemoveItem = Storage.prototype.removeItem;

const isShared = (storage: Storage, key: string) => storage === window.localStorage && SHARED_KEYS.includes(key);

export const getServerIdentity = () => identity;

/** Efface du navigateur les données du cabinet (déconnexion, session expirée). */
function clearLocalData() {
  for (const key of SHARED_KEYS) originalRemoveItem.call(window.localStorage, key);
}

function goToLogin(reason?: 'inactivite') {
  clearLocalData();
  window.location.replace(reason ? `/login?raison=${reason}` : '/login');
}

// Session expirée : tout appel au serveur (y compris les fetch directs des écrans) ramène à la connexion,
// au lieu d'afficher « Erreur 401 ». Seule la connexion elle-même renvoie aussi 401 : elle est exclue.
if (typeof window !== 'undefined') {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await nativeFetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    if (res.status === 401 && /^(\/|https?:\/\/[^/]+\/)api\//.test(url) && !url.includes('/api/login') && new URL(url, location.href).origin === location.origin) {
      goToLogin(identity ? 'inactivite' : undefined);
    }
    return res;
  };
}

/** Appel JSON au serveur : renvoie la réponse décodée, ou lève l'erreur renvoyée par le serveur. */
export async function apiJson(path: string, init?: RequestInit) {
  const r = await api(path, init);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
  return d;
}

export async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1', ...(init.headers || {}) },
  });
  if (res.status === 401) {
    goToLogin(identity ? 'inactivite' : undefined);
    throw new Error('Session expirée');
  }
  return res;
}

// ─── Bandeau d'erreur discret ───────────────────────────────────────────────
let bannerTimer: ReturnType<typeof setTimeout> | undefined;
function showBanner(message: string) {
  let el = document.getElementById('q3-sync-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'q3-sync-banner';
    el.setAttribute('role', 'alert');
    el.style.cssText =
      'position:fixed;bottom:16px;right:16px;z-index:9999;max-width:420px;padding:12px 16px;border-radius:12px;' +
      'background:#b91c1c;color:#fff;font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25)';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.style.display = 'block';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el && (el.style.display = 'none'), 8000);
}

// ─── Écritures locales → serveur ────────────────────────────────────────────
async function pushKey(key: string): Promise<boolean> {
  pendingWrites.delete(key);
  inFlight.add(key);
  const value = window.localStorage.getItem(key);
  try {
    const res = await api(`/api/store/${encodeURIComponent(key)}`, {
      method: 'PUT',
      // Révision connue : le serveur ne prend pas pour une suppression un dossier que ce navigateur n'a pas encore reçu
      headers: { 'X-Q3-Base-Rev': String(lastRev) },
      body: JSON.stringify({ value }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showBanner(`Enregistrement refusé : ${data.error || res.statusText}`);
      // On recharge la version du serveur pour ne pas laisser croire que la modification est enregistrée
      await pullChanges(true, [key]);
      return false;
    }
    return true;
  } catch {
    showBanner('Serveur injoignable : votre dernière modification n’a pas pu être enregistrée.');
    return false;
  } finally {
    inFlight.delete(key);
  }
}

/**
 * Envoie immédiatement au serveur les modifications en attente et attend sa réponse.
 * À appeler avant une opération serveur qui doit partir des données les plus récentes.
 */
export async function flushWrites(): Promise<boolean> {
  const keys = [...pendingWrites.keys()];
  let ok = true;
  for (const key of keys) {
    clearTimeout(pendingWrites.get(key));
    ok = (await pushKey(key)) && ok;
  }
  for (let i = 0; inFlight.size && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
  return ok && inFlight.size === 0;
}

function scheduleWrite(key: string) {
  clearTimeout(pendingWrites.get(key));
  pendingWrites.set(key, setTimeout(() => pushKey(key), WRITE_DEBOUNCE_MS));
}

function installStorageHooks() {
  Storage.prototype.setItem = function (key: string, value: string) {
    originalSetItem.call(this, key, value);
    if (isShared(this, key)) scheduleWrite(key);
  };
  Storage.prototype.removeItem = function (key: string) {
    originalRemoveItem.call(this, key);
    if (isShared(this, key)) scheduleWrite(key);
  };
  // Ne pas perdre une écriture en attente si l'onglet est fermé
  window.addEventListener('pagehide', () => {
    for (const [key, timer] of pendingWrites) {
      clearTimeout(timer);
      fetch(`/api/store/${encodeURIComponent(key)}`, {
        method: 'PUT',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1', 'X-Q3-Base-Rev': String(lastRev) },
        body: JSON.stringify({ value: window.localStorage.getItem(key) }),
      });
    }
    pendingWrites.clear();
  });
}

// ─── Serveur → navigateur ───────────────────────────────────────────────────
async function pullChanges(full = false, forceKeys: string[] = []) {
  // Relevé automatique : ne compte pas comme une activité (la session expire après l'inactivité réglée)
  const res = await api(`/api/store?since=${full ? 0 : lastRev}`, { headers: { 'X-Q3-Poll': '1' } });
  if (!res.ok) return [];
  const data: { rev: number; entries: Record<string, { value: string | null }> } = await res.json();
  const changed: string[] = [];
  for (const [key, entry] of Object.entries(data.entries)) {
    if (!SHARED_KEYS.includes(key)) continue;
    // Une modification locale en cours d'envoi est prioritaire (sauf rechargement forcé)
    if (!forceKeys.includes(key) && (pendingWrites.has(key) || inFlight.has(key))) continue;
    const current = window.localStorage.getItem(key);
    if (current === entry.value) continue;
    if (entry.value === null) originalRemoveItem.call(window.localStorage, key);
    else originalSetItem.call(window.localStorage, key, entry.value);
    changed.push(key);
  }
  lastRev = data.rev;
  if (changed.length) window.dispatchEvent(new CustomEvent(REMOTE_UPDATE_EVENT, { detail: changed }));
  return Object.keys(data.entries);
}

function startPolling() {
  const tick = async () => {
    if (document.visibilityState === 'visible') {
      try {
        await pullChanges();
      } catch {
        /* réseau momentanément indisponible : on réessaiera */
      }
    }
    setTimeout(tick, POLL_MS);
  };
  setTimeout(tick, POLL_MS);
}

/** À appeler avant le premier rendu React. */
export async function initServerSync(): Promise<ServerIdentity> {
  const me = await api('/api/me');
  if (!me.ok) throw new Error('Impossible de récupérer la session');
  identity = await me.json();
  fixerStructureEspace(getEspace().structure);
  fixerPolesEspace(getEspace().structure);
  if (identity!.twoFactorRequired) return identity!;

  const serverKeys = await pullChanges(true);
  installStorageHooks();

  // Première mise en service : si le serveur ne connaît pas encore une clé que ce navigateur
  // possède (données saisies avant la mise en ligne), on l'envoie pour ne rien perdre.
  for (const key of SHARED_KEYS) {
    if (!serverKeys.includes(key) && window.localStorage.getItem(key) !== null) scheduleWrite(key);
  }

  startPolling();
  startActivityPing();
  return identity!;
}

/**
 * Activité de l'utilisateur (clavier, souris) : signalée au serveur au plus toutes les 2 minutes, pour qu'une longue
 * saisie sans enregistrement ne déconnecte pas. Sans activité, la session expire après la durée réglée (30 min par défaut).
 */
function startActivityPing() {
  let last = Date.now();
  let active = false;
  const mark = () => (active = true);
  for (const ev of ['keydown', 'mousedown', 'touchstart', 'wheel']) window.addEventListener(ev, mark, { passive: true });
  setInterval(() => {
    if (active && Date.now() - last > 120_000) {
      active = false;
      last = Date.now();
      api('/api/ping', { method: 'POST' }).catch(() => undefined);
    }
  }, 15_000);
}

/** Journal d'audit : action constatée dans le navigateur (e-mail envoyé, export). */
export function logAudit(action: 'mail.envoi' | 'mail.preparation' | 'export.excel' | 'export.pdf' | 'export.csv' | 'export.code', dossier?: number, detail?: string) {
  api('/api/audit/event', { method: 'POST', body: JSON.stringify({ action, dossier, detail }) }).catch(() => undefined);
}

/** Affiche le RIB complet d'un dossier (droit vérifié et affichage journalisé par le serveur). */
export async function revealRib(clientId: number): Promise<{ iban: string; bic: string }> {
  const res = await api(`/api/clients/${clientId}/rib/reveal`, { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

export async function logout() {
  try {
    await flushWrites();
    await api('/api/logout', { method: 'POST' });
  } finally {
    goToLogin();
  }
}
