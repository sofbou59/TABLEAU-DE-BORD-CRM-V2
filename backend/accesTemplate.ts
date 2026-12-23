import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { config } from './config';

/**
 * Modèle Excel « Accès » du client (sites, identifiants, mots de passe). Les mots de passe ne sont JAMAIS stockés
 * dans le CRM : ce classeur est déposé dans le dossier du client sur le NAS, la fiche n'affiche que son emplacement.
 * Un administrateur peut remplacer le modèle livré en déposant le sien (DATA_DIR/templates/acces-client.xlsx).
 */
export function accesTemplatePath(): string {
  const custom = path.join(config.dataDir, 'templates', 'acces-client.xlsx');
  return fs.existsSync(custom) ? custom : path.resolve('backend/templates/acces-client.xlsx');
}

export const accesFileName = (folderName: string) => `${folderName} - Accès.xlsx`;

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Modèle personnalisé avec le nom du dossier (« N° - SOCIÉTÉ ») en en-tête. */
export async function buildAccesWorkbook(folderName?: string): Promise<Buffer> {
  const buf = fs.readFileSync(accesTemplatePath());
  if (!folderName) return buf;
  const zip = await JSZip.loadAsync(buf, { createFolders: false });
  // Texte « (N° - SOCIÉTÉ) » de l'en-tête (chaîne partagée ou en ligne, caractères éventuellement encodés)
  const placeholder = /\(N(?:°|&#176;) - SOCI(?:É|&#201;)T(?:É|&#201;)\)/;
  let found = false;
  for (const name of ['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml']) {
    const f = zip.file(name);
    if (!f) continue;
    const xml = await f.async('string');
    if (!placeholder.test(xml)) continue;
    zip.file(name, xml.replace(placeholder, xmlEscape(folderName)), { createFolders: false });
    found = true;
    break;
  }
  if (!found) return buf;
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** Dépose le classeur dans le dossier du client s'il n'y est pas déjà (jamais d'écrasement). */
export async function placeAccesWorkbook(clientDir: string, folderName: string): Promise<{ created: boolean; file: string }> {
  const file = path.join(clientDir, accesFileName(folderName));
  if (fs.existsSync(file)) return { created: false, file };
  fs.writeFileSync(file, await buildAccesWorkbook(folderName), { flag: 'wx' });
  return { created: true, file };
}
