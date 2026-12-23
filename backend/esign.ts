import express, { Router } from 'express';
import { readFile, sanitizeFileName, saveFile } from './files';
import { audit } from './audit';
import { docxToPdf } from './pdf';
import { resolveLmDocument } from './lmTypes';
import { parseParts, partsLabel, partsValues } from './lmParts';
import { findDossier, requireDossierAccess, withRealRib } from './dossiers';
import { jsonFile } from './jsonFile';
import { WORD_TEMPLATES, fillTemplate, isTemplateId } from './wordMerge';

/**
 * Signature électronique de la lettre de mission.
 *
 * Yousign (API publique v3, https://developers.yousign.com) : la clé reste sur le serveur
 * (YOUSIGN_API_KEY), jamais dans le navigateur. YOUSIGN_ENV=sandbox (défaut) ou production ;
 * YOUSIGN_BASE_URL permet de forcer l'adresse de l'API.
 *
 * Jesignexpert (plateforme de l'Ordre) : aucune API publique documentée ; le circuit est donc
 * manuel dans le CRM (PDF à signer téléchargé, PDF signé déposé ensuite).
 */

const env = () => (process.env.YOUSIGN_ENV === 'production' ? 'production' : 'sandbox');
const baseUrl = () =>
  (process.env.YOUSIGN_BASE_URL || (env() === 'production' ? 'https://api.yousign.app/v3' : 'https://api-sandbox.yousign.app/v3')).replace(/\/$/, '');
export const isYousignConfigured = () => Boolean(process.env.YOUSIGN_API_KEY);

class YousignError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function ys(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.YOUSIGN_API_KEY}`, Accept: 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const data: any = await res.json().catch(() => ({}));
    const detail = data?.detail || data?.message || data?.title || res.statusText;
    if (res.status === 401 || res.status === 403) throw new YousignError('Clé API Yousign refusée (vérifiez YOUSIGN_API_KEY et l’environnement sandbox/production).', res.status);
    throw new YousignError(`Yousign a répondu ${res.status} : ${String(detail).slice(0, 200)}`, res.status);
  }
  const type = res.headers.get('content-type') || '';
  return type.includes('json') ? res.json() : Buffer.from(await res.arrayBuffer());
}

/** Nombre de pages d'un PDF (pour placer la signature sur la dernière page). */
const pdfPageCount = (pdf: Buffer) => Math.max(1, (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length);

const STATUS_MAP: Record<string, string> = {
  draft: 'brouillon',
  approval: 'en_attente',
  ongoing: 'en_attente',
  done: 'signee',
  declined: 'refusee',
  rejected: 'refusee',
  expired: 'expiree',
  canceled: 'erreur',
  deleted: 'erreur',
};

const isEmail = (v: unknown) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) && v.length < 200;

type Signer = { firstName: string; lastName: string; email: string };
const parseSigners = (raw: unknown): Signer[] | null => {
  const signers = (Array.isArray(raw) ? raw : [])
    .slice(0, 6)
    .map((s: any) => ({ firstName: String(s?.firstName || '').trim().slice(0, 80), lastName: String(s?.lastName || '').trim().slice(0, 80), email: String(s?.email || '').trim() }));
  return signers.length && signers.every((s) => s.lastName && s.firstName && isEmail(s.email)) ? signers : null;
};

/** Crée la demande Yousign (document + signataires) et l'active ; Yousign envoie lui-même les e-mails. */
async function sendToYousign(pdf: Buffer, fileName: string, name: string, signers: Signer[], otp: boolean, onStep: (s: string) => void) {
  onStep('création de la demande Yousign');
  const sr = await ys('/signature_requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.slice(0, 120), delivery_mode: 'email', timezone: 'Europe/Paris', ordered_signers: false }),
  });
  onStep('envoi du document à Yousign');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), fileName);
  form.append('nature', 'signable_document');
  const doc = await ys(`/signature_requests/${sr.id}/documents`, { method: 'POST', body: form });
  onStep('ajout des signataires');
  const lastPage = pdfPageCount(pdf);
  const created: { id: string; email: string }[] = [];
  for (const [i, s] of signers.entries()) {
    const signer = await ys(`/signature_requests/${sr.id}/signers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        info: { first_name: s.firstName, last_name: s.lastName, email: s.email, locale: 'fr' },
        signature_level: 'electronic_signature',
        signature_authentication_mode: otp ? 'otp_email' : 'no_otp',
        // Zone de signature en bas de la dernière page, une colonne par signataire
        fields: [{ document_id: doc.id, type: 'signature', page: lastPage, x: 60 + (i % 2) * 260, y: 680 - Math.floor(i / 2) * 90, width: 200, height: 70 }],
      }),
    });
    created.push({ id: signer.id, email: s.email });
  }
  onStep('activation de la demande');
  const active = await ys(`/signature_requests/${sr.id}/activate`, { method: 'POST' });
  return { sr, active, created };
}

