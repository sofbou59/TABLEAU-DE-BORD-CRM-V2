/**
 * Tableau de répartition des travaux (annexe 1 de la lettre de mission).
 *
 * Le tableau est lu directement dans le modèle Word du cabinet : chaque ligne de tâche a trois cases
 * (Cabinet / Client / Autres intervenants) et une périodicité (M, T, A, P, ND). Le CRM peut ainsi
 * proposer les mêmes tâches pour chaque client, et les adapter d'un clic avant la génération.
 */

export interface LmTask {
  key: string;
  section: string;
  label: string;
  cabinet: boolean;
  client: boolean;
  autres: boolean;
  periodicite: string;
}

export type LmTaskOverride = Partial<Pick<LmTask, 'cabinet' | 'client' | 'autres' | 'periodicite'>>;

export const PERIODICITES = ['M', 'T', 'A', 'P', 'ND'];

const textOf = (xml: string) =>
  xml
    .replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"');

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

const slug = (s: string) =>
  clean(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

/** Position du tableau de répartition dans document.xml (premier tableau contenant « REPARTITION DES TRAVAUX »). */
function findTable(xml: string): { start: number; end: number } | null {
  const re = /<w:tbl>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    // fin du tableau en tenant compte d'éventuels tableaux imbriqués
    let depth = 0;
    const tag = /<w:tbl>|<\/w:tbl>/g;
    tag.lastIndex = m.index;
    let t: RegExpExecArray | null;
    let end = -1;
    while ((t = tag.exec(xml))) {
      depth += t[0] === '<w:tbl>' ? 1 : -1;
      if (depth === 0) {
        end = t.index + t[0].length;
        break;
      }
    }
    if (end < 0) return null;
    if (/R[EÉ]PARTITION DES TRAVAUX/i.test(textOf(xml.slice(m.index, end)))) return { start: m.index, end };
    re.lastIndex = end;
  }
  return null;
}

const rowsOf = (tbl: string) => [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((r) => ({ xml: r[0], index: r.index! }));
const cellsOf = (row: string) => [...row.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => ({ xml: c[0], index: c.index! }));
const isChecked = (cell: string) => /☒/.test(textOf(cell)) || /<w14:checked w14:val="(1|true)"\/>/.test(cell);
const hasBox = (cell: string) => /[☒☐]/.test(textOf(cell));

/** Parcourt les lignes de tâches du tableau ; `visit` peut renvoyer un nouveau XML de ligne. */
function walk(xml: string, visit: (task: LmTask, row: string, cells: { xml: string; index: number }[]) => string | void): string {
  const pos = findTable(xml);
  if (!pos) return xml;
  const tbl = xml.slice(pos.start, pos.end);
  let section = '';
  const seen = new Map<string, number>();
  let out = '';
  let last = 0;
  for (const row of rowsOf(tbl)) {
    const cells = cellsOf(row.xml);
    if (cells.length < 5) continue;
    const label = clean(textOf(cells[0].xml));
    const boxes = cells.slice(1, 4).every((c) => hasBox(c.xml));
    if (!label) continue;
    if (!boxes) {
      if (/^\d/.test(label)) section = label;
      continue;
    }
    let key = slug(label);
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    if (n > 1) key = `${key}-${n}`;
    const task: LmTask = {
      key,
      section,
      label,
      cabinet: isChecked(cells[1].xml),
      client: isChecked(cells[2].xml),
      autres: isChecked(cells[3].xml),
      periodicite: clean(textOf(cells[4].xml)) || 'ND',
    };
    const replaced = visit(task, row.xml, cells);
    if (typeof replaced === 'string' && replaced !== row.xml) {
      out += tbl.slice(last, row.index) + replaced;
      last = row.index + row.xml.length;
    }
  }
  if (!last) return xml;
  return xml.slice(0, pos.start) + out + tbl.slice(last) + xml.slice(pos.end);
}

/** Tâches et réglages par défaut tels qu'ils figurent dans le modèle Word. */
export function parseLmTasks(xml: string): LmTask[] {
  const tasks: LmTask[] = [];
  walk(xml, (t) => {
    tasks.push(t);
  });
  return tasks;
}

const setBox = (cell: string, on: boolean) =>
  cell
    .replace(/[☒☐]/g, on ? '☒' : '☐')
    .replace(/<w14:checked w14:val="[^"]*"\/>/g, `<w14:checked w14:val="${on ? 1 : 0}"/>`);

function setText(cell: string, value: string): string {
  let first = true;
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const out = cell.replace(/<w:t(\s[^>]*)?>[\s\S]*?<\/w:t>/g, (_m, attrs = '') => {
    if (!first) return `<w:t${attrs}></w:t>`;
    first = false;
    return `<w:t${attrs}>${escaped}</w:t>`;
  });
  return first ? cell : out;
}

/** Applique les choix du dossier (cases et périodicité) au tableau du document. */
export function applyLmTasks(xml: string, overrides: Record<string, LmTaskOverride>): string {
  if (!overrides || !Object.keys(overrides).length) return xml;
  return walk(xml, (task, row, cells) => {
    const o = overrides[task.key];
    if (!o) return;
    const next = { ...task, ...o };
    const parts = [
      next.cabinet !== task.cabinet ? setBox(cells[1].xml, Boolean(next.cabinet)) : cells[1].xml,
      next.client !== task.client ? setBox(cells[2].xml, Boolean(next.client)) : cells[2].xml,
      next.autres !== task.autres ? setBox(cells[3].xml, Boolean(next.autres)) : cells[3].xml,
      next.periodicite !== task.periodicite && PERIODICITES.includes(String(next.periodicite)) ? setText(cells[4].xml, String(next.periodicite)) : cells[4].xml,
    ];
    let out = '';
    let last = 0;
    cells.slice(1, 5).forEach((c, i) => {
      out += row.slice(last, c.index) + parts[i];
      last = c.index + c.xml.length;
    });
    return out + row.slice(last);
  });
}

/** Nettoie les choix reçus du navigateur. */
export function sanitizeOverrides(raw: unknown): Record<string, LmTaskOverride> {
  const out: Record<string, LmTaskOverride> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, any>).slice(0, 200)) {
    if (!/^[a-z0-9-]{1,70}$/.test(k) || !v || typeof v !== 'object') continue;
    const o: LmTaskOverride = {};
    for (const f of ['cabinet', 'client', 'autres'] as const) if (typeof v[f] === 'boolean') o[f] = v[f];
    if (PERIODICITES.includes(v.periodicite)) o.periodicite = v.periodicite;
    out[k] = o;
  }
  return out;
}
