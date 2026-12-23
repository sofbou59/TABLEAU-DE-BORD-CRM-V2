/**
 * Parties de la lettre de mission du cabinet (un seul fichier Word : lettre + annexe 1, conditions générales,
 * mandats TDFC, SEPA et INPI). Pour envoyer une partie seule (ex. mandat INPI à renouveler, mandat SEPA après
 * un changement de banque), on garde uniquement les paragraphes de cette partie, tels quels : rien n'est
 * réécrit ni remis en forme. Les parties sont repérées par leurs titres « Annexe N : … » du document.
 */

export const LM_PARTS = {
  lm: 'Lettre de mission',
  cg: 'Conditions générales',
  tdfc: 'Mandat TDFC',
  sepa: 'Mandat SEPA',
  inpi: 'Mandat INPI',
} as const;
export type LmPart = keyof typeof LM_PARTS;
export const LM_PART_IDS = Object.keys(LM_PARTS) as LmPart[];

export const parseParts = (raw: unknown): LmPart[] => {
  const list = (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map((x) => String(x).trim());
  return LM_PART_IDS.filter((id) => list.includes(id));
};

/** Libellé d'un extrait (« Mandat INPI », « Mandat TDFC + Mandat SEPA ») ; vide pour le document complet. */
export const partsLabel = (parts: LmPart[]) => (parts.length && parts.length < LM_PART_IDS.length ? parts.map((p) => LM_PARTS[p]).join(' + ') : '');

/**
 * Un mandat envoyé seul (sans la lettre) est daté du jour : « Fait à HEM, le «DATE_LM» » prend la date
 * d'envoi et non celle de la lettre de mission d'origine.
 */
export function partsValues(parts: LmPart[], values: Record<string, string>): Record<string, string> {
  if (!parts.length || parts.includes('lm')) return values;
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return { ...values, DATE_LM: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` };
}

/** Découpe le contenu de <w:body> en blocs de premier niveau (paragraphes, tableaux, sdt…). */
function topLevelBlocks(body: string): string[] {
  const out: string[] = [];
  let i = 0;
  const open = /<(w:[A-Za-z]+)\b[^>]*?(\/?)>/y;
  while (i < body.length) {
    open.lastIndex = i;
    const m = open.exec(body);
    if (!m) {
      const next = body.indexOf('<', i + 1);
      if (next < 0) break;
      i = next;
      continue;
    }
    if (m[2] === '/') {
      out.push(m[0]);
      i += m[0].length;
      continue;
    }
    const tag = m[1];
    const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*?(/?)>`, 'g');
    re.lastIndex = i;
    let depth = 0;
    let end = body.length;
    let t: RegExpExecArray | null;
    while ((t = re.exec(body))) {
      if (t[1] === '/') depth--;
      else if (t[2] !== '/') depth++;
      if (depth === 0) {
        end = t.index + t[0].length;
        break;
      }
    }
    out.push(body.slice(i, end));
    i = end;
  }
  return out;
}

