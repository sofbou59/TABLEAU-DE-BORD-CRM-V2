import { SelectAllToggle } from './SelectAllToggle';
import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarClock, Play, Plus, Save, Search } from 'lucide-react';
import type { MissionPole } from '../types';
import { getPoleLabel, getPoleName, POLE_ORDER } from '../utils/poles';
import { CabinetAdvancedSettings, DEFAULT_RELANCE_CLOTURE, RelanceClotureSettings } from '../utils/cabinetSettingsStorage';
import { familleOfPiece, getStoredPiecesDemandees, PieceDemandeeConfig, poleOfPiece } from '../utils/piecesConfig';
import { EmailVariablesLibrary } from './CustomEmailTemplatesPanel';
import { api } from '../serverSync';

interface Props {
  settings: CabinetAdvancedSettings;
  onSave: (next: CabinetAdvancedSettings) => void;
  /** Catalogue commun des pièces (Paramètres › 5) : une pièce créée ici y est ajoutée */
  pieces: PieceDemandeeConfig[];
  onPiecesChange: (pieces: PieceDemandeeConfig[]) => void;
}

/**
 * Pièces retenues pour la relance, dans l'ordre choisi. Elles viennent du catalogue commun (toutes familles et
 * tous usages) ; sans choix enregistré : une dizaine de pièces essentielles.
 */
export function relancePieces(cfg: RelanceClotureSettings, catalogue: PieceDemandeeConfig[] = getStoredPiecesDemandees()) {
  if (!cfg.piecesIds) return defaut(catalogue).map((id) => catalogue.find((p) => p.id === id)!);
  return cfg.piecesIds.map((id) => catalogue.find((p) => p.id === id)).filter(Boolean) as PieceDemandeeConfig[];
}

/** Sélection par défaut : une dizaine de pièces essentielles pour établir le bilan (modifiable). */
export const PIECES_CLOTURE_DEFAUT = ['c_releves', 'c_caisse', 'c_stock', 'c_fnp', 'c_fae', 'c_emprunts', 'c_factures_invest', 'c_notes_frais', 'c_km', 'c_pv_ag'];
const defaut = (catalogue: PieceDemandeeConfig[]) => PIECES_CLOTURE_DEFAUT.filter((id) => catalogue.some((p) => p.id === id));

const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Paramètres › Relance avant clôture : délai (J-15 par défaut), modèle d'e-mail et liste des pièces de clôture.
 * Le serveur prépare chaque jour les relances dans la file « E-mails à envoyer » ; le collaborateur fixe les valide en un clic.
 */