/** Demande Yousign → dossier qui l'a créée : le statut et les pièces signées ne vont que dans ce dossier. */
const demandes = jsonFile<Record<string, string>>('esign-demandes.json', () => ({}));
const noterDemande = (requestId: string, clientId: string) => demandes.write({ ...demandes.read(), [requestId]: clientId });
// Demandes créées avant ce registre : acceptées si le dossier les mentionne
const demandeDuDossier = (requestId: string, clientId: string) => {
  const c = demandes.read()[requestId];
  return c ? c === clientId : JSON.stringify(findDossier(clientId) || {}).includes(requestId);
};

export function esignRouter(): Router {
  const r = express.Router();

  r.get('/status', (_req, res) => {
    res.json({ yousign: { configured: isYousignConfigured(), env: env() }, jesignexpert: { api: false } });
  });

  /** Test de connexion (administrateurs) : appel en lecture seule à l'API Yousign. */
  r.post('/test', async (req, res) => {
    if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    if (!isYousignConfigured()) return res.json({ ok: false, detail: 'YOUSIGN_API_KEY absente du fichier .env du serveur.' });
    try {
      await ys('/signature_requests?limit=1');
      res.json({ ok: true, detail: `Connexion Yousign réussie (${env()}).` });
    } catch (e: any) {
      res.json({ ok: false, detail: e instanceof YousignError ? e.message : `Yousign injoignable (${e?.name === 'TimeoutError' ? 'délai dépassé' : 'réseau'}).` });
    }
  });

  /**
   * Envoi en signature : génère le PDF final depuis le modèle Word, le range dans la GED,
   * crée la demande Yousign (document + signataires) et l'active. Yousign envoie lui-même les e-mails.
   */
  r.post('/:clientId/send', async (req, res) => {
    const { clientId } = req.params;
    if (!/^\d{1,15}$/.test(clientId)) return res.status(400).json({ error: 'Client invalide' });
    if (!requireDossierAccess(req, res, clientId)) return;
    if (!isYousignConfigured()) return res.status(503).json({ error: 'Yousign non configuré sur le serveur (YOUSIGN_API_KEY).' });
    const { templateId, values: raw, signers: rawSigners, otp } = req.body || {};
    if (!isTemplateId(templateId)) return res.status(400).json({ error: 'Modèle inconnu' });
    const signers = (Array.isArray(rawSigners) ? rawSigners : [])
      .slice(0, 4)
      .map((s: any) => ({ firstName: String(s?.firstName || '').trim().slice(0, 80), lastName: String(s?.lastName || '').trim().slice(0, 80), email: String(s?.email || '').trim() }));
    if (!signers.length || signers.some((s) => !s.lastName || !s.firstName || !isEmail(s.email))) {
      return res.status(400).json({ error: 'Chaque signataire doit avoir un prénom, un nom et un e-mail valide.' });
    }
    let values: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw || {})) {
      if (/^[A-Z0-9_]{1,60}$/.test(k) && (typeof v === 'string' || typeof v === 'number')) values[k] = String(v).slice(0, 2000);
    }
    values = withRealRib(clientId, values);

    let step = 'génération du PDF';
    try {
      const lm = resolveLmDocument(templateId, req.body?.lmType, req.body?.taches);
      const parts = templateId === 'lettre-de-mission' ? parseParts(req.body?.parties) : [];
      values = partsValues(parts, values);
      const titre = partsLabel(parts) || WORD_TEMPLATES[templateId];
      const { buffer } = await fillTemplate(templateId, values, lm.taches, lm.file, { parts, pdf: true });
      const pdf = await docxToPdf(buffer);
      const date = new Date().toISOString().slice(0, 10);
      const fileName = sanitizeFileName(`${titre} - ${[values.FORME, values.RAISON_SOCIALE].filter(Boolean).join(' ') || 'client'} - envoyé en signature ${date}.pdf`);
      const folder = templateId === 'contrat-social' ? 'S_CONTRAT' : '0_A';
      saveFile(clientId, folder, fileName, pdf, req.user!.login, 'Envoyé en signature électronique (Yousign)');

      step = 'envoi à Yousign';
      const sent = await sendToYousign(pdf, fileName, `${titre} — ${[values.FORME, values.RAISON_SOCIALE].filter(Boolean).join(' ')}`, signers, Boolean(otp), (st) => (step = st));
      const { sr, active, created } = sent;
      audit({ login: req.user!.login, action: 'signature.envoi', dossier: clientId, detail: `${titre} (${signers.length} signataire(s))` });
      console.log(`[esign] demande Yousign ${sr.id} envoyée pour le client ${clientId} (${req.user!.login})`);
      noterDemande(sr.id, clientId);
      res.json({ ok: true, requestId: sr.id, statut: STATUS_MAP[active?.status] || 'envoyee', document: fileName, folder, signers: created });
    } catch (e: any) {
      console.error(`[esign] échec pendant ${step}`, e?.message || e);
      res.status(502).json({ error: `Échec pendant ${step} : ${e instanceof YousignError ? e.message : e?.message || 'erreur'}` });
    }
  });

  /** Envoi en signature d'un document déjà rangé dans la GED du dossier (Word converti en PDF, ou PDF tel quel). */
  r.post('/:clientId/send-file', async (req, res) => {
    const { clientId } = req.params;
    if (!/^\d{1,15}$/.test(clientId)) return res.status(400).json({ error: 'Client invalide' });
    if (!requireDossierAccess(req, res, clientId)) return;
    if (!isYousignConfigured()) return res.status(503).json({ error: 'Yousign non configuré sur le serveur (YOUSIGN_API_KEY).' });
    const folder = String(req.body?.folder || '');
    const name = sanitizeFileName(String(req.body?.name || ''));
    if (!/^[A-Za-z0-9_]{1,40}$/.test(folder) || !name) return res.status(400).json({ error: 'Document invalide' });
    const signers = parseSigners(req.body?.signers);
    if (!signers) return res.status(400).json({ error: 'Chaque signataire doit avoir un prénom, un nom et un e-mail valide.' });
    let step = 'lecture du document';
    try {
      const buf = readFile(clientId, folder, name);
      if (!buf) return res.status(404).json({ error: 'Document introuvable dans la GED.' });
      step = 'conversion en PDF';
      const pdf = /\.pdf$/i.test(name) ? buf : await docxToPdf(buf);
      const pdfName = sanitizeFileName(name.replace(/\.(docx|pdf)$/i, '') + ' - envoyé en signature.pdf');
      if (!/\.pdf$/i.test(name)) saveFile(clientId, folder, pdfName, pdf, req.user!.login, 'Envoyé en signature électronique (Yousign)');
      const label = String(req.body?.label || name).slice(0, 100);
      const { sr, active, created } = await sendToYousign(pdf, pdfName, label, signers, Boolean(req.body?.otp), (st) => (step = st));
      audit({ login: req.user!.login, action: 'signature.envoi', dossier: clientId, detail: `${label} (${signers.length} signataire(s))` });
      noterDemande(sr.id, clientId);
      res.json({ ok: true, requestId: sr.id, statut: STATUS_MAP[active?.status] || 'envoyee', document: pdfName, folder, signers: created });
    } catch (e: any) {
      console.error(`[esign] échec pendant ${step}`, e?.message || e);
      res.status(502).json({ error: `Échec pendant ${step} : ${e instanceof YousignError ? e.message : e?.message || 'erreur'}` });
    }
  });

  /** Statut de la demande ; une fois signée, le document signé et la preuve sont rangés dans la GED. */
  r.get('/:clientId/:requestId', async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!/^\d{1,15}$/.test(clientId) || !/^[a-zA-Z0-9-]{8,64}$/.test(requestId)) return res.status(400).json({ error: 'Paramètres invalides' });
    if (!requireDossierAccess(req, res, clientId)) return;
    if (!demandeDuDossier(requestId, clientId)) return res.status(404).json({ error: 'Demande de signature inconnue pour ce dossier.' });
    if (!isYousignConfigured()) return res.status(503).json({ error: 'Yousign non configuré sur le serveur.' });
    const folder = /^[A-Za-z0-9_]{1,40}$/.test(String(req.query.folder || '')) ? String(req.query.folder) : '0_A';
    const libelle = String(req.query.libelle || 'Lettre de mission').replace(/[^\p{L}\p{N} '’-]/gu, '').slice(0, 80) || 'Document';
    try {
      const sr = await ys(`/signature_requests/${requestId}`);
      const statut = STATUS_MAP[sr.status] || 'en_attente';
      const out: any = { ok: true, statut, yousignStatus: sr.status };
      if (statut === 'signee') {
        const stamp = new Date().toISOString().slice(0, 10);
        const signed = await ys(`/signature_requests/${requestId}/documents/download`);
        if (Buffer.isBuffer(signed)) {
          const isZip = signed.subarray(0, 2).toString('latin1') === 'PK';
          out.fichierSigne = sanitizeFileName(`${libelle} signé ${stamp}.${isZip ? 'zip' : 'pdf'}`);
          saveFile(clientId, folder, out.fichierSigne, signed, req.user!.login, 'Document signé (Yousign)');
        }
        // Preuve de signature (dossier de preuve) de chaque signataire, selon ce que le compte Yousign permet
        const proofs: string[] = [];
        for (const s of sr.signers || []) {
          try {
            const trail = await ys(`/signature_requests/${requestId}/signers/${s.id}/audit_trails/download`);
            if (Buffer.isBuffer(trail)) {
              const name = sanitizeFileName(`Preuve de signature ${s.id.slice(0, 8)} ${stamp}.pdf`);
              saveFile(clientId, folder, name, trail, req.user!.login, 'Dossier de preuve (Yousign)');
              proofs.push(name);
            }
          } catch (e: any) {
            console.warn('[esign] preuve indisponible', e?.message);
          }
        }
        out.preuve = proofs.join(', ');
      }
      res.json(out);
    } catch (e: any) {
      res.status(502).json({ error: e instanceof YousignError ? e.message : 'Yousign injoignable.' });
    }
  });

  return r;
}
