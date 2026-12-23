import express, { Router } from 'express';
import path from 'path';
import { sanitizeFileName, saveFile } from './files';
import { fillAcceptation } from './acceptationXlsx';
import { requireDossierAccess, withRealRib } from './dossiers';
import { audit } from './audit';
import { LM_PARTS, LM_PART_IDS, detectParts, parseParts, partsLabel, partsValues } from './lmParts';
import JSZip from 'jszip';
import fs from 'fs';
import { docxToPdf, sofficePath } from './pdf';
import { createLmType, deleteLmType, getLmType, listLmTypes, lmTypeWordPath, resolveLmDocument, saveLmTypeWord, updateLmType } from './lmTypes';
import {
  WORD_TEMPLATES,
  fillTemplate,
  getLmTasks,
  hasCustomTemplate,
  isTemplateId,
  removeCustomTemplate,
  saveCustomTemplate,
} from './wordMerge';

/** Génération des documents Word du cabinet (lettre de mission, mandats, conditions générales). */
export function documentsRouter(): Router {
  const r = express.Router();

  // ─── Types de lettre de mission ─────────────────────────────────────────
  const adminOnly = (req: express.Request, res: express.Response) => {
    if (req.user!.role === 'admin') return false;
    res.status(403).json({ error: 'Réservé aux administrateurs.' });
    return true;
  };
  const isWord = (buf: unknown) => Buffer.isBuffer(buf) && buf.subarray(0, 2).toString('latin1') === 'PK' && buf.includes(Buffer.from('word/document.xml'));

  r.get('/lm-types', (_req, res) => res.json(listLmTypes()));

  r.post('/lm-types', (req, res) => {
    if (adminOnly(req, res)) return;
    try {
      res.json(createLmType(req.body || {}));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  r.put('/lm-types/:typeId', (req, res) => {
    if (adminOnly(req, res)) return;
    try {
      res.json(updateLmType(req.params.typeId, req.body || {}));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  r.delete('/lm-types/:typeId', (req, res) => {
    if (adminOnly(req, res)) return;
    try {
      deleteLmType(req.params.typeId);
      res.json({ ok: true });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  /** Fichier Word du type, tel quel : modèle de publipostage relié à BDD.xlsm, utilisable sans le CRM. */
  r.get('/lm-types/:typeId/word', (req, res) => {
    const t = getLmType(req.params.typeId);
    if (!t) return res.status(404).json({ error: 'Type inconnu' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(sanitizeFileName(`Modèle - ${t.nom}.docx`))}`);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.resolve(lmTypeWordPath(t.id)));
  });

  r.put('/lm-types/:typeId/word', express.raw({ type: () => true, limit: 15 * 1024 * 1024 }), async (req, res) => {
    if (adminOnly(req, res)) return;
    if (!isWord(req.body)) return res.status(400).json({ error: 'Fichier refusé : déposez un document Word (.docx).' });
    try {
      saveLmTypeWord(req.params.typeId, req.body as Buffer);
      console.log(`[documents] fichier Word du type ${req.params.typeId} remplacé par ${req.user!.login}`);
      res.json({ ok: true, controle: await controleTaches(req.params.typeId) });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  /**
   * Contrôle du lien entre le fichier Word d'un type et sa répartition de base : tâches trouvées dans le
   * tableau, champs de fusion présents, réglages de base qui ne correspondent plus à aucune tâche.
   */
  async function controleTaches(typeId: string) {
    const t = getLmType(typeId);
    if (!t) return null;
    const tasks = await getLmTasks(lmTypeWordPath(t.id));
    const keys = new Set(tasks.map((x) => x.key));
    const orphelins = Object.keys(t.taches || {}).filter((k) => !keys.has(k));
    return { taches: tasks.length, reglagesBase: Object.keys(t.taches || {}).length, orphelins };
  }

  r.get('/lm-types/:typeId/controle', async (req, res) => {
    try {
      const c = await controleTaches(req.params.typeId);
      if (!c) return res.status(404).json({ error: 'Type inconnu' });
      res.json(c);
    } catch (e) {
      res.status(500).json({ error: 'Tableau de répartition illisible dans ce fichier Word.' });
    }
  });

  /** Tâches du tableau de répartition lues dans le fichier Word du type (et répartition de base du type). */
  r.get('/lm-tasks', async (req, res) => {
    const t = getLmType(String(req.query.type || 'standard')) || listLmTypes()[0];
    try {
      res.json({ type: t.id, tasks: await getLmTasks(lmTypeWordPath(t.id)), base: t.taches });
    } catch (e) {
      console.error('[documents] lecture du tableau de répartition impossible', e);
      res.status(500).json({ error: 'Tableau de répartition illisible dans le modèle.' });
    }
  });

  /** Fiche d'acceptation du cabinet (Excel) remplie avec les réponses de l'expert, rangée dans la GED. */
  r.post('/:clientId/acceptation', async (req, res) => {
    const { clientId } = req.params;
    if (!/^\d{1,15}$/.test(clientId)) return res.status(400).json({ error: 'Client invalide' });
    if (!requireDossierAccess(req, res, clientId)) return;
    const a = req.body?.acceptation;
    if (!a || typeof a !== 'object' || typeof a.reponses !== 'object') return res.status(400).json({ error: 'Fiche manquante' });
    const reponses: Record<string, string> = {};
    for (const [k, v] of Object.entries(a.reponses || {})) if (/^[a-z_]{1,40}$/.test(k) && typeof v === 'string' && v.length < 10) reponses[k] = v;
    try {
      const client = String(req.body?.client || '').slice(0, 150);
      const buffer = await fillAcceptation(
        { reponses, decision: String(a.decision || ''), commentaire: String(a.commentaire || ''), decideePar: String(a.decideePar || '').slice(0, 80), decideeAt: a.decideeAt },
        String(req.body?.cabinet || 'SAS Q3 EXPERTISE').slice(0, 120),
        client,
      );
      const fileName = sanitizeFileName(`Fiche d'acceptation - ${client || 'client'} - ${new Date().toISOString().slice(0, 10)}.xlsx`);
      saveFile(clientId, '0_A', fileName, buffer, req.user!.login, 'Fiche d’acceptation remplie dans le CRM');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
      res.setHeader('X-File-Name', encodeURIComponent(fileName));
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (e) {
      console.error('[documents] fiche d’acceptation impossible', e);
      res.status(500).json({ error: 'Fiche d’acceptation impossible à générer.' });
    }
  });

  /** Parties trouvées dans le fichier Word de la lettre de mission (titres « Annexe N : … »). */
  r.get('/lm-parts', async (req, res) => {
    const t = getLmType(String(req.query.type || 'standard')) || listLmTypes()[0];
    try {
      const zip = await JSZip.loadAsync(fs.readFileSync(lmTypeWordPath(t.id)), { createFolders: false });
      const found = detectParts(await zip.file('word/document.xml')!.async('string'));
      res.json({ type: t.id, parts: LM_PART_IDS.map((id) => ({ id, label: LM_PARTS[id], present: found.includes(id) })) });
    } catch {
      res.status(500).json({ error: 'Fichier Word de la lettre de mission illisible.' });
    }
  });

  r.get('/pdf-status', (_req, res) => res.json({ available: Boolean(sofficePath()) }));

  r.get('/templates', (_req, res) => {
    res.json(Object.entries(WORD_TEMPLATES).map(([id, label]) => ({ id, label, custom: hasCustomTemplate(id as any) })));
  });

  /** Remplace un modèle Word (administrateurs). */
  r.put('/templates/:id', express.raw({ type: () => true, limit: 15 * 1024 * 1024 }), (req, res) => {
    if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    if (!isTemplateId(req.params.id)) return res.status(404).json({ error: 'Modèle inconnu' });
    const buf = req.body as Buffer;
    // Un .docx est une archive ZIP contenant word/document.xml
    if (!Buffer.isBuffer(buf) || buf.subarray(0, 2).toString('latin1') !== 'PK' || !buf.includes(Buffer.from('word/document.xml'))) {
      return res.status(400).json({ error: 'Fichier refusé : déposez un document Word (.docx).' });
    }
    saveCustomTemplate(req.params.id, buf);
    console.log(`[documents] modèle ${req.params.id} remplacé par ${req.user!.login}`);
    res.json({ ok: true });
  });

  r.delete('/templates/:id', (req, res) => {
    if (req.user!.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    if (!isTemplateId(req.params.id)) return res.status(404).json({ error: 'Modèle inconnu' });
    removeCustomTemplate(req.params.id);
    res.json({ ok: true });
  });

  /**
   * Génère le document rempli, le range dans « A - Définition, organisation et suivi de la mission »
   * du dossier client et le renvoie au navigateur.
   */
  r.post('/:clientId/:templateId', async (req, res) => {
    const { clientId, templateId } = req.params;
    if (!/^\d{1,15}$/.test(clientId)) return res.status(400).json({ error: 'Client invalide' });
    if (!isTemplateId(templateId)) return res.status(404).json({ error: 'Modèle inconnu' });
    if (!requireDossierAccess(req, res, clientId)) return;
    const raw = req.body?.values;
    if (!raw || typeof raw !== 'object') return res.status(400).json({ error: 'Valeurs manquantes' });
    let values: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (/^[A-Z0-9_]{1,60}$/.test(k) && (typeof v === 'string' || typeof v === 'number')) values[k] = String(v).slice(0, 2000);
    }
    // RIB réel (déchiffré côté serveur uniquement) pour la lettre de mission et le mandat SEPA
    values = withRealRib(clientId, values);
    const asPdf = req.query.format === 'pdf';
    // Aperçu : le PDF est renvoyé sans être rangé dans la GED
    const preview = req.query.preview === '1';
    try {
      const lm = resolveLmDocument(templateId, req.body?.lmType, req.body?.taches);
      // Parties de la lettre de mission (ex. mandat INPI seul) : vide = document complet
      const parts = templateId === 'lettre-de-mission' ? parseParts(req.body?.parties) : [];
      values = partsValues(parts, values);
      const { buffer, missing } = await fillTemplate(templateId, values, lm.taches, lm.file, { parts, pdf: asPdf });
      const date = new Date().toISOString().slice(0, 10);
      const base = `${partsLabel(parts) || WORD_TEMPLATES[templateId]} - ${[values.FORME, values.RAISON_SOCIALE].filter(Boolean).join(' ') || 'client'} - ${date}`;
      const out = asPdf ? await docxToPdf(buffer) : buffer;
      const fileName = sanitizeFileName(`${base}.${asPdf ? 'pdf' : 'docx'}`);
      // Contrat social → GED Q3 Social ; documents comptables → GED Q3 Expertise (dossier permanent A)
      const folder = templateId === 'contrat-social' ? 'S_CONTRAT' : '0_A';
      if (!preview) saveFile(clientId, folder, fileName, out, req.user!.login, 'Généré depuis le modèle du cabinet');
      audit({ login: req.user!.login, action: preview ? 'document.apercu' : 'document.generation', dossier: clientId, detail: fileName });
      res.setHeader('Content-Type', asPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `${preview ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fileName)}`);
      res.setHeader('X-Missing-Fields', missing.join(','));
      res.setHeader('X-File-Name', encodeURIComponent(fileName));
      res.setHeader('X-Folder', folder);
      res.setHeader('Cache-Control', 'no-store');
      res.send(out);
    } catch (e: any) {
      console.error('[documents] génération impossible', e);
      res.status(500).json({ error: /LibreOffice|PDF/.test(e?.message || '') ? e.message : 'Génération du document impossible.' });
    }
  });

  return r;
}
