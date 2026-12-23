import fs from 'fs';
import path from 'path';
import express, { Router } from 'express';
import { entiteOf } from './entite';
import { createPennylaneCompany, isPennylaneApiConfigured } from './pennylane';
import { findDossier, requireDossierAccess } from './dossiers';
import { audit } from './audit';
import { accesFileName, buildAccesWorkbook, placeAccesWorkbook } from './accesTemplate';

/**
 * Créations automatiques après signature de la lettre de mission :
 * - dossier GED sur le NAS du cabinet (« N° DE DOSSIER - NOM SOCIÉTÉ ») si le NAS est monté sur le serveur ;
 * - dossier Pennylane via un flux d'automatisation (Power Automate, Make…) dont l'URL reste sur le serveur.
 *
 * Variables d'environnement :
 *   NAS_ROOT                 dossier racine des clients comptables sur le NAS (ex. /mnt/nas/Dossiers_Clients)
 *   NAS_ROOT_SOCIAL          dossier racine des clients de la structure paie (Q3 Social)
 *   PENNYLANE_WEBHOOK_URL    URL du flux qui crée le dossier dans Pennylane
 */

const COMPTA_TREE = [
  '0 - Dossier permanent/A - Définition, organisation et suivi de la mission',
  '0 - Dossier permanent/B - Connaissance générale de l’entité',
  '0 - Dossier permanent/C - Organisation comptable',
  '0 - Dossier permanent/D - Documents comptables',
  '0 - Dossier permanent/E - Fiscal',
  '0 - Dossier permanent/F - Social',
  '0 - Dossier permanent/G - Juridique',
  '0 - Dossier permanent/H - Gestion',
  '1 - Dossier général annuel',
  '2 - Dossier de contrôle annuel',
];

/** Arborescence paie du cabinet (modèle « 2017-000-DOSSIER TYPE » du NAS Q3 Social) */
export const SOCIAL_TREE = [
  '0-Dossier général annuel (DGA)',
  'A-Urssaf - Pole Emploi',
  'B-Caisse de retraite Salarié - Cadre',
  'C-Organismes de Prévoyances',
  'D-Caisse de congés payés',
  'E-Médecine du travail',
  'F-Mutuelle collective salariés',
  'G-Taxe sur les salaires',
  "H-Taxe d'apprentissage",
  'I-Formation professionnelle continue',
  'J-Salariés',
];

/** Nom de dossier sûr : pas de séparateur de chemin ni de caractère interdit Windows. */
export const safeFolderName = (v: string) =>
  String(v || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120);

