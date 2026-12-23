import { config } from './config';
import fs from 'fs';
import path from 'path';
import express, { Router } from 'express';
import * as XLSX from 'xlsx';
import { getEntryValue, setEntry } from './store';
import { toBddRow } from '../frontend/utils/excelExport';
import { missingForBdd } from '../frontend/utils/bddRules';
import { canSee, decryptDossier, maskDossier } from './access';
import { fullDossier, getDossiers, requireDossierAccess } from './dossiers';
import { cachedDepots, depotsComptes } from './depotsComptes';
import { audit } from './audit';
import { buildLmValues, buildSocialValues, fixerStructureEspace, structuresOf } from '../frontend/utils/lmValues';
import type { ProspectClient } from '../frontend/types';

/**
 * Entrée d'un prospect dans la base clients, exécutée par le serveur (et non par le navigateur) :
 * contrôle des informations, numéro de dossier unique, protection contre les doubles clics et les doublons,
 * écriture confirmée dans la base, puis, si configuré, ajout de la ligne dans le classeur Excel du NAS.
 */

const PROSPECTS_KEY = 'q3_prospects_crm_v8';
const COMPTA_BASE = 1042;

/** Une seule intégration à la fois : les numéros ne peuvent pas être attribués deux fois. */
let queue: Promise<unknown> = Promise.resolve();
const serialize = <T>(fn: () => Promise<T> | T): Promise<T> => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
};

// Chaque espace ne gère que sa structure : un dossier de l'espace paie est un dossier paie, quoi qu'il contienne
fixerStructureEspace(config.structure);

/** Ajoute ou met à jour la ligne du client dans le classeur Excel du NAS (BDD_EXCEL_PATH, ou BDD_EXCEL_PATH_SOCIAL pour la paie). */
function writeExcelRow(p: ProspectClient, social = false): { ok: boolean; detail: string } | null {
  const file = social ? process.env.BDD_EXCEL_PATH_SOCIAL : process.env.BDD_EXCEL_PATH;
  if (!file) return null;
  if (/\.xlsm$/i.test(file)) {
    return { ok: false, detail: 'Le CRM n’écrit pas dans un classeur à macros (.xlsm) pour ne pas l’abîmer : indiquez un fichier .xlsx dédié.' };
  }
  try {
    const exists = fs.existsSync(file);
    const wb = exists ? XLSX.read(fs.readFileSync(file)) : XLSX.utils.book_new();
    // Même nom de feuille que BDD.xlsm (« BDD »), utilisée par la requête du publipostage : SELECT * FROM `BDD$`
    const sheetName = wb.SheetNames.includes('BDD') ? 'BDD' : wb.SheetNames[0] || 'BDD';
    const rows: Record<string, unknown>[] = wb.Sheets[sheetName] ? XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' }) : [];
    // Colonnes nommées exactement comme les champs de fusion des lettres de mission (RAISON_SOCIALE, SIEGE_SOCIALE,
    // TTC__MOIS…) : le classeur peut servir de source au publipostage Word, même sans le CRM
    let team: any[] = [];
    try {
      team = JSON.parse(getEntryValue('q3_team_collaborateurs_v1') || '[]');
    } catch {
      team = [];
    }
    let socialEmail: string | undefined;
    try {
      socialEmail = JSON.parse(getEntryValue('q3_advanced_cabinet_settings_v1') || '{}').socialEmail || undefined;
    } catch {
      socialEmail = undefined;
    }
    // Base sociale : colonnes = champs du contrat Q3 Social ; base compta : colonnes = champs de la lettre de mission
    const row: Record<string, unknown> = social
      ? { 'N° CLIENT': p.numClientSocial || '', ...buildSocialValues(p, team, socialEmail) }
      : { ...toBddRow(p), ...buildLmValues(p, team) };
    const key = social ? p.numClientSocial : p.numClient;
    const i = rows.findIndex((r) => String(r['N° CLIENT']) === String(key));
    if (i >= 0) rows[i] = { ...rows[i], ...row };
    else rows.push(row);
    const ws = XLSX.utils.json_to_sheet(rows);
    if (wb.Sheets[sheetName]) wb.Sheets[sheetName] = ws;
    else XLSX.utils.book_append_sheet(wb, ws, sheetName);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
    fs.renameSync(tmp, file);
    return { ok: true, detail: `Ligne ${i >= 0 ? 'mise à jour' : 'ajoutée'} dans ${path.basename(file)}` };
  } catch (e: any) {
    console.error('[clients] écriture Excel impossible', e);
    return { ok: false, detail: e?.code === 'EBUSY' ? 'Classeur Excel ouvert par un collègue : réessayez après sa fermeture.' : `Écriture Excel impossible (${e?.code || 'erreur'}).` };
  }
}

