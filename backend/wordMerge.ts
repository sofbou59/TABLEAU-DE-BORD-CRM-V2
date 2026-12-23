import fs from 'fs';
import path from 'path';
import { LmTask, LmTaskOverride, applyLmTasks, parseLmTasks } from './lmTasks';
import JSZip from 'jszip';
import { config } from './config';
import { LmPart, compactBeforeBreaks, extractParts } from './lmParts';

/**
 * Remplissage des modèles Word du cabinet (publipostage « MERGEFIELD » relié à BDD.xlsm).
 * Le document d'origine est conservé à l'identique : seuls les champs de fusion sont
 * remplacés par les valeurs du dossier client, avec la mise en forme du champ.
 */

export const WORD_TEMPLATES = {
  // Un seul fichier : lettre + annexe 1, conditions générales, mandats TDFC, SEPA et INPI (parties extractibles)
  'lettre-de-mission': 'Lettre de mission',
  'contrat-social': 'Contrat Q3 Social (social)',
} as const;
export type TemplateId = keyof typeof WORD_TEMPLATES;

export const isTemplateId = (id: string): id is TemplateId => Object.prototype.hasOwnProperty.call(WORD_TEMPLATES, id);

// Modèles livrés avec le site (dossier backend/templates, à la racine du projet)
const bundledDir = path.resolve('backend/templates');
const customDir = () => path.join(config.dataDir, 'templates');

/** Modèle personnalisé déposé par un administrateur, sinon modèle livré avec le site. */
export function templatePath(id: TemplateId): string {
  const custom = path.join(customDir(), `${id}.docx`);
  if (fs.existsSync(custom)) return custom;
  const bundled = path.join(bundledDir, `${id}.docx`);
  if (fs.existsSync(bundled)) return bundled;
  throw new Error(`Modèle « ${id} » introuvable`);
}

export function saveCustomTemplate(id: TemplateId, data: Buffer) {
  fs.mkdirSync(customDir(), { recursive: true });
  fs.writeFileSync(path.join(customDir(), `${id}.docx`), data, { mode: 0o600 });
}

export function removeCustomTemplate(id: TemplateId) {
  fs.rmSync(path.join(customDir(), `${id}.docx`), { force: true });
}

export const hasCustomTemplate = (id: TemplateId) => fs.existsSync(path.join(customDir(), `${id}.docx`));

const escapeXml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const decodeXml = (v: string) =>
  v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Applique le format de date Word « \@ dd/MM/yyyy » à une date ISO ou française. */
function formatDate(value: string, pattern: string): string {
  let d: Date | null = null;
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (fr) d = new Date(Number(fr[3]), Number(fr[2]) - 1, Number(fr[1]));
  else if (/^\d{4}-\d{2}-\d{2}/.test(value)) d = new Date(value.slice(0, 10) + 'T12:00:00');
  if (!d || isNaN(d.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return pattern
    .replace(/yyyy/g, String(d.getFullYear()))
    .replace(/MM/g, pad(d.getMonth() + 1))
    .replace(/dd/g, pad(d.getDate()));
}

function parseInstr(instr: string): { name: string; datePattern?: string } | null {
  const m = /^\s*MERGEFIELD\s+"?([A-Za-z0-9_]+)"?(.*)$/i.exec(instr);
  if (!m) return null;
  const pat = /\\@\s*"?([^"\\]+?)"?\s*(\\|$)/.exec(m[2]);
  return { name: m[1].toUpperCase(), datePattern: pat?.[1]?.trim() };
}

