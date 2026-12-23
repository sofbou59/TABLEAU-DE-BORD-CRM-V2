import { Entite, entiteOf, keyFor } from './entite';
import express, { Router } from 'express';
import { AgoData, blocsAgo, blocsDc, buildWord, controlesAgo } from './agoDocs';
import { audit } from './audit';
import { decrypt, encrypt } from './crypto';
import { requireDossierAccess } from './dossiers';
import { sanitizeFileName, saveFile } from './files';
import { docxToPdf } from './pdf';
import { getServerSettings, saveServerSettings } from './serverSettings';

/**
 * Assemblées générales d'approbation des comptes : génération du PV et de la déclaration de confidentialité
 * (Word aux styles du cabinet, ou aperçu PDF), rangement dans la GED (dossier permanent › G - Juridique).
 * Dépôt au guichet unique de l'INPI : identifiants du compte INPI chiffrés côté serveur et test de connexion réel
 * (API RNE de l'INPI, connexion « api/sso/login », comme dans le classeur INPI du cabinet).
 */

const str = (v: unknown, max = 300) => String(v ?? '').slice(0, max);
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const iso = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : new Date().toISOString().slice(0, 10));

function nettoyer(raw: any): AgoData {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    raisonSociale: str(r.raisonSociale, 200),
    forme: str(r.forme, 40),
    capital: num(r.capital),
    siege: str(r.siege),
    cpVille: str(r.cpVille),
    rcs: str(r.rcs, 120),
    exerciceClos: iso(r.exerciceClos),
    premierExercice: Boolean(r.premierExercice),
    dateAg: iso(r.dateAg),
    heureAg: /^\d{1,2}:\d{2}$/.test(String(r.heureAg)) ? String(r.heureAg) : '10:00',
    lieuAg: str(r.lieuAg),
    dirigeantNom: str(r.dirigeantNom, 120),
    dirigeantCiv: r.dirigeantCiv === 'Mme' ? 'Mme' : 'M.',
    associes: (Array.isArray(r.associes) ? r.associes : []).slice(0, 50).map((a: any) => ({
      nom: str(a?.nom, 150),
      type: a?.type === 'morale' ? 'morale' : 'physique',
      representant: str(a?.representant, 150),
      titres: Math.max(0, Math.round(num(a?.titres))),
    })),
    resultat: num(r.resultat),
    reportANouveauAnterieur: num(r.reportANouveauAnterieur),
    autresReserves: num(r.autresReserves),
    dotationReserveLegale: Math.max(0, num(r.dotationReserveLegale)),
    dividendes: Math.max(0, num(r.dividendes)),
    soldeVers: r.soldeVers === 'autres_reserves' ? 'autres_reserves' : 'report_a_nouveau',
    datePaiementDividendes: iso(r.datePaiementDividendes),
    dividendesAnterieurs: (Array.isArray(r.dividendesAnterieurs) ? r.dividendesAnterieurs : []).slice(0, 3).map((x: any) => ({ exercice: iso(x?.exercice), montant: Math.max(0, num(x?.montant)), eligibleAbattement: Boolean(x?.eligibleAbattement) })),
    depensesSomptuaires: Math.max(0, num(r.depensesSomptuaires)),
    conventions: (Array.isArray(r.conventions) ? r.conventions : []).map((c: unknown) => str(c, 400)).filter((c: string) => c.trim()).slice(0, 20),
    vote: r.vote === 'majorite' ? 'majorite' : 'unanimite',
    villeSignature: str(r.villeSignature, 80),
    confidentialite: r.confidentialite === 'micro' || r.confidentialite === 'petite' ? r.confidentialite : 'aucune',
  };
}

// ─── Compte INPI (guichet unique) ───────────────────────────────────────────
const INPI_BASE = 'https://registre-national-entreprises.inpi.fr';
const inpi = (e: Entite = 'compta') => ((getServerSettings() as any)[keyFor('inpi', e)] || {}) as { login?: string; passwordEnc?: string };