export const RelanceCloturePanel: React.FC<Props> = ({ settings, onSave, pieces, onPiecesChange }) => {
  const [cfg, setCfg] = useState<RelanceClotureSettings>({ ...DEFAULT_RELANCE_CLOTURE, ...(settings.relanceCloture || {}) });
  const [focus, setFocus] = useState<'objet' | 'corps'>('corps');
  const [msg, setMsg] = useState<string | null>(null);
  const objetRef = useRef<HTMLInputElement>(null);
  const corpsRef = useRef<HTMLTextAreaElement>(null);
  const catalogue = pieces;
  const ids = (cfg.piecesIds || defaut(catalogue)).filter((id) => catalogue.some((p) => p.id === id));
  // Recherche et filtres, comme le catalogue des pièces
  const [search, setSearch] = useState('');
  const [famille, setFamille] = useState<'' | MissionPole>('');
  const [usage, setUsage] = useState<'' | 'entree' | 'cloture'>('');
  const [vue, setVue] = useState<'toutes' | 'retenues'>('toutes');
  const match = (p: PieceDemandeeConfig) =>
    (!famille || poleOfPiece(p) === famille) &&
    (!usage || (p.contexte || 'entree') === usage) &&
    (vue === 'toutes' || ids.includes(p.id)) &&
    (!search.trim() || normalize(`${p.label} ${p.detail} ${familleOfPiece(p)}`).includes(normalize(search.trim())));
  const ordered = [...(ids.map((id) => catalogue.find((p) => p.id === id)).filter(Boolean) as PieceDemandeeConfig[]), ...catalogue.filter((p) => !ids.includes(p.id))];
  const visibles = ordered.filter(match);
  // Nouvelle pièce : ajoutée au catalogue commun (usage « Préparation des comptes ») et cochée pour la relance
  const [nouvelle, setNouvelle] = useState<{ label: string; detail: string; pole: MissionPole } | null>(null);
  const creer = () => {
    if (!nouvelle?.label.trim()) return;
    const piece: PieceDemandeeConfig = {
      id: `piece_custom_${Date.now()}`,
      label: nouvelle.label.trim(),
      detail: nouvelle.detail.trim() || nouvelle.label.trim(),
      category: nouvelle.pole === 'social' ? 'social' : 'compta',
      pole: nouvelle.pole,
      categoryLabel: getPoleName(nouvelle.pole),
      mandatory: true,
      contexte: 'cloture',
      isCustom: true,
    };
    onPiecesChange([...catalogue, piece]);
    setCfg({ ...cfg, piecesIds: [...ids, piece.id] });
    setNouvelle(null);
    setMsg('✓ Pièce ajoutée au catalogue commun et retenue pour la relance (pensez à enregistrer).');
  };

  const insert = (token: string) => {
    const el = focus === 'objet' ? objetRef.current : corpsRef.current;
    const value = cfg[focus];
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    setCfg({ ...cfg, [focus]: value.slice(0, start) + token + value.slice(end) });
  };
  const toggle = (id: string) => setCfg({ ...cfg, piecesIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  const move = (id: string, dir: -1 | 1) => {
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    setCfg({ ...cfg, piecesIds: next });
  };
  const save = () => {
    if (!cfg.corps.includes('{LISTE_PIECES}') && !window.confirm('Le texte ne contient pas {LISTE_PIECES} : la liste des pièces ne figurera pas dans l’e-mail. Enregistrer quand même ?')) return;
    onSave({ ...settings, relanceCloture: { ...cfg, joursAvant: Math.min(120, Math.max(1, Math.round(cfg.joursAvant) || 15)) } });
    setMsg('✓ Relance avant clôture enregistrée.');
  };
  const runNow = async () => {
    const r = await api('/api/admin/relance-cloture/run', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    setMsg(r.ok ? `✓ Vérification faite : ${d.ajoutees} nouvelle(s) relance(s) ajoutée(s) à la file « E-mails à envoyer ».` : `✗ ${d.error || r.status}`);
  };

  return (
    <div className="p-5 bg-white border border-blue-200 rounded-2xl space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-blue-600" /> Relance avant clôture
          </div>
          <p className="text-slate-500 text-[11px] max-w-3xl">
            Chaque jour, le serveur prépare une relance pour chaque client actif dont la clôture approche. Rien ne part tout seul : l’e-mail
            apparaît dans « E-mails à envoyer » du collaborateur fixe, qui le relit et l’envoie en un clic. Une seule relance par clôture.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={runNow} className="px-3 py-2 border border-slate-300 rounded-lg font-semibold flex items-center gap-1.5">
            <Play className="w-4 h-4" /> Vérifier maintenant
          </button>
          <button onClick={save} className="px-3 py-2 bg-[#152a4a] text-white font-bold rounded-lg flex items-center gap-1.5">
            <Save className="w-4 h-4" /> Enregistrer
          </button>
        </div>
      </div>
      {msg && <div className="p-2.5 rounded-lg bg-slate-100">{msg}</div>}

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} /> Relance activée
        </label>
        <label className="flex items-center gap-2">
          <span className="font-semibold">Préparer la relance</span>
          <input type="number" min={1} max={120} value={cfg.joursAvant} onChange={(e) => setCfg({ ...cfg, joursAvant: Number(e.target.value) })} className="w-20 p-1.5 border border-slate-300 rounded" />
          <span>jours avant la clôture</span>
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-2">
          <label className="block space-y-1">
            <span className="font-semibold">Objet</span>
            <input ref={objetRef} onFocus={() => setFocus('objet')} value={cfg.objet} onChange={(e) => setCfg({ ...cfg, objet: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg" />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold">Texte (la signature est ajoutée automatiquement)</span>
            <textarea ref={corpsRef} onFocus={() => setFocus('corps')} rows={11} value={cfg.corps} onChange={(e) => setCfg({ ...cfg, corps: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg" />
          </label>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">
                Pièces demandées — catalogue commun (Paramètres › 5) : {ids.length} retenue(s)
              </div>
              <div className="flex items-center gap-2">
                <SelectAllToggle
                  checked={visibles.filter((p) => ids.includes(p.id)).length}
                  total={visibles.length}
                  onChange={(all) =>
                    setCfg({ ...cfg, piecesIds: all ? [...ids, ...visibles.filter((p) => !ids.includes(p.id)).map((p) => p.id)] : ids.filter((id) => !visibles.some((p) => p.id === id)) })
                  }
                />
                <button onClick={() => setNouvelle({ label: '', detail: '', pole: 'presentation_comptes' })} className="px-2 py-1 bg-blue-600 text-white rounded-lg font-bold flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Créer une pièce
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher une pièce…" className="pl-7 pr-2 py-1.5 border border-slate-300 rounded-lg w-56" />
              </div>
              <select value={famille} onChange={(e) => setFamille(e.target.value as any)} className="p-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="">Toutes les familles</option>
                {POLE_ORDER.map((f) => (
                  <option key={f} value={f}>
                    {getPoleLabel(f)}
                  </option>
                ))}
              </select>
              <select value={usage} onChange={(e) => setUsage(e.target.value as any)} className="p-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="">Tous les usages</option>
                <option value="cloture">Préparation des comptes</option>
                <option value="entree">Entrée en relation</option>
              </select>
              <select value={vue} onChange={(e) => setVue(e.target.value as any)} className="p-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="toutes">Toutes les pièces</option>
                <option value="retenues">Pièces retenues seulement</option>
              </select>
              <span className="text-slate-500">
                {visibles.length} / {catalogue.length}
              </span>
            </div>
            {nouvelle && (
              <div className="p-2 rounded-lg border border-blue-200 bg-blue-50 flex flex-wrap items-end gap-2">
                <label className="space-y-0.5">
                  <span className="block font-semibold">Nom de la pièce</span>
                  <input autoFocus value={nouvelle.label} onChange={(e) => setNouvelle({ ...nouvelle, label: e.target.value })} className="p-1.5 border border-slate-300 rounded w-64" />
                </label>
                <label className="space-y-0.5 flex-1 min-w-[200px]">
                  <span className="block font-semibold">Détail (facultatif)</span>
                  <input value={nouvelle.detail} onChange={(e) => setNouvelle({ ...nouvelle, detail: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded" />
                </label>
                <label className="space-y-0.5">
                  <span className="block font-semibold">Famille</span>
                  <select value={nouvelle.pole} onChange={(e) => setNouvelle({ ...nouvelle, pole: e.target.value as MissionPole })} className="p-1.5 border border-slate-300 rounded bg-white">
                    {POLE_ORDER.map((f) => (
                      <option key={f} value={f}>
                        {getPoleLabel(f)}
                      </option>
                    ))}
                  </select>
                </label>
                <button onClick={creer} disabled={!nouvelle.label.trim()} className="px-3 py-1.5 bg-blue-600 text-white rounded font-bold disabled:opacity-50">
                  Ajouter
                </button>
                <button onClick={() => setNouvelle(null)} className="px-3 py-1.5 border border-slate-300 rounded font-semibold">
                  Annuler
                </button>
              </div>
            )}
            <div className="max-h-80 overflow-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {visibles.map((p) => {
                const on = ids.includes(p.id);
                return (
                  <div key={p.id} className={`p-1.5 flex items-center gap-2 ${on ? '' : 'opacity-60'}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(p.id)} />
                    <span className="flex-1">{p.label}</span>
                    <span className="text-[10px] text-slate-400">{familleOfPiece(p)}</span>
                    <span className={`text-[10px] px-1 rounded ${p.contexte === 'cloture' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                      {p.contexte === 'cloture' ? 'Comptes' : 'Entrée'}
                    </span>
                    {on && (
                      <>
                        <button onClick={() => move(p.id, -1)} aria-label="Monter">
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => move(p.id, 1)} aria-label="Descendre">
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
              {!visibles.length && <p className="p-2 text-slate-500">Aucune pièce ne correspond à la recherche.</p>}
            </div>
          </div>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
          <EmailVariablesLibrary onInsert={insert} />
        </div>
      </div>
    </div>
  );
};
