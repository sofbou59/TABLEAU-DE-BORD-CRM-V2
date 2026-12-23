import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { config } from './config';

/**
 * Fiche d'acceptation du cabinet (1_03 acceptation.xlsx) remplie à l'identique :
 * seules les cases du modèle reçoivent une croix ou un texte, la mise en forme n'est pas touchée.
 */

const escapeXml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Lignes du modèle : cases Oui (G) / Non (I), ou E (H) / M (L) / F (P) pour les risques. */
const ROWS_OUI_NON: Record<string, number> = {
  connaissance: 11,
  besoin_repartition: 38,
  besoin_volume: 41,
  besoin_specificites: 44,
  besoin_delais: 47,
  independance: 54,
  competence: 57,
  moyens: 60,
  identite: 70,
  confrere_deja: 76,
  confrere_lettre: 80,
  confrere_opposition: 84,
};
const ROWS_RISQUE: Record<string, number> = { risque_activite: 18, risque_juridique: 21, risque_si: 24, risque_orga: 27, risque_historique: 30 };

export function acceptationTemplatePath() {
  const custom = path.join(config.dataDir, 'templates', 'acceptation.xlsx');
  return fs.existsSync(custom) ? custom : path.resolve('backend/templates/acceptation.xlsx');
}

function setCell(xml: string, ref: string, text: string): string {
  const re = new RegExp(`<c r="${ref}"((?:\\s+[a-z]+="[^"]*")*?)\\s*(?:/>|>[\\s\\S]*?</c>)`);
  return xml.replace(re, (_m, attrs: string) => {
    const keep = attrs.replace(/\s+t="[^"]*"/, '');
    return `<c r="${ref}"${keep} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
  });
}

export interface AcceptationInput {
  reponses: Record<string, string>;
  decision?: string;
  commentaire?: string;
  decideePar?: string;
  decideeAt?: string;
}

export async function fillAcceptation(a: AcceptationInput, cabinet: string, client: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(fs.readFileSync(acceptationTemplatePath()), { createFolders: false });
  const name = 'xl/worksheets/sheet1.xml';
  let xml = await zip.file(name)!.async('string');
  const r = a.reponses || {};
  const cells: Record<string, string> = { D4: cabinet, D6: client };
  for (const [id, row] of Object.entries(ROWS_OUI_NON)) {
    if (r[id] === 'oui') cells[`G${row}`] = 'X';
    if (r[id] === 'non') cells[`I${row}`] = 'X';
  }
  for (const [id, row] of Object.entries(ROWS_RISQUE)) {
    const col = { E: 'H', M: 'L', F: 'P' }[r[id] as 'E' | 'M' | 'F'];
    if (col) cells[`${col}${row}`] = 'X';
  }
  // Questionnaire anti-blanchiment simplifié du CRM (cohérence de l'activité, PPE) complété ?
  if (r.lcb_coherence && r.lcb_ppe) cells.G67 = 'X';
  if (a.decision === 'acceptee') cells.G91 = 'X';
  if (a.decision === 'refusee') cells.G93 = 'X';
  if (a.decideePar && a.decision && a.decision !== 'en_reflexion') {
    cells.K101 = `${a.decideePar} — ${a.decideeAt ? new Date(a.decideeAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : ''} (validé dans le CRM)`;
  }
  if (a.commentaire) cells.C105 = String(a.commentaire).slice(0, 2000);
  for (const [ref, text] of Object.entries(cells)) xml = setCell(xml, ref, String(text).slice(0, 300));
  zip.file(name, xml, { createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
