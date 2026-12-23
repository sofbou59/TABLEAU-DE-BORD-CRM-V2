import React, { useState } from 'react';
import { HardDrive, Loader2, RefreshCw } from 'lucide-react';
import { CabinetAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { ImportBddPanel } from './ImportBddPanel';

interface Props {
  structure: 'compta' | 'social';
  settings: CabinetAdvancedSettings;
  onChange: (next: CabinetAdvancedSettings) => void;
}

/** Paramètres › 2 : NAS et BDD d'une structure (Q3 Expertise ou Q3 Social) — liens, test réel, import de la BDD. */
export const NasStructurePanel: React.FC<Props> = ({ structure, settings, onChange }) => {
  const social = structure === 'social';
  const nom = social ? settings.socialStructureName || 'Q3 Social' : 'Q3 Expertise';
  const [test, setTest] = useState<{ nas: { ok: boolean; detail: string }; bdd: { ok: boolean; detail: string } } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tester = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/onboarding/test-nas?structure=${structure}`, { credentials: 'same-origin' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
      setTest(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const input = 'w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-900';
  return (
    <div className="space-y-6">
      <div className={`bg-white border rounded-2xl p-6 shadow-2xs space-y-4 text-xs ${social ? 'border-purple-200' : 'border-slate-200'}`}>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <HardDrive className={`w-5 h-5 ${social ? 'text-purple-600' : 'text-emerald-600'}`} /> {nom} — NAS et BDD
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1">
            <span className="font-bold text-slate-700 block">Adresse réseau du NAS (dossiers clients)</span>
            <input
              value={(social ? settings.nasAddressSocial : settings.nasAddress) || ''}
              onChange={(e) => onChange(social ? { ...settings, nasAddressSocial: e.target.value } : { ...settings, nasAddress: e.target.value })}
              placeholder={social ? '\\\\NAS\\Paie\\Dossiers\\' : '\\\\NAS\\99-COMMUN\\Clients\\'}
              className={input}
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-700 block">Chemin de la BDD Excel</span>
            <input
              value={(social ? settings.bddExcelPathSocial : settings.bddExcelPath) || ''}
              onChange={(e) => onChange(social ? { ...settings, bddExcelPathSocial: e.target.value } : { ...settings, bddExcelPath: e.target.value })}
              placeholder={social ? 'Z:\\PAIE\\BDD PAIE.xlsm' : 'Z:\\99-COMMUN\\BDD.xlsm'}
              className={input}
            />
          </label>
        </div>
        <p className="text-[11px] text-slate-500">
          Ces chemins sont affichés dans les dossiers (liens à copier). L’écriture réelle se fait par le serveur, qui doit voir le NAS : variables{' '}
          <code>{social ? 'NAS_ROOT_SOCIAL' : 'NAS_ROOT'}</code> et <code>{social ? 'BDD_EXCEL_PATH_SOCIAL' : 'BDD_EXCEL_PATH'}</code> du fichier .env. Pensez à
          « Enregistrer tous les paramètres » en haut de page.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={tester} disabled={busy} className="px-3 py-2 bg-emerald-700 text-white font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Tester l’accès réel du serveur
          </button>
        </div>
        {error && <p className="text-rose-700 font-semibold">{error}</p>}
        {test && (
          <div className="space-y-1">
            <p className={test.nas.ok ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
              {test.nas.ok ? '✓' : '✗'} NAS : {test.nas.detail}
            </p>
            <p className={test.bdd.ok ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
              {test.bdd.ok ? '✓' : '✗'} BDD : {test.bdd.detail}
            </p>
          </div>
        )}
      </div>
      <ImportBddPanel structure={structure} />
    </div>
  );
};
