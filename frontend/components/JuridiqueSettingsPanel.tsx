import React, { useEffect, useState } from 'react';
import { Gavel, Save } from 'lucide-react';
import { CabinetAdvancedSettings, saveStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { fetchPrestations, Prestation } from '../utils/tempsApi';
import { titreOperations, typesJuridiques } from '../utils/juridique';

/**
 * Paramètres › Opérations juridiques : pour chaque prestation du pôle juridique (produits Pennylane), les étapes à suivre
 * et les pièces à recueillir (une par ligne). Les nouvelles opérations reprennent ces listes ; celles en cours ne changent pas.
 */
export const JuridiqueSettingsPanel: React.FC<{ settings: CabinetAdvancedSettings; setSettings: (s: CabinetAdvancedSettings) => void; showSaveSuccess: (m: string) => void }> = ({
  settings,
  setSettings,
  showSaveSuccess,
}) => {
  const [prestations, setPrestations] = useState<Prestation[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetchPrestations().then(setPrestations).catch((e) => setErr(e.message));
  }, []);
  const types = typesJuridiques(prestations);
  const set = (id: string, champ: 'etapes' | 'pieces', texte: string) => {
    const t = types.find((x) => x.prestation.id === id)!;
    const cur = settings.juridiqueTypes?.[id] || { etapes: t.etapes, pieces: t.pieces };
    setSettings({ ...settings, juridiqueTypes: { ...(settings.juridiqueTypes || {}), [id]: { ...cur, [champ]: texte.split('\n').map((l) => l.trim()).filter(Boolean) } } });
  };
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Gavel className="w-5 h-5 text-violet-600" /> {titreOperations()} — étapes et pièces
        </h3>
        <button
          onClick={() => {
            saveStoredAdvancedSettings(settings);
            showSaveSuccess(`${titreOperations()} : réglages enregistrés.`);
          }}
          className="px-3 py-1.5 bg-[#152a4a] text-white rounded-lg font-bold flex items-center gap-1"
        >
          <Save className="w-3.5 h-3.5" /> Enregistrer
        </button>
      </div>
      <p className="text-slate-500">
        Les opérations proposées sont les prestations de la grille ({titreOperations() === 'Contrats & avenants' ? 'pôle social : contrats, avenants, ruptures' : 'pôle juridique'}), avec leur prix. Une ligne par étape ou par pièce ; les
        opérations déjà ouvertes gardent leur liste.
      </p>
      {err && <p className="p-2 rounded bg-rose-50 text-rose-800">{err}</p>}
      {types.map((t) => (
        <details key={t.prestation.id} className="border border-slate-200 rounded-lg">
          <summary className="p-2 font-semibold cursor-pointer">
            {t.prestation.libelle} <span className="text-slate-400 font-normal">— {t.etapes.length} étapes, {t.pieces.length} pièces, {t.prestation.prixHT} € HT</span>
          </summary>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-2">
            <label className="space-y-1">
              <span className="font-semibold block">Étapes</span>
              <textarea rows={7} value={t.etapes.join('\n')} onChange={(e) => set(t.prestation.id, 'etapes', e.target.value)} className="w-full p-1.5 border border-slate-300 rounded" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Pièces à recueillir</span>
              <textarea rows={7} value={t.pieces.join('\n')} onChange={(e) => set(t.prestation.id, 'pieces', e.target.value)} className="w-full p-1.5 border border-slate-300 rounded" />
            </label>
          </div>
        </details>
      ))}
    </div>
  );
};