const textOf = (b: string) => (b.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('');
const sectOf = (b: string) => /<w:sectPr\b[\s\S]*?<\/w:sectPr>/.exec(b)?.[0];
const isBreakOnly = (b: string) => b.startsWith('<w:p') && /w:type="page"/.test(b) && !textOf(b).trim() && !sectOf(b);

/** Repère le premier bloc de chaque partie (titres « Annexe 2 : Conditions… », « Annexe 3 : Mandat TDFC »…). */
function partStarts(blocks: string[]): Partial<Record<LmPart, number>> {
  const starts: Partial<Record<LmPart, number>> = { lm: 0 };
  blocks.forEach((b, i) => {
    if (!b.startsWith('<w:p')) return;
    const t = textOf(b).replace(/\s+/g, ' ').trim();
    const m = /^Annexe\s*\d+\s*:\s*(.*)$/i.exec(t);
    if (!m || t.length > 120) return;
    const title = m[1].toLowerCase();
    const id: LmPart | null = /condition/.test(title) ? 'cg' : /tdfc/.test(title) ? 'tdfc' : /sepa|prélèvement/.test(title) ? 'sepa' : /inpi/.test(title) ? 'inpi' : null;
    if (id && starts[id] === undefined) starts[id] = i;
  });
  return starts;
}

/** Parties trouvées dans un document (contrôle du modèle Word). */
export function detectParts(documentXml: string): LmPart[] {
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(documentXml)?.[1] || '';
  const s = partStarts(topLevelBlocks(body));
  return LM_PART_IDS.filter((id) => s[id] !== undefined);
}

/**
 * Ne garde que les parties demandées, dans l'ordre du document. Les paragraphes conservés sont
 * recopiés à l'identique ; un saut de page sépare deux parties qui ne se suivaient pas.
 */
export function extractParts(documentXml: string, parts: LmPart[]): string {
  const open = documentXml.indexOf('<w:body>');
  const close = documentXml.lastIndexOf('</w:body>');
  if (open < 0 || close < 0) throw new Error('Document Word illisible');
  const blocks = topLevelBlocks(documentXml.slice(open + 8, close));
  const bodySect = blocks.length && blocks[blocks.length - 1].startsWith('<w:sectPr') ? blocks.pop()! : '';
  const starts = partStarts(blocks);
  const found = LM_PART_IDS.filter((id) => starts[id] !== undefined).sort((a, b) => starts[a]! - starts[b]!);
  const missing = parts.filter((p) => !found.includes(p));
  if (missing.length) throw new Error(`Partie introuvable dans le modèle Word : ${missing.map((p) => LM_PARTS[p]).join(', ')} (titre « Annexe N : … » attendu)`);
  if (found.every((p) => parts.includes(p))) return documentXml; // document complet : inchangé

  // Plages [début, fin) des parties demandées ; deux parties voisines forment une seule plage
  const ranges: [number, number][] = [];
  for (const [k, id] of found.entries()) {
    if (!parts.includes(id)) continue;
    const from = starts[id]!;
    const to = k + 1 < found.length ? starts[found[k + 1]]! : blocks.length;
    const last = ranges[ranges.length - 1];
    if (last && last[1] === from) last[1] = to;
    else ranges.push([from, to]);
  }
  const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  const kept: string[] = [];
  ranges.forEach(([from, to], n) => {
    let end = to;
    while (end > from && isBreakOnly(blocks[end - 1])) end--; // saut de page de fin : remplacé par le séparateur
    if (n > 0) kept.push(pageBreak);
    kept.push(...blocks.slice(from, end));
  });
  // Mise en page (marges, en-têtes, pieds de page) de la section qui contient la fin du dernier extrait
  const lastEnd = ranges[ranges.length - 1][1];
  let sect = bodySect;
  for (let i = lastEnd; i < blocks.length; i++) {
    const s = sectOf(blocks[i]);
    if (s) {
      sect = s;
      break;
    }
  }
  // Une partie qui commence en cours de section garde l'aspect de ses pages dans le document complet :
  // pas d'en-tête de « première page » (papier à en-tête réservé à la première page de la lettre).
  const first = ranges[0][0];
  if (first > 0 && !sectOf(blocks[first - 1])) {
    let i = first;
    while (i < blocks.length && !sectOf(blocks[i])) i++;
    const governing = i < blocks.length ? sectOf(blocks[i])! : bodySect;
    const plain = governing.replace(/<w:titlePg\s*\/>/, '');
    const k = kept.indexOf(blocks[i]);
    if (k >= 0) kept[k] = kept[k].replace(governing, plain);
    if (sect === governing) sect = plain;
  }
  return documentXml.slice(0, open + 8) + kept.join('') + sect + documentXml.slice(close);
}

/**
 * Pour la conversion PDF (LibreOffice) : les lignes vides placées juste avant un saut de page forcé ne
 * montrent rien dans Word, mais une mise en page à peine différente peut les faire déborder et créer une
 * page blanche. On les retire ; le texte, les tableaux et les sauts de page restent tels quels.
 */
export function compactBeforeBreaks(documentXml: string): string {
  const open = documentXml.indexOf('<w:body>');
  const close = documentXml.lastIndexOf('</w:body>');
  if (open < 0 || close < 0) return documentXml;
  const blocks = topLevelBlocks(documentXml.slice(open + 8, close));
  const blank = (b: string) => b.startsWith('<w:p') && !textOf(b).trim() && !/<w:(drawing|pict|object|fldChar|fldSimple|sectPr|br)\b/.test(b);
  const out: string[] = [];
  for (const b of blocks) {
    if (isBreakOnly(b)) while (out.length && blank(out[out.length - 1])) out.pop();
    out.push(b);
  }
  return documentXml.slice(0, open + 8) + out.join('') + documentXml.slice(close);
}