export function agoRouter(): Router {
  const r = express.Router();

  r.post('/:clientId/controles', (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.clientId)) return res.status(400).json({ error: 'Dossier invalide' });
    if (!requireDossierAccess(req, res, req.params.clientId)) return;
    res.json({ alertes: controlesAgo(nettoyer(req.body?.data)) });
  });

  /** Génère le PV (ago) ou la déclaration de confidentialité (dc) ; ?format=pdf pour l'aperçu ; save=true range dans la GED. */
  r.post('/:clientId/generer', async (req, res) => {
    const { clientId } = req.params;
    if (!/^\d{1,15}$/.test(clientId)) return res.status(400).json({ error: 'Dossier invalide' });
    if (!requireDossierAccess(req, res, clientId)) return;
    const kind = req.body?.document === 'dc' ? 'dc' : 'ago';
    const data = nettoyer(req.body?.data);
    if (kind === 'dc' && data.confidentialite === 'aucune') return res.status(400).json({ error: 'Aucune confidentialité demandée.' });
    if (!data.raisonSociale || !data.associes.length) return res.status(400).json({ error: 'Raison sociale et associés obligatoires.' });
    try {
      const docx = await buildWord(kind, kind === 'ago' ? blocsAgo(data) : blocsDc(data));
      const pdf = req.query.format === 'pdf';
      const out = pdf ? await docxToPdf(docx) : docx;
      const base = kind === 'ago' ? `PV AGO exercice clos le ${data.exerciceClos}` : `Déclaration de confidentialité ${data.confidentialite === 'micro' ? '(micro)' : '(petite entreprise)'} exercice ${data.exerciceClos}`;
      const fileName = sanitizeFileName(`${base} - ${data.raisonSociale}.${pdf ? 'pdf' : 'docx'}`);
      if (req.body?.save && !pdf) {
        saveFile(clientId, '0_G', fileName, out, req.user!.login, 'Généré par l’assistant AGO (à relire)');
        audit({ login: req.user!.login, action: 'document.generation', dossier: clientId, detail: fileName });
      }
      res.setHeader('Content-Type', pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `${pdf ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fileName)}`);
      res.setHeader('X-File-Name', encodeURIComponent(fileName));
      res.send(out);
    } catch (e: any) {
      console.error('[ago] génération impossible', e);
      res.status(500).json({ error: `Génération impossible : ${e?.message || 'erreur'}` });
    }
  });

  // Paramètres INPI (administrateurs)
  r.get('/inpi/settings', (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    const s = inpi(entiteOf(req.query.entite));
    res.json({ login: s.login || '', passwordSet: Boolean(s.passwordEnc) });
  });
  r.put('/inpi/settings', (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    const e = entiteOf(req.query.entite);
    const s = { ...inpi(e) };
    if (typeof req.body?.login === 'string') s.login = req.body.login.trim().slice(0, 200);
    if (typeof req.body?.password === 'string') {
      if (req.body.password) s.passwordEnc = encrypt(req.body.password);
      else delete s.passwordEnc;
    }
    saveServerSettings({ ...getServerSettings(), [keyFor('inpi', e)]: s } as any);
    audit({ login: req.user!.login, action: 'parametres.inpi', detail: typeof req.body?.password === 'string' ? 'mot de passe INPI modifié' : 'identifiant INPI' });
    res.json({ login: s.login || '', passwordSet: Boolean(s.passwordEnc) });
  });
  /** Test réel : connexion au compte INPI (le jeton obtenu n'est ni conservé ni renvoyé). */
  r.post('/inpi/test', async (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs.' });
    const s = inpi(entiteOf(req.query.entite));
    if (!s.login || !s.passwordEnc) return res.json({ ok: false, detail: 'Renseignez l’identifiant et le mot de passe du compte INPI.' });
    try {
      const r2 = await fetch(`${INPI_BASE}/api/sso/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: s.login, password: decrypt(s.passwordEnc) }),
        signal: AbortSignal.timeout(20_000),
      });
      const d: any = await r2.json().catch(() => ({}));
      if (r2.ok && d?.token) return res.json({ ok: true, detail: 'Connexion au compte INPI réussie.' });
      res.json({ ok: false, detail: r2.status === 401 || r2.status === 403 ? 'Identifiants INPI refusés.' : `L’INPI a répondu ${r2.status}.` });
    } catch (e: any) {
      res.json({ ok: false, detail: e?.name === 'TimeoutError' ? 'L’INPI ne répond pas.' : 'INPI injoignable depuis le serveur.' });
    }
  });

  return r;
}
