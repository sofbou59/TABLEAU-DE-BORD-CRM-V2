import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { MISSIONS_CATALOG } from '../frontend/data/mockData';
import { missionsDepuisProduits } from '../frontend/utils/pennylaneProduits';
import type { MissionItem } from '../frontend/types';
import { getEntryValue, setEntry } from './store';
import express, { Router } from 'express';
import type { StoredUser } from './users';
import { audit } from './audit';
import { canSee, isAdmin, seesAll } from './access';
import { findDossier, getDossiers } from './dossiers';
import { jsonFile } from './jsonFile';
import { allTickets, createTicket, personnes, updateTicket } from './tickets';
import { Entite } from './entite';
import { config, entiteEspace } from './config';
import { createPennylaneInvoice, isFacturationConfigured } from './pennylane';

/**
 * Gestion des temps : chaque collaborateur saisit ce qu'il a fait sur un dossier (actes de paie Silae cochés :
 * bulletins, contrats, entrées / sorties… ou temps passé). La saisie part en ticket de validation à l'expert ;
 * une fois validée, la facture est créée dans le Pennylane du cabinet (si la facturation est configurée).
 */
export interface Prestation {
  id: string;
  libelle: string;
  pole: 'social' | 'presentation_comptes' | 'juridique' | 'conseil';
  unite: 'acte' | 'heure';
  prixHT: number;
  /** Code de l'article dans Pennylane ou Silae (facultatif) */
  code?: string;
  /** Identifiant du produit Pennylane (export « Produits » de Pennylane) */
  pennylaneId?: string;
  /** Travaux compris (repris de la description du produit Pennylane) */
  description?: string;
  actif: boolean;
}

const MISSIONS_KEY = 'q3_missions_crm_v8';
/** Pôles de l'espace : Q3 Expertise = comptable, juridique, conseil ; Q3 Social = social, juridique ; Consulting = conseil. */
export const polesEspace = (): Prestation['pole'][] =>
  config.structure === 'social' ? ['social', 'juridique'] : ['presentation_comptes', 'juridique', 'conseil'];

/** Produits Pennylane du cabinet livrés avec le site (backend/templates/pennylane-produits.xlsx). */
function produitsCabinet(): MissionItem[] {
  const wb = XLSX.read(fs.readFileSync(path.resolve('backend/templates/pennylane-produits.xlsx')), { type: 'buffer' });
  return missionsDepuisProduits(XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: '' }));
}
const grille = (): MissionItem[] => {
  try {
    return JSON.parse(getEntryValue(MISSIONS_KEY) || 'null') || MISSIONS_CATALOG;
  } catch {
    return MISSIONS_CATALOG;
  }
};

/**
 * Une seule liste : la grille des prestations (Paramètres › Grille des prestations). Au premier démarrage, elle reçoit
 * les produits Pennylane de son espace (prix déjà modifiés dans l'ancienne liste des temps repris), une seule fois.
 */
export function completerGrille() {
  const g = grille();
  if (g.some((m) => m.pennylaneId)) return;
  const anciens = jsonFile<Prestation[]>('prestations.json', () => []).read();
  const ajouts = produitsCabinet()
    .filter((m) => polesEspace().includes(m.pole as Prestation['pole']) && !g.some((x) => x.id === m.id))
    .map((m) => ({ ...m, priceAnnualHT: anciens.find((a) => a.id === m.id)?.prixHT ?? m.priceAnnualHT }));
  setEntry(MISSIONS_KEY, JSON.stringify([...g, ...ajouts]), 'systeme');
  console.log(`[prestations] ${ajouts.length} produits Pennylane ajoutés à la grille des prestations`);
}

/** Prestations saisissables dans les temps : celles de la grille facturées à l'unité (acte / heure), pôles de l'espace. */
export const prestations = (): Prestation[] =>
  grille()
    .filter((m) => m.unite && polesEspace().includes((m.pole || m.category) as Prestation['pole']))
    .map((m) => ({ id: m.id, libelle: m.label, pole: m.pole as Prestation['pole'], unite: m.unite!, prixHT: m.priceAnnualHT, code: m.code || undefined, pennylaneId: m.pennylaneId, description: m.description, actif: true }));