export function clientsRouter(): Router {
  const r = express.Router();

  r.get('/excel-status', (_req, res) => {
    const file = process.env.BDD_EXCEL_PATH;
    const social = process.env.BDD_EXCEL_PATH_SOCIAL;
    res.json({
      configured: Boolean(file),
      file: file ? path.basename(file) : null,
      social: { configured: Boolean(social), file: social ? path.basename(social) : null },
    });
  });

  /** Affichage du RIB complet : réservé aux personnes ayant droit sur le dossier, chaque affichage est journalisé. */
  r.post('/:id/rib/reveal', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) return res.status(400).json({ error: 'Dossier invalide' });
    if (!requireDossierAccess(req, res, id)) return;
    const p = fullDossier(id);
    audit({ login: req.user!.login, action: 'rib.affichage', dossier: id, detail: p?.raisonSociale || '', ip: req.ip });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ iban: p?.iban || '', bic: p?.codeBic || '' });
  });

  /** Dépôts des comptes annuels (BODACC) du dossier ; ?refresh=1 force une nouvelle interrogation. */
  r.get('/:id/depots-comptes', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) return res.status(400).json({ error: 'Dossier invalide' });
    if (!requireDossierAccess(req, res, id)) return;
    const p = fullDossier(id);
    if (!p) return res.status(404).json({ error: 'Dossier introuvable.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json(await depotsComptes(p as any, req.query.refresh === "1"));
  });

  /** Derniers résultats connus pour tous les dossiers visibles (contrôle documentaire), sans nouvel appel. */
  r.get('/depots-comptes', (req, res) => {
    const out: Record<string, unknown> = {};
    for (const p of getDossiers()) if (canSee(req.user!, p)) out[p.id] = cachedDepots(p as any);
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  });

  r.post('/:id/integrate', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) return res.status(400).json({ error: 'Dossier invalide' });
    if (!requireDossierAccess(req, res, id)) return;
    try {
      const result = await serialize(() => {
        const list: ProspectClient[] = JSON.parse(getEntryValue(PROSPECTS_KEY) || '[]');
        const idx = list.findIndex((p) => p.id === id);
        if (idx < 0) return { status: 404, body: { error: 'Fiche introuvable sur le serveur : elle n’a peut-être pas encore été enregistrée. Réessayez dans quelques secondes.' } };
        const p = list[idx];
        const missing = missingForBdd(p);
        if (missing.length) return { status: 422, body: { error: 'Informations obligatoires manquantes', missing } };

        // Doublon : même SIREN déjà présent en base sous un autre dossier
        const siren = String(p.siren || '').replace(/\s/g, '');
        const dup = siren && list.find((o) => o.id !== id && o.onboarding?.bddAt && String(o.siren || '').replace(/\s/g, '') === siren);
        if (dup) {
          return {
            status: 409,
            body: canSee(req.user!, dup)
              ? { error: `Ce SIREN est déjà en base : dossier N° ${dup.numClient ?? dup.numClientSocial} — ${dup.raisonSociale}.`, duplicateId: dup.id }
              : { error: 'Ce SIREN est déjà en base sous un autre dossier (non attribué) : voyez avec l’expert-comptable.' },
          };
        }

        const st = structuresOf(p);
        const already = Boolean(p.onboarding?.bddAt);
        const nextCompta = list.reduce((m, o) => Math.max(m, o.numClient || 0), COMPTA_BASE) + 1;
        const nextSocial = list.reduce((m, o) => Math.max(m, o.numClientSocial || 0), 0) + 1;
        const now = new Date();
        const updated: ProspectClient = {
          ...p,
          brouillon: false,
          // Double clic / seconde validation : les numéros déjà attribués sont conservés
          numClient: st.compta ? p.numClient || nextCompta : p.numClient,
          numClientSocial: st.social ? p.numClientSocial || nextSocial : p.numClientSocial,
          onboarding: { ...(p.onboarding || {}), bddAt: p.onboarding?.bddAt || now.toISOString() },
          historique: already
            ? p.historique
            : [...(p.historique || []), { at: now.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }), msg: `Entrée en base clients par ${req.user!.login}` }],
        };
        list[idx] = updated;
        const rev = setEntry(PROSPECTS_KEY, JSON.stringify(list), req.user!.login);
        // Relecture : on ne confirme que ce qui est effectivement enregistré
        const saved: ProspectClient | undefined = JSON.parse(getEntryValue(PROSPECTS_KEY) || '[]').find((o: ProspectClient) => o.id === id);
        if (!saved?.onboarding?.bddAt) return { status: 500, body: { error: 'Enregistrement non confirmé par la base.' } };
        const st2 = structuresOf(saved);
        const clear = decryptDossier(saved as any) as ProspectClient; // RIB réel pour le classeur (source du publipostage)
        const parts = [st2.compta ? writeExcelRow(clear) : null, st2.social ? writeExcelRow(clear, true) : null].filter(Boolean) as { ok: boolean; detail: string }[];
        const excel = parts.length ? { ok: parts.every((x) => x.ok), detail: parts.map((x) => x.detail).join(' · ') } : null;
        console.log(`[clients] ${already ? 'mise à jour' : 'entrée'} en base : ${saved.numClient ?? ''}/${saved.numClientSocial ?? ''} ${saved.raisonSociale} (${req.user!.login})`);
        audit({ login: req.user!.login, action: 'dossier.entree_base', dossier: id, detail: `${saved.numClient ?? ''}/${saved.numClientSocial ?? ''} ${saved.raisonSociale}` });
        return { status: 200, body: { ok: true, already, rev, prospect: maskDossier(saved as any), excel } };
      });
      res.status(result.status).json(result.body);
    } catch (e) {
      console.error('[clients] intégration impossible', e);
      res.status(500).json({ error: 'Erreur du serveur pendant l’enregistrement.' });
    }
  });

  return r;
}
