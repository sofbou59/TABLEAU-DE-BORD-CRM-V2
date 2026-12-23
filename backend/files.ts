import fs from 'fs';
import path from 'path';
import express, { Router } from 'express';
import { config } from './config';
import { requireDossierAccess } from './dossiers';

/**
 * Stockage des documents clients (dossier permanent, juridique…) :
 * DATA_DIR/files/<idClient>/<codeDossier>/<fichier>
 */

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 25_000;

interface FileMeta {
  author: string;
  addedAt: string;
  source?: string;
}

const filesRoot = () => path.join(config.dataDir, 'files');
const clientDir = (clientId: string) => path.join(filesRoot(), clientId);
const metaFile = (clientId: string) => path.join(clientDir(clientId), 'index.json');

const isValidClientId = (id: string) => /^\d{1,15}$/.test(id);
const isValidFolder = (f: string) => /^[A-Za-z0-9_]{1,40}$/.test(f);

/** Nettoie un nom de fichier : pas de chemin, pas de caractères interdits, longueur limitée. */
export function sanitizeFileName(name: string): string {
  const base = path.basename(String(name || '')).normalize('NFC');
  const cleaned = base
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 150);
  return cleaned || 'document';
}

function readMeta(clientId: string): Record<string, FileMeta> {
  try {
    return JSON.parse(fs.readFileSync(metaFile(clientId), 'utf8'));
  } catch {
    return {};
  }
}

function writeMeta(clientId: string, meta: Record<string, FileMeta>) {
  fs.mkdirSync(clientDir(clientId), { recursive: true });
  fs.writeFileSync(metaFile(clientId), JSON.stringify(meta, null, 2), { mode: 0o600 });
}

/** Contenu d'un fichier de la GED (null s'il n'existe pas) ; dossier et nom déjà contrôlés par l'appelant. */
export function readFile(clientId: string, folder: string, fileName: string): Buffer | null {
  if (!isValidFolder(folder)) return null;
  const file = path.join(clientDir(clientId), folder, path.basename(fileName));
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

export function saveFile(clientId: string, folder: string, fileName: string, data: Buffer, author: string, source?: string) {
  const dir = path.join(clientDir(clientId), folder);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, fileName);
  fs.writeFileSync(target + '.tmp', data, { mode: 0o600 });
  fs.renameSync(target + '.tmp', target);
  const meta = readMeta(clientId);
  meta[`${folder}/${fileName}`] = { author, addedAt: new Date().toISOString(), source };
  writeMeta(clientId, meta);
}

export function listFiles(clientId: string) {
  const dir = clientDir(clientId);
  if (!fs.existsSync(dir)) return [];
  const meta = readMeta(clientId);
  const out: { folder: string; name: string; size: number; addedAt: string; author: string; source?: string }[] = [];
  for (const folder of fs.readdirSync(dir)) {
    const folderPath = path.join(dir, folder);
    if (!isValidFolder(folder) || !fs.statSync(folderPath).isDirectory()) continue;
    for (const name of fs.readdirSync(folderPath)) {
      if (name.endsWith('.tmp')) continue;
      const stat = fs.statSync(path.join(folderPath, name));
      const m = meta[`${folder}/${name}`];
      out.push({
        folder,
        name,
        size: stat.size,
        addedAt: m?.addedAt || stat.mtime.toISOString(),
        author: m?.author || '',
        source: m?.source,
      });
    }
  }
  return out.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};

// ─── Téléchargement des documents officiels à partir du SIREN ───────────────

const isPdf = (buf: Buffer) => buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-';

async function downloadPdf(url: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { Accept: 'application/pdf', 'User-Agent': 'Q3-Expertise-CRM/1.0' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`réponse ${res.status} du service`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!isPdf(buf)) throw new Error('le service n’a pas renvoyé de PDF');
  if (buf.length > MAX_FILE_BYTES) throw new Error('document trop volumineux');
  return buf;
}

interface LegalDocResult {
  label: string;
  ok: boolean;
  fileName?: string;
  error?: string;
}

async function fetchLegalDocuments(clientId: string, siren: string, siret: string, author: string) {
  const today = new Date().toISOString().slice(0, 10);
  const results: LegalDocResult[] = [];
  const folder = '0_G'; // G - Juridique

  const jobs = [
    {
      label: 'Avis de situation SIRENE (INSEE)',
      url: `https://api-avis-situation-sirene.insee.fr/identification/pdf/${siret}`,
      fileName: `Avis de situation SIRENE INSEE - SIRET ${siret} - ${today}.pdf`,
      enabled: /^\d{14}$/.test(siret),
      missing: 'SIRET du siège inconnu',
    },
    {
      label: 'Extrait RNE (INPI) — équivalent Kbis',
      url: `https://data.inpi.fr/export/companies?format=pdf&ids=${encodeURIComponent(JSON.stringify([siren]))}`,
      fileName: `Extrait RNE INPI (equivalent Kbis) - SIREN ${siren} - ${today}.pdf`,
      enabled: true,
      missing: '',
    },
  ];

  await Promise.all(
    jobs.map(async (job) => {
      if (!job.enabled) {
        results.push({ label: job.label, ok: false, error: job.missing });
        return;
      }
      try {
        const pdf = await downloadPdf(job.url);
        saveFile(clientId, folder, sanitizeFileName(job.fileName), pdf, author, job.label);
        results.push({ label: job.label, ok: true, fileName: job.fileName });
      } catch (e: any) {
        console.warn(`[files] ${job.label} indisponible pour ${siren} : ${e?.message || e}`);
        const error =
          e?.name === 'TimeoutError' ? 'service trop lent' : e?.message === 'fetch failed' ? 'service injoignable' : e?.message || 'erreur';
        results.push({ label: job.label, ok: false, error });
      }
    }),
  );
  return results;
}