function renderValue(field: { name: string; datePattern?: string }, values: Record<string, string>, missing: Set<string>, rPr: string) {
  let value = values[field.name];
  if (value === undefined || value === null || value === '') {
    missing.add(field.name);
    value = '';
  }
  if (field.datePattern && value) value = formatDate(value, field.datePattern.replace(/[^dMy/.\-\s]/g, ''));
  const body = String(value)
    .split('\n')
    .map((l, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(l)}</w:t>`)
    .join('');
  return `<w:r>${rPr}${body}</w:r>`;
}

/** Champs « simples » (<w:fldSimple>) : une seule balise contenant le résultat affiché. */
function mergeSimpleFields(xml: string, values: Record<string, string>, missing: Set<string>): string {
  return xml.replace(/<w:fldSimple\b[^>]*w:instr="([^"]*)"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, (whole, instr, inner) => {
    const field = parseInstr(decodeXml(instr));
    if (!field) return whole;
    const rPr = (/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(inner) || [''])[0];
    return renderValue(field, values, missing, rPr);
  });
}

/** Calcul d'une expression Word simple : nombres, + - * /, parenthèses, INT, ROUND, ABS. */
function evalExpr(src: string): number {
  let i = 0;
  const ws = () => {
    while (src[i] === ' ') i++;
  };
  const num = (): number => {
    ws();
    if (src[i] === '(') {
      i++;
      const v = sum();
      ws();
      if (src[i++] !== ')') throw new Error('parenthèse');
      return v;
    }
    if (src[i] === '-') {
      i++;
      return -num();
    }
    const fn = /^(INT|ROUND|ABS)\s*\(/i.exec(src.slice(i));
    if (fn) {
      i += fn[0].length;
      const a = sum();
      ws();
      let b = 0;
      if (src[i] === ';' || src[i] === ',') {
        i++;
        b = sum();
        ws();
      }
      if (src[i++] !== ')') throw new Error('parenthèse');
      const f = fn[1].toUpperCase();
      return f === 'INT' ? Math.trunc(a) : f === 'ABS' ? Math.abs(a) : Math.round(a * 10 ** b) / 10 ** b;
    }
    const m = /^\d+(?:[.,]\d+)?/.exec(src.slice(i));
    if (!m) throw new Error('nombre');
    i += m[0].length;
    return Number(m[0].replace(',', '.'));
  };
  const prod = (): number => {
    let v = num();
    for (ws(); src[i] === '*' || src[i] === '/'; ws()) v = src[i++] === '*' ? v * num() : v / num();
    return v;
  };
  const sum = (): number => {
    let v = prod();
    for (ws(); src[i] === '+' || src[i] === '-'; ws()) v = src[i++] === '+' ? v + prod() : v - prod();
    return v;
  };
  const v = sum();
  ws();
  if (i < src.length || !isFinite(v)) throw new Error('expression');
  return v;
}

/** Format numérique Word « \\# "000 000 000" » : chaque 0 (ou #) reçoit un chiffre, le reste est recopié. */
function formatNumber(v: number, picture?: string): string {
  const sign = v < 0 ? '-' : '';
  const digits = String(Math.round(Math.abs(v)));
  if (!picture || !/[0#]/.test(picture)) return sign + digits;
  const slots = (picture.match(/[0#]/g) || []).length;
  const d = digits.padStart(slots, '0');
  let k = d.length - 1;
  let out = '';
  for (let p = picture.length - 1; p >= 0; p--) {
    const c = picture[p];
    if (c !== '0' && c !== '#') out = c + out;
    else {
      // « # » : pas de zéro non significatif
      out = (c === '#' && k < d.length - digits.length ? '' : d[k]) + out;
      k--;
    }
  }
  return sign + d.slice(0, k + 1) + out.trim();
}

/**
 * Valeur d'un champ formule « = … » dont l'expression contient des champs de fusion : chaque champ
 * imbriqué est remplacé par sa valeur (chiffres seuls), puis l'expression est calculée et mise en forme.
 * Si une valeur manque, le résultat reste vide (champ signalé comme manquant).
 */
function formulaValue(buffer: string, values: Record<string, string>, missing: Set<string>): string | null {
  const tok = /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/?>|<w:instrText\b[^>]*>([^<]*)<\/w:instrText>/g;
  const stack: { instr: string; phase: 'instr' | 'result' }[] = [];
  let top = '';
  let empty = false;
  let m: RegExpExecArray | null;
  while ((m = tok.exec(buffer))) {
    if (m[1] === 'begin') stack.push({ instr: '', phase: 'instr' });
    else if (m[1] === 'separate') stack.length && (stack[stack.length - 1].phase = 'result');
    else if (m[1] === 'end') {
      const f = stack.pop();
      if (!f) return null;
      if (!stack.length) {
        top = f.instr;
        break;
      }
      const parent = stack[stack.length - 1];
      if (parent.phase !== 'instr') continue;
      const inner = parseInstr(f.instr);
      if (!inner) return null;
      const v = String(values[inner.name] ?? '').replace(/\s/g, '').replace(',', '.');
      if (!v) {
        missing.add(inner.name);
        empty = true;
      }
      parent.instr += v || '0';
    } else if (m[2] !== undefined && stack.length && stack[stack.length - 1].phase === 'instr') {
      stack[stack.length - 1].instr += decodeXml(m[2]);
    }
  }
  const f = /^\s*=\s*([\s\S]*?)\s*(?:\\#\s*(?:"([^"]*)"|(\S+)))?\s*$/.exec(top);
  if (!f) return null;
  if (empty) return '';
  try {
    return formatNumber(evalExpr(f[1].trim()), f[2] ?? f[3]);
  } catch {
    return null;
  }
}

/** Remplace les champs de fusion d'une partie XML (document, en-tête, pied de page). */
export function mergeXml(rawXml: string, values: Record<string, string>, missing: Set<string>): string {
  const xml = mergeSimpleFields(rawXml, values, missing);
  const runRe = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>|<w:r\/>/g;
  let out = '';
  let last = 0;
  // État du champ en cours
  let inField = false;
  let phase: 'instr' | 'result' = 'instr';
  let instr = '';
  let buffer = '';
  let resultRPr = '';
  let depth = 0;
  let stripLeadingZero = false;

  let m: RegExpExecArray | null;
  while ((m = runRe.exec(xml))) {
    const run = m[0];
    const between = xml.slice(last, m.index);
    last = m.index + run.length;

    const begin = /<w:fldChar\b[^>]*w:fldCharType="begin"/.test(run);
    const separate = /<w:fldChar\b[^>]*w:fldCharType="separate"/.test(run);
    const end = /<w:fldChar\b[^>]*w:fldCharType="end"/.test(run);

    if (!inField) {
      out += between;
      if (begin) {
        inField = true;
        depth = 1;
        phase = 'instr';
        instr = '';
        buffer = run;
        resultRPr = (/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run) || [''])[0];
        continue;
      }
      // Texte qui suit un champ « TTC__MOIS » dans le modèle : « 0 Euros » (le 0 complétait l'arrondi Excel)
      if (stripLeadingZero && /<w:t\b/.test(run)) {
        stripLeadingZero = false;
        out += run.replace(/(<w:t\b[^>]*>)0(?=\s*Euros)/, '$1');
        continue;
      }
      out += run;
      continue;
    }

    // À l'intérieur d'un champ
    buffer += between + run;
    if (begin) depth++;
    if (depth === 1) {
      if (phase === 'instr') {
        const t = /<w:instrText[^>]*>([\s\S]*?)<\/w:instrText>/.exec(run);
        if (t) instr += decodeXml(t[1]);
        const rpr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run);
        if (rpr && !resultRPr) resultRPr = rpr[0];
        if (separate) phase = 'result';
      } else if (/<w:t\b/.test(run)) {
        const rpr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run);
        if (rpr) resultRPr = rpr[0];
      }
    }
    if (end) depth--;
    if (depth === 0) {
      inField = false;
      const field = parseInstr(instr);
      if (!field) {
        // Formule contenant des champs de fusion (ex. SIREN = INT(SIRET/100000) \\# "000 000 000")
        const formula = /^\s*=/.test(instr) && /MERGEFIELD/i.test(buffer) ? formulaValue(buffer, values, missing) : null;
        out += formula === null ? buffer : `<w:r>${resultRPr}<w:t xml:space="preserve">${escapeXml(formula)}</w:t></w:r>`;
        continue;
      }
      out += renderValue(field, values, missing, resultRPr);
      if (field.name === 'TTC__MOIS') stripLeadingZero = true;
    }
  }
  out += inField ? buffer + xml.slice(last) : xml.slice(last);
  return out;
}

/** Produit le document Word rempli. Retourne aussi la liste des champs restés vides. */
/** Tâches du tableau de répartition telles qu'elles figurent dans le modèle (lettre de mission). */
export async function getLmTasks(file = templatePath('lettre-de-mission')): Promise<LmTask[]> {
  const zip = await JSZip.loadAsync(fs.readFileSync(file), { createFolders: false });
  return parseLmTasks(await zip.file('word/document.xml')!.async('string'));
}

/**
 * `opts.parts` (lettre de mission uniquement) : ne garder que certaines parties du document (lettre, conditions
 * générales, mandat TDFC, SEPA, INPI), recopiées telles quelles. Vide = document complet.
 * `opts.pdf` : document destiné à la conversion PDF (lignes vides avant un saut de page retirées).
 */
export async function fillTemplate(
  id: TemplateId,
  values: Record<string, string>,
  taches: Record<string, LmTaskOverride> = {},
  file = templatePath(id),
  opts: { parts?: LmPart[]; pdf?: boolean } = {},
) {
  const extrait = opts.parts || [];
  const zip = await JSZip.loadAsync(fs.readFileSync(file), { createFolders: false });
  const missing = new Set<string>();
  const parts = Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  for (const name of parts) {
    let xml = await zip.file(name)!.async('string');
    if (id === 'lettre-de-mission' && name === 'word/document.xml' && extrait.length) xml = extractParts(xml, extrait);
    if (opts.pdf && name === 'word/document.xml') xml = compactBeforeBreaks(xml);
    const merged = mergeXml(xml, values, missing);
    // Répartition des travaux adaptée au client (annexe 1 de la lettre de mission)
    zip.file(name, id === 'lettre-de-mission' && name === 'word/document.xml' ? applyLmTasks(merged, taches) : merged, { createFolders: false });
  }
  // Le document n'est plus un modèle de publipostage : plus de lien vers BDD.xlsm à l'ouverture
  const settings = zip.file('word/settings.xml');
  if (settings) {
    zip.file('word/settings.xml', (await settings.async('string')).replace(/<w:mailMerge>[\s\S]*?<\/w:mailMerge>/, ''), { createFolders: false });
  }
  const rels = zip.file('word/_rels/settings.xml.rels');
  if (rels) {
    zip.file(
      'word/_rels/settings.xml.rels',
      (await rels.async('string')).replace(/<Relationship\b[^>]*(mailMergeSource|recipientData)[^>]*\/>/g, ''),
      { createFolders: false },
    );
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer, missing: [...missing] };
}