export type TempsStatut = 'saisi' | 'a_valider' | 'valide' | 'refuse' | 'facture';
export interface Temps {
  id: string;
  dossierId: number;
  dossierNom: string;
  profileId: string;
  date: string;
  prestationId: string;
  libelle: string;
  unite: 'acte' | 'heure';
  quantite: number;
  prixHT: number;
  commentaire?: string;
  statut: TempsStatut;
  creeLe: string;
  ticketId?: string;
  validePar?: string;
  valideLe?: string;
  motifRefus?: string;
  factureRef?: string;
  factureLe?: string;
  factureErreur?: string;
}

const tempsStore = jsonFile<Temps[]>('temps.json', () => []);
/** Remise à zéro de la base : plus aucun temps saisi (les prestations sont conservées). */
export const viderTemps = () => tempsStore.write([]);
// Fonctions (et non constantes) : utilisées dès le chargement, par les prestations par défaut
function clean(v: unknown, max: number) {
  return String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}

const canSeeTemps = (u: StoredUser, t: Temps) => t.profileId === u.profileId || seesAll(u) || canSee(u, findDossier(t.dossierId));
const canValidate = (u: StoredUser, t: Temps) => {
  if (isAdmin(u)) return true;
  const tk = t.ticketId ? allTickets().find((x) => x.id === t.ticketId) : undefined;
  return Boolean(tk && tk.assigneA === u.profileId);
};

function saveTemps(list: Temps[]) {
  tempsStore.write(list);
}

/** Factures (une par dossier) des temps validés ; chaque ligne garde le statut réel renvoyé par Pennylane. */
export async function facturer(by: StoredUser, ids: string[]): Promise<{ dossier: string; ok: boolean; detail: string }[]> {
  const list = tempsStore.read();
  const todo = list.filter((t) => ids.includes(t.id) && t.statut === 'valide');
  // Une facture par dossier et par structure : prestations du pôle social facturées par Q3 Social
  const prests = prestations();
  // Un espace = une structure : toutes ses factures partent de son compte Pennylane
  const entiteDe = (_t: Temps): Entite => entiteEspace();
  const groupes = new Map<string, Temps[]>();
  for (const t of todo) {
    const k = `${t.dossierId}|${entiteDe(t)}`;
    groupes.set(k, [...(groupes.get(k) || []), t]);
  }
  const results: { dossier: string; ok: boolean; detail: string }[] = [];
  for (const [k, lignes] of groupes) {
    const dossierId = lignes[0].dossierId;
    const e = k.endsWith('|social') ? 'social' : 'compta';
    const p = findDossier(dossierId) || {};
    const nom = `${lignes[0].dossierNom}${e === 'social' ? ' (Q3 Social)' : ''}`;
    const clientId = e === 'social' ? p.pennylaneClientIdSocial : p.pennylaneClientId;
    let out: { ok: boolean; detail: string; ref?: string };
    if (!isFacturationConfigured(e)) out = { ok: false, detail: `Facturation Pennylane ${e === 'social' ? 'Q3 Social' : 'Q3 Expertise'} non configurée (Paramètres › Connexions › Facturation) : temps validés, en attente de facturation.` };
    else if (!clientId) out = { ok: false, detail: `Identifiant client Pennylane ${e === 'social' ? 'Q3 Social ' : ''}absent de la fiche du dossier : temps validés, en attente de facturation.` };
    else if (lignes.some((l) => !l.prixHT)) out = { ok: false, detail: 'Prix non renseigné pour une prestation (Paramètres › Temps & facturation) : facture non créée.' };
    else {
      const total = round2(lignes.reduce((s, l) => s + l.quantite * l.prixHT, 0));
      const today = new Date().toISOString().slice(0, 10);
      out = await createPennylaneInvoice(
        {
          PENNYLANE_CLIENT_ID: clientId,
          NUM_DOSSIER: p.numClient ?? '',
          RAISON_SOCIALE: [p.forme, p.raisonSociale].filter(Boolean).join(' '),
          DATE: today,
          ECHEANCE: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
          LIBELLE: `Prestations ${nom}`,
          TOTAL_HT: total.toFixed(2),
        },
        lignes.map((l) => ({
          LIBELLE: `${l.libelle}${l.commentaire ? ` — ${l.commentaire}` : ''} (${l.date.split('-').reverse().join('/')})`,
          QUANTITE: String(l.quantite),
          PRIX_HT: l.prixHT.toFixed(2),
          MONTANT_HT: round2(l.quantite * l.prixHT).toFixed(2),
          UNITE: l.unite === 'heure' ? 'heure' : 'unité',
          TVA: 'FR_200',
          CODE: prests.find((x) => x.id === l.prestationId)?.code || '',
          PRODUIT_ID: prests.find((x) => x.id === l.prestationId)?.pennylaneId || '',
        })),
        e,
      );
    }
    const now = new Date().toISOString();
    const cur = tempsStore.read().map((t) =>
      lignes.some((l) => l.id === t.id) ? (out.ok ? { ...t, statut: 'facture' as const, factureRef: out.ref || 'Pennylane', factureLe: now, factureErreur: undefined } : { ...t, factureErreur: out.detail }) : t,
    );
    saveTemps(cur);
    audit({ login: by.login, action: out.ok ? 'facture.creation' : 'facture.echec', dossier: dossierId, detail: out.detail.slice(0, 300) });
    results.push({ dossier: nom, ...out });
  }
  return results;
}

