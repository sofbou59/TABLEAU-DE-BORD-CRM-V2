import { scrubSettings } from './storeAccess';
import type { Request, Response } from 'express';
import { getEntryValue, setEntry } from './store';
import { canSee, decryptDossier, encryptPlainRibs, seesAll } from './access';
import { audit } from './audit';

export const PROSPECTS_KEY = 'q3_prospects_crm_v8';

export function getDossiers(): any[] {
  try {
    return JSON.parse(getEntryValue(PROSPECTS_KEY) || '[]');
  } catch {
    return [];
  }
}

export const findDossier = (id: number | string) => getDossiers().find((p) => String(p.id) === String(id));

/** Vérifie que l'utilisateur a droit au dossier ; répond 403 sinon. */
export function requireDossierAccess(req: Request, res: Response, id: number | string): boolean {
  const p = findDossier(id);
  if (p && canSee(req.user!, p)) return true;
  // Fichiers d'un dossier inconnu (supprimé) : réservés aux personnes qui voient tous les dossiers
  if (!p && seesAll(req.user!)) return true;
  audit({ login: req.user!.login, action: 'acces.refuse', dossier: id, detail: req.path, ip: req.ip });
  res.status(403).json({ error: 'Ce dossier ne vous est pas attribué.' });
  return false;
}

/** Données complètes (RIB déchiffrés), uniquement pour un usage serveur. */
export const fullDossier = (id: number | string) => {
  const p = findDossier(id);
  return p ? decryptDossier(p) : undefined;
};

/** Migration : chiffre les RIB encore stockés en clair. */
export function migrateRibs() {
  // Clés d'API anciennement saisies dans les paramètres partagés : retirées de la base
  const settings = getEntryValue('q3_advanced_cabinet_settings_v1');
  const scrubbed = scrubSettings(settings);
  if (scrubbed !== settings) {
    setEntry('q3_advanced_cabinet_settings_v1', scrubbed, 'systeme');
    audit({ login: 'systeme', action: 'parametres.cles_retirees', detail: 'clé API retirée des paramètres partagés' });
  }
  const list = getDossiers();
  if (encryptPlainRibs(list)) {
    setEntry(PROSPECTS_KEY, JSON.stringify(list), 'systeme');
    audit({ login: 'systeme', action: 'rib.chiffrement', detail: 'RIB existants chiffrés au repos' });
    console.log('[securite] RIB existants chiffrés au repos');
  }
}

const groupBy4 = (v: string) => v.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();

/**
 * Le navigateur ne connaît que l'IBAN masqué : au moment de produire la lettre de mission ou le mandat SEPA,
 * le serveur remet l'IBAN et le BIC réels dans les champs de fusion.
 */
export function withRealRib(id: number | string, values: Record<string, string>): Record<string, string> {
  const p = fullDossier(id);
  if (!p) return values;
  const out = { ...values };
  if ('IBAN' in out || out.IBAN === undefined) out.IBAN = p.iban ? groupBy4(p.iban) : '';
  if (p.codeBic) out.CODE_BIC = String(p.codeBic).toUpperCase();
  return out;
}
