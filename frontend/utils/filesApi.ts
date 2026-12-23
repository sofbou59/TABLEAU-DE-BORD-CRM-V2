/** Accès aux documents clients stockés sur le serveur du cabinet. */

export interface StoredFile {
  folder: string;
  name: string;
  size: number;
  addedAt: string;
  author: string;
  source?: string;
}

export interface LegalDocResult {
  label: string;
  ok: boolean;
  fileName?: string;
  error?: string;
}

/** Événement émis quand des fichiers d'un client changent (dépôt, suppression, téléchargement auto). */
export const FILES_UPDATED_EVENT = 'q3:files-updated';

const headers = { 'X-Q3-Request': '1' };

async function check(res: Response) {
  if (res.status === 401) {
    window.location.replace('/login');
    throw new Error('Session expirée');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Erreur ${res.status}`);
  }
  return res;
}

const notify = (clientId: number) =>
  window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId } }));

export async function listClientFiles(clientId: number): Promise<StoredFile[]> {
  const res = await check(await fetch(`/api/files/${clientId}`, { credentials: 'same-origin' }));
  return res.json();
}

export function clientFileUrl(clientId: number, folder: string, name: string, download = false) {
  return `/api/files/${clientId}/${encodeURIComponent(folder)}/${encodeURIComponent(name)}${download ? '?download=1' : ''}`;
}

export async function uploadClientFile(clientId: number, folder: string, file: File | Blob, fileName?: string): Promise<string> {
  const name = fileName || (file as File).name || 'document';
  const res = await check(
    await fetch(`/api/files/${clientId}/${encodeURIComponent(folder)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        ...headers,
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(name),
      },
      body: file,
    }),
  );
  notify(clientId);
  return (await res.json().catch(() => ({}))).name || name;
}

export async function deleteClientFile(clientId: number, folder: string, name: string) {
  await check(
    await fetch(`/api/files/${clientId}/${encodeURIComponent(folder)}/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers,
    }),
  );
  notify(clientId);
}

/**
 * Télécharge automatiquement les documents officiels (avis de situation INSEE,
 * extrait RNE INPI) et les range dans « G - Juridique ».
 */
export async function fetchLegalDocuments(clientId: number, siren: string, siret: string): Promise<LegalDocResult[]> {
  const res = await check(
    await fetch(`/api/files/${clientId}/legal-docs`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ siren, siret }),
    }),
  );
  const data: { results: LegalDocResult[] } = await res.json();
  notify(clientId);
  return data.results;
}

export const formatFileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;

/** Classe un document dans une autre rubrique de la GED (sans doublon). */
export async function moveClientFile(clientId: number, folder: string, name: string, toFolder: string): Promise<{ folder: string; name: string; duplicate: boolean }> {
  const res = await check(
    await fetch(`/api/files/${clientId}/${encodeURIComponent(folder)}/${encodeURIComponent(name)}/move`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toFolder }),
    }),
  );
  notify(clientId);
  return res.json();
}