// ─── Routes ─────────────────────────────────────────────────────────────────

export function filesRouter(): Router {
  const router = express.Router();

  router.param('clientId', (req, res, next, id) => {
    if (!isValidClientId(id)) return res.status(400).json({ error: 'Identifiant client invalide' });
    // Fichiers d'un dossier non attribué : refusés
    if (!requireDossierAccess(req, res, id)) return;
    next();
  });
  router.param('folder', (req, res, next, folder) => {
    if (!isValidFolder(folder)) return res.status(400).json({ error: 'Dossier invalide' });
    next();
  });

  // Déclarée avant « /:clientId/:folder » pour ne pas être prise pour un dépôt de fichier
  router.post('/:clientId/legal-docs', async (req, res) => {
    const siren = String(req.body?.siren || '').replace(/\s/g, '');
    const siret = String(req.body?.siret || '').replace(/\s/g, '');
    if (!/^\d{9}$/.test(siren)) return res.status(400).json({ error: 'SIREN invalide' });
    const results = await fetchLegalDocuments(req.params.clientId, siren, siret, req.user!.login);
    res.json({ results });
  });

  router.get('/:clientId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(listFiles(req.params.clientId));
  });

  router.get('/:clientId/:folder/:name', (req, res) => {
    const name = sanitizeFileName(req.params.name);
    const file = path.join(clientDir(req.params.clientId), req.params.folder, name);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Document introuvable' });
    const type = CONTENT_TYPES[path.extname(name).toLowerCase()];
    // Les fichiers déposés ne doivent jamais pouvoir exécuter de script dans le site
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'private, no-store');
    const disposition = type && req.query.download !== '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.type(type || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });

  router.post(
    '/:clientId/:folder',
    express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
    (req, res) => {
      const rawName = decodeURIComponent(String(req.get('X-File-Name') || ''));
      const name = sanitizeFileName(rawName);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Fichier vide' });
      saveFile(req.params.clientId, req.params.folder, name, req.body, req.user!.login);
      res.json({ ok: true, name });
    },
  );

  /**
   * Classement d'une pièce reçue : déplace le fichier vers la rubrique choisie de la GED.
   * Doublon : si un fichier identique (même contenu) existe déjà dans la rubrique, il n'est pas recopié.
   */
  router.post('/:clientId/:folder/:name/move', express.json(), (req, res) => {
    const name = sanitizeFileName(req.params.name);
    const toFolder = String(req.body?.toFolder || '');
    if (!isValidFolder(toFolder)) return res.status(400).json({ error: 'Rubrique invalide' });
    const src = path.join(clientDir(req.params.clientId), req.params.folder, name);
    if (!fs.existsSync(src)) return res.status(404).json({ error: 'Document introuvable' });
    if (toFolder === req.params.folder) return res.json({ ok: true, folder: toFolder, name, duplicate: false });
    const dir = path.join(clientDir(req.params.clientId), toFolder);
    fs.mkdirSync(dir, { recursive: true });
    const data = fs.readFileSync(src);
    const same = fs.readdirSync(dir).find((f) => {
      const p = path.join(dir, f);
      return fs.statSync(p).isFile() && fs.statSync(p).size === data.length && fs.readFileSync(p).equals(data);
    });
    const meta = readMeta(req.params.clientId);
    const m = meta[`${req.params.folder}/${name}`];
    let finalName = same || name;
    if (!same) {
      const ext = path.extname(name);
      const stem = name.slice(0, name.length - ext.length);
      for (let i = 2; fs.existsSync(path.join(dir, finalName)); i++) finalName = `${stem} (${i})${ext}`;
      fs.renameSync(src, path.join(dir, finalName));
      meta[`${toFolder}/${finalName}`] = { ...(m || { author: req.user!.login, addedAt: new Date().toISOString() }), source: `Classé par ${req.user!.login}` };
    } else {
      fs.unlinkSync(src);
    }
    delete meta[`${req.params.folder}/${name}`];
    writeMeta(req.params.clientId, meta);
    res.json({ ok: true, folder: toFolder, name: finalName, duplicate: Boolean(same) });
  });

  router.delete('/:clientId/:folder/:name', (req, res) => {
    const name = sanitizeFileName(req.params.name);
    const file = path.join(clientDir(req.params.clientId), req.params.folder, name);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Document introuvable' });
    fs.unlinkSync(file);
    const meta = readMeta(req.params.clientId);
    delete meta[`${req.params.folder}/${name}`];
    writeMeta(req.params.clientId, meta);
    console.log(`[files] ${req.user!.login} a supprimé ${req.params.clientId}/${req.params.folder}/${name}`);
    res.json({ ok: true });
  });

  return router;
}