export function tempsRouter(): Router {
  const r = express.Router();

  // La liste se modifie dans la grille des prestations (Paramètres), pas ici
  r.post('/volumes', (req,res)=>{
    const u=req.user!
    if(config.structure!=='social'||!isAdmin(u))return res.status(403).json({error:'Import réservé à l’administration sociale.'})
    const [header,...rows]=String(req.body?.csv||'').trim().replaceAll('\r','').split('\n')
    if(header!=='siren;mois;code;quantite'||!rows.length||rows.length>500)return res.status(400).json({error:'Format Q3 attendu, 1 à 500 lignes.'})
    const existing=tempsStore.read(), added:Temps[]=[], catalog=prestations(), clients=getDossiers()
    for(const [index,row] of rows.entries()){
      const [siren,month,code,qty,...extra]=row.split(';').map(x=>x.trim())
      const matches=clients.filter(p=>!p.supprime&&p.statut==='ACTIF'&&String(p.siren).replace(/\s/g,'')===siren&&canSee(u,p))
      const products=catalog.filter(t=>t.actif&&t.code===code&&t.pole==='social'&&t.unite==='acte')
      const p=matches[0], pr=products[0]
      if(extra.length||!/^\d{9}$/.test(siren)||!/^\d{4}-(0[1-9]|1[012])$/.test(month)||!code||!/^\d+$/.test(qty)||+qty<1||+qty>10000||matches.length!==1||products.length!==1||!(pr.prixHT>0)||[...existing,...added].some(t=>t.dossierId===p.id&&t.date.startsWith(month)&&t.prestationId===pr.id)){
        return res.status(400).json({error:'Import annulé, ligne '+(index+2)+' : vérifier le client actif, le mois, le code acte social, le prix, la quantité ou un doublon.'})
      }
      added.push({id:crypto.randomBytes(8).toString('hex'),dossierId:p.id,dossierNom:p.raisonSociale,profileId:u.profileId,date:month+'-01',prestationId:pr.id,libelle:pr.libelle,unite:pr.unite,quantite:+qty,prixHT:pr.prixHT,commentaire:'Import mensuel Q3',statut:'saisi',creeLe:new Date().toISOString()})
    }
    saveTemps([...existing,...added])
    audit({login:u.login,action:'temps.import',detail:String(added.length)})
    res.json({count:added.length})
  });
  r.get('/prestations', (_req, res) => res.json(prestations()));

  r.get('/', (req, res) => {
    const u = req.user!;
    const dossierId = req.query.dossierId ? Number(req.query.dossierId) : undefined;
    res.setHeader('Cache-Control', 'no-store');
    res.json(tempsStore.read().filter((t) => (dossierId === undefined || t.dossierId === dossierId) && canSeeTemps(u, t)));
  });

  /** Saisie : une ligne par prestation cochée. */
  r.post('/', (req, res) => {
    const u = req.user!;
    const b = req.body || {};
    const p = findDossier(b.dossierId);
    if (!p || !canSee(u, p)) return res.status(403).json({ error: 'Ce dossier ne vous est pas attribué.' });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ? String(b.date) : new Date().toISOString().slice(0, 10);
    const prest = prestations();
    const lignes = (Array.isArray(b.lignes) ? b.lignes : []).slice(0, 50);
    const created: Temps[] = [];
    for (const l of lignes) {
      const pr = prest.find((x) => x.id === l.prestationId && x.actif);
      const q = round2(Number(l.quantite));
      if (!pr || !(q > 0) || q > 10_000) return res.status(400).json({ error: 'Prestation ou quantité invalide.' });
      created.push({
        id: crypto.randomBytes(8).toString('hex'),
        dossierId: p.id,
        dossierNom: [p.forme, p.raisonSociale].filter(Boolean).join(' ') || `Dossier ${p.id}`,
        profileId: u.profileId,
        date,
        prestationId: pr.id,
        libelle: pr.libelle,
        unite: pr.unite,
        quantite: q,
        prixHT: pr.prixHT,
        commentaire: clean(l.commentaire, 300) || undefined,
        statut: 'saisi',
        creeLe: new Date().toISOString(),
      });
    }
    if (!created.length) return res.status(400).json({ error: 'Cochez au moins une prestation.' });
    saveTemps([...tempsStore.read(), ...created]);
    audit({ login: u.login, action: 'temps.saisie', dossier: p.id, detail: created.map((c) => `${c.quantite} × ${c.libelle}`).join(', ').slice(0, 300) });
    res.json(created);
  });

  r.delete('/:id', (req, res) => {
    const u = req.user!;
    const t = tempsStore.read().find((x) => x.id === req.params.id);
    if (!t || (t.profileId !== u.profileId && !isAdmin(u))) return res.status(404).json({ error: 'Saisie introuvable.' });
    if (t.statut !== 'saisi' && t.statut !== 'refuse') return res.status(400).json({ error: 'Saisie déjà envoyée en validation.' });
    saveTemps(tempsStore.read().filter((x) => x.id !== t.id));
    res.json({ ok: true });
  });

  /** Envoi en validation : un ticket « temps à valider » pour le validateur choisi (l'expert-comptable). */
  r.post('/soumettre', (req, res) => {
    const u = req.user!;
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const list = tempsStore.read().filter((t) => ids.includes(t.id) && t.profileId === u.profileId && (t.statut === 'saisi' || t.statut === 'refuse'));
    if (!list.length) return res.status(400).json({ error: 'Aucune saisie à envoyer.' });
    // Validateur : un autre compte, expert-comptable, chef de mission ou administrateur (pas soi-même)
    const v = personnes().find((p) => p.profileId === String(req.body?.validateur || ''));
    // (un expert sans compte de connexion reçoit le ticket : il le validera dès que son compte sera créé)
    if (!v || v.profileId === u.profileId || (!v.admin && v.poste === 'collaborateur')) {
      return res.status(400).json({ error: 'Choisissez comme validateur l’expert-comptable, un chef de mission ou un administrateur (pas vous-même).' });
    }
    const dossiers = [...new Set(list.map((t) => t.dossierNom))];
    const total = round2(list.reduce((s, t) => s + t.quantite * t.prixHT, 0));
    let ticket;
    try {
      ticket = createTicket(u, {
        type: 'validation_temps',
        titre: `Temps à valider — ${dossiers.length === 1 ? dossiers[0] : `${dossiers.length} dossiers`} (${total.toFixed(2)} € HT)`,
        description: list.map((t) => `${t.date.split('-').reverse().join('/')} · ${t.dossierNom} · ${t.quantite} × ${t.libelle}${t.commentaire ? ` (${t.commentaire})` : ''} · ${round2(t.quantite * t.prixHT).toFixed(2)} € HT`).join('\n'),
        assigneA: req.body?.validateur,
        dossierId: dossiers.length === 1 ? list[0].dossierId : undefined,
        tempsIds: list.map((t) => t.id),
      });
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
    saveTemps(tempsStore.read().map((t) => (list.some((l) => l.id === t.id) ? { ...t, statut: 'a_valider', ticketId: ticket.id, motifRefus: undefined } : t)));
    res.json({ ticket });
  });

  /** Décision de l'expert sur un ticket de temps ; à la validation, la facture part dans Pennylane. */
  r.post('/decision', async (req, res) => {
    const u = req.user!;
    const ticket = allTickets().find((t) => t.id === req.body?.ticketId && t.type === 'validation_temps');
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable.' });
    if (!isAdmin(u) && ticket.assigneA !== u.profileId) return res.status(403).json({ error: 'Seul le destinataire du ticket valide ces temps.' });
    if (!isAdmin(u) && ticket.creePar === u.profileId) return res.status(403).json({ error: 'Vous ne pouvez pas valider vos propres temps.' });
    const valider = req.body?.decision === 'valider';
    const motif = clean(req.body?.motif, 500);
    if (!valider && !motif) return res.status(400).json({ error: 'Indiquez le motif du refus.' });
    const concerned = tempsStore.read().filter((t) => ticket.tempsIds?.includes(t.id) && t.statut === 'a_valider' && canValidate(u, t));
    if (!concerned.length) return res.status(400).json({ error: 'Plus aucune saisie en attente sur ce ticket.' });
    const now = new Date().toISOString();
    saveTemps(
      tempsStore.read().map((t) =>
        concerned.some((c) => c.id === t.id) ? { ...t, statut: valider ? 'valide' : 'refuse', validePar: u.profileId, valideLe: now, motifRefus: valider ? undefined : motif } : t,
      ),
    );
    updateTicket(ticket.id, (t) => ({
      ...t,
      statut: 'fait',
      faitLe: now,
      commentaires: [...t.commentaires, { at: now, par: u.profileId, texte: valider ? 'Temps validés.' : `Temps refusés : ${motif}` }],
    }));
    audit({ login: u.login, action: valider ? 'temps.validation' : 'temps.refus', dossier: ticket.dossierId, detail: `#${ticket.numero} ${concerned.length} ligne(s)` });
    // Refus : le collaborateur est prévenu par un ticket
    if (!valider) {
      try {
        createTicket(u, { type: 'demande', titre: `Temps refusés — ${ticket.titre.replace(/^Temps à valider — /, '')}`, description: `Motif : ${motif}\n\n${ticket.description}`, assigneA: ticket.creePar, dossierId: ticket.dossierId });
      } catch {
        /* collaborateur désactivé */
      }
      return res.json({ ok: true, facturation: [] });
    }
    res.json({ ok: true, facturation: await facturer(u, concerned.map((c) => c.id)) });
  });

  /** Nouvelle tentative de facturation des temps validés (après configuration ou correction). */
  r.post('/facturer', async (req, res) => {
    const u = req.user!;
    if (!isAdmin(u) && !seesAll(u)) return res.status(403).json({ error: 'Réservé à l’expert-comptable et aux administrateurs.' });
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    res.json({ facturation: await facturer(u, ids) });
  });

  return r;
}