export function onboardingRouter(): Router {
  const r = express.Router();

  r.get('/capabilities', (_req, res) => {
    res.json({
      nas: Boolean(process.env.NAS_ROOT),
      nasSocial: Boolean(process.env.NAS_ROOT_SOCIAL),
      pennylane: Boolean(process.env.PENNYLANE_WEBHOOK_URL) || isPennylaneApiConfigured(),
      pennylaneSocial: isPennylaneApiConfigured('social'),
    });
  });

  /** Test réel de l'accès du serveur au NAS et à la BDD Excel d'une structure (lecture / écriture). */
  r.get('/test-nas', (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    const social = req.query.structure === 'social';
    const root = social ? process.env.NAS_ROOT_SOCIAL : process.env.NAS_ROOT;
    const bdd = social ? process.env.BDD_EXCEL_PATH_SOCIAL : process.env.BDD_EXCEL_PATH;
    const out: { nas: { ok: boolean; detail: string }; bdd: { ok: boolean; detail: string } } = {
      nas: { ok: false, detail: `Non relié : variable ${social ? 'NAS_ROOT_SOCIAL' : 'NAS_ROOT'} absente du .env du serveur.` },
      bdd: { ok: false, detail: `Non reliée : variable ${social ? 'BDD_EXCEL_PATH_SOCIAL' : 'BDD_EXCEL_PATH'} absente du .env du serveur.` },
    };
    if (root) {
      try {
        if (!fs.statSync(root).isDirectory()) throw Object.assign(new Error(), { code: 'ENOTDIR' });
        const probe = path.join(root, `.test-crm-${Date.now()}`);
        fs.writeFileSync(probe, 'test');
        fs.rmSync(probe, { force: true });
        const n = fs.readdirSync(root).filter((d) => !d.startsWith('.')).length;
        out.nas = { ok: true, detail: `Accès en lecture et écriture vérifié (${n} dossier(s) client présents).` };
      } catch (e: any) {
        out.nas = { ok: false, detail: `Accès impossible au dossier du NAS (${e.code || 'erreur'}) : vérifiez le montage du NAS sur le serveur et les droits.` };
      }
    }
    if (bdd) {
      try {
        const st = fs.statSync(bdd);
        fs.accessSync(bdd, fs.constants.R_OK);
        out.bdd = { ok: true, detail: `${path.basename(bdd)} lisible (modifié le ${st.mtime.toLocaleString('fr-FR')}).` };
      } catch (e: any) {
        out.bdd = { ok: false, detail: e.code === 'ENOENT' ? `${path.basename(bdd)} introuvable : il sera créé à la première entrée en base.` : `Lecture impossible (${e.code || 'erreur'}).` };
      }
    }
    res.json(out);
  });

  r.post('/ged', async (req, res) => {
    if (!requireDossierAccess(req, res, req.body?.clientId)) return;
    const structure = req.body?.structure === 'social' ? 'social' : 'compta';
    const root = structure === 'social' ? process.env.NAS_ROOT_SOCIAL : process.env.NAS_ROOT;
    if (!root) {
      return res.json({
        ok: false,
        detail: `NAS non relié au serveur (variable ${structure === 'social' ? 'NAS_ROOT_SOCIAL' : 'NAS_ROOT'} absente).`,
      });
    }
    const name = safeFolderName(req.body?.folderName);
    if (!/^\d{1,8} - \S/.test(name)) return res.status(400).json({ ok: false, detail: 'Nom de dossier invalide.' });
    const base = path.resolve(root);
    const target = path.resolve(base, name);
    if (path.dirname(target) !== base) return res.status(400).json({ ok: false, detail: 'Nom de dossier invalide.' });
    try {
      const existed = fs.existsSync(target);
      for (const sub of structure === 'social' ? SOCIAL_TREE : COMPTA_TREE) {
        fs.mkdirSync(path.join(target, sub), { recursive: true });
      }
      console.log(`[onboarding] dossier GED ${existed ? 'complété' : 'créé'} : ${target} (${req.user!.login})`);
      // Classeur des accès du client (mots de passe hors CRM), déposé à la racine du dossier comptable
      let acces = '';
      if (structure === 'compta') {
        try {
          const a = await placeAccesWorkbook(target, name);
          acces = a.created ? ` — fichier « ${accesFileName(name)} » déposé` : ` — fichier « ${accesFileName(name)} » déjà présent`;
        } catch (e: any) {
          acces = ` — fichier des accès non déposé (${e.code || 'erreur'})`;
        }
      }
      res.json({ ok: true, detail: `${existed ? 'Dossier déjà présent, complété' : 'Dossier créé'} : ${name}${acces}` });
    } catch (e: any) {
      console.error('[onboarding] création NAS impossible', e);
      res.json({ ok: false, detail: `Création impossible sur le NAS (${e.code || 'erreur'}).` });
    }
  });

  /** Modèle vierge des accès à télécharger (« N° - SOCIÉTÉ - Accès.xlsx » si le nom du dossier est fourni). */
  r.get('/acces-modele', async (req, res) => {
    const name = safeFolderName(String(req.query.dossier || ''));
    try {
      const buf = await buildAccesWorkbook(name || undefined);
      const file = name ? accesFileName(name) : 'Modele-Acces-Client.xlsx';
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="acces.xlsx"; filename*=UTF-8''${encodeURIComponent(file)}`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
    } catch {
      res.status(500).json({ error: 'Modèle introuvable.' });
    }
  });

  r.post('/pennylane', async (req, res) => {
    const c = req.body?.client || {};
    // Client test : jamais envoyé à Pennylane
    if (!requireDossierAccess(req, res, c.clientId)) return;
    if (findDossier(c.clientId)?.isTestClient) return res.json({ ok: false, detail: 'Client test : non envoyé à Pennylane.' });
    const e = entiteOf(req.body?.entite);
    if (e === 'social' && !isPennylaneApiConfigured('social')) return res.json({ ok: false, detail: 'API Pennylane Q3 Social non configurée (Paramètres › Connexions › Pennylane › Q3 Social).' });
    if (isPennylaneApiConfigured(e)) {
      const adr = String(c.adresse || '');
      const out = await createPennylaneCompany({
        NUM_DOSSIER: c.numeroDossier,
        NOM_DOSSIER: safeFolderName(c.nomDossier),
        RAISON_SOCIALE: String(c.raisonSociale || '').slice(0, 200),
        FORME: c.forme,
        SIREN: String(c.siren || '').replace(/\D/g, '').slice(0, 9),
        SIRET: String(c.siret || '').replace(/\D/g, '').slice(0, 14),
        ADRESSE: String(c.rue || adr).slice(0, 300),
        CODE_POSTAL: c.cp || '',
        VILLE: c.ville || '',
        DIRIGEANT: c.dirigeant,
        EMAIL: c.email,
        TELEPHONE: c.telephone,
        CLOTURE: c.clotureExercice,
        EXPERT_COMPTABLE: c.expertComptable,
        COLLABORATEUR: c.collaborateur,
      }, e);
      audit({ login: req.user!.login, action: 'pennylane.creation', dossier: c.clientId, detail: out.detail });
      return res.json(out);
    }
    const url = process.env.PENNYLANE_WEBHOOK_URL;
    if (!url) return res.json({ ok: false, detail: 'Pennylane non relié : renseignez l’API Groupe dans Paramètres › 3 (ou PENNYLANE_WEBHOOK_URL).' });
    const payload = {
      numeroDossier: String(c.numeroDossier || ''),
      nomDossier: safeFolderName(c.nomDossier),
      raisonSociale: String(c.raisonSociale || '').slice(0, 200),
      forme: String(c.forme || '').slice(0, 40),
      siren: String(c.siren || '').replace(/\D/g, '').slice(0, 9),
      siret: String(c.siret || '').replace(/\D/g, '').slice(0, 14),
      adresse: String(c.adresse || '').slice(0, 300),
      dirigeant: String(c.dirigeant || '').slice(0, 120),
      email: String(c.email || '').slice(0, 200),
      telephone: String(c.telephone || '').slice(0, 40),
      clotureExercice: String(c.clotureExercice || '').slice(0, 10),
      expertComptable: String(c.expertComptable || '').slice(0, 80),
      collaborateur: String(c.collaborateur || '').slice(0, 80),
      creePar: req.user!.login,
    };
    try {
      const r2 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000),
      });
      if (!r2.ok) return res.json({ ok: false, detail: `Le flux Pennylane a répondu ${r2.status}.` });
      console.log(`[onboarding] dossier Pennylane demandé pour ${payload.nomDossier} (${req.user!.login})`);
      res.json({ ok: true, detail: 'Création du dossier transmise à Pennylane.' });
    } catch (e: any) {
      res.json({ ok: false, detail: e?.name === 'TimeoutError' ? 'Flux Pennylane trop lent.' : 'Flux Pennylane injoignable.' });
    }
  });

  return r;
}
