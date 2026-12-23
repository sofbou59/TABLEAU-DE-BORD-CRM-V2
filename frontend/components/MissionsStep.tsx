import { SelectAllToggle } from './SelectAllToggle';
import React, { useState } from 'react';
import { ProspectClient, MissionItem } from '../types';
import { getPoleName, POLE_ORDER } from '../utils/poles';
import { formatEuro, calculateTtcMensuel } from '../utils/calculations';
import { UserProfile } from '../utils/userSession';
import { isAccepted } from './AcceptationPanel';
import { ChevronLeft, ArrowRight } from 'lucide-react';

interface Props {
  /** Étape 4 : missions proposées et honoraires. */
  selectedProspect: ProspectClient;
  selectedProspectRef: React.RefObject<ProspectClient>;
  missions: MissionItem[];
  onUpdateProspect: (p: ProspectClient) => void;
  showNotif: (msg: string) => void;
  setActiveStep: (n: number) => void;
  handleToggleMission: (missionId: string) => void;
  updateLatestField: (field: keyof ProspectClient, value: any) => void;
  handleUpdateField: (field: keyof ProspectClient, value: any) => void;
  team: UserProfile[];
}

export const MissionsStep: React.FC<Props> = ({ selectedProspect, selectedProspectRef, missions, onUpdateProspect, showNotif, setActiveStep, handleToggleMission, updateLatestField, handleUpdateField, team }) => {
  // Une liste par pôle (toutes les prestations de la grille) ; « Cochées » rassemble ce qui est déjà retenu
  const [onglet, setOnglet] = useState<string>(() => ((selectedProspect.missionsSelectionnees || []).length ? 'coches' : POLE_ORDER[0]));
  const coches = selectedProspect.missionsSelectionnees || [];
  const affichees = onglet === 'coches' ? missions.filter((m) => coches.includes(m.id)) : missions.filter((m) => (m.pole || m.category) === onglet);
  return (
    <div className="space-y-2 text-xs">
      {!isAccepted(selectedProspect) && (
        <div className="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900">
          Les honoraires évoqués au rendez-vous peuvent être saisis ici ; ils seront définitifs une fois la mission acceptée (étape 3), avant la demande des pièces.
        </div>
      )}
      {(selectedProspect.besoinsIdentifies || []).length > 0 && (
        <div className="p-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Besoins identifiés à l’appel : <strong>{(selectedProspect.besoinsIdentifies || []).map(getPoleName).join(', ')}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              const cur = selectedProspectRef.current;
              const besoins = cur.besoinsIdentifies || [];
              const deja = new Set(cur.missionsSelectionnees || []);
              // Mission principale de chaque pôle (favorite, sinon la première du catalogue)
              for (const pole of besoins) {
                const duPole = missions.filter((m) => m.pole === pole);
                const m = duPole.find((x) => x.isFavorite) || duPole[0];
                if (m) deja.add(m.id);
              }
              updateLatestField('missionsSelectionnees', Array.from(deja));
              showNotif('✓ Missions correspondant aux besoins pré-cochées (modifiables)');
            }}
            className="px-3 py-1.5 bg-blue-600 text-white font-bold rounded-lg"
          >
            Pré-cocher les missions correspondantes
          </button>
        </div>
      )}
      <div className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm text-[#0b192c]">
            Missions et prestations par pôle — tarifs modifiables
          </h3>
          <p className="text-slate-500 text-[11px]">
            Sélectionnez les missions et ajustez chaque tarif annuel à la volée.
          </p>
        </div>

        {/* Affectation du collaborateur comptable */}
        <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-xl border border-slate-200">
          <span className="font-bold text-slate-700 text-xs whitespace-nowrap">
            Collaborateur référent :
          </span>
          <select
            value={selectedProspect.collaborateur}
            onChange={(e) => handleUpdateField('collaborateur', e.target.value)}
            className="p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-blue-700"
          >
            {team.map((u) => (
              <option key={u.id} value={`${u.prenom} ${u.nom}`}>
                {u.prenom} {u.nom} ({u.nom.includes('MOROUCHE') ? 'Expert-Comptable' : u.roleLabel})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Grille des prestations */}
      <SelectAllToggle
        checked={(selectedProspect.missionsSelectionnees || []).filter((id) => missions.some((m) => m.id === id)).length}
        total={missions.length}
        label="Sélectionner toutes les missions"
        onChange={(all) => {
          const list = all ? missions.map((m) => m.id) : [];
          const total = missions.filter((m) => list.includes(m.id)).reduce((acc, m) => acc + m.priceAnnualHT, 0);
          onUpdateProspect({ ...selectedProspect, missionsSelectionnees: list, honoHT: total, ttcMois: calculateTtcMensuel(total) });
        }}
      />
      <div className="flex flex-wrap gap-1">
        {[['coches', `Cochées (${missions.filter((m) => coches.includes(m.id)).length})`], ...POLE_ORDER.map((p) => [p, `${getPoleName(p)} (${missions.filter((m) => (m.pole || m.category) === p).length})`])].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setOnglet(k)} className={`px-3 py-1 rounded-lg font-semibold border ${onglet === k ? 'bg-[#152a4a] text-white border-[#152a4a]' : 'bg-white border-slate-300'}`}>
            {l}
          </button>
        ))}
      </div>
      {onglet === 'coches' && !affichees.length && <p className="text-slate-500">Aucune prestation cochée : choisissez un pôle ci-dessus.</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[52vh] overflow-auto">
        {affichees.map((m) => {
          const isSelected = (selectedProspect.missionsSelectionnees || []).includes(m.id);
          return (
            <div
              key={m.id}
              className={`p-2.5 rounded-xl border transition-all ${
                isSelected
                  ? 'bg-blue-50/70 border-blue-400 ring-2 ring-blue-500/20 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => handleToggleMission(m.id)}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span className="font-bold text-slate-900 text-xs">{m.label}</span>
                </label>

                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    value={m.priceAnnualHT}
                    onChange={(e) => {
                      const newP = parseFloat(e.target.value) || 0;
                      m.priceAnnualHT = newP;
                      handleToggleMission(m.id);
                    }}
                    className="w-20 px-2 py-1 bg-white border border-slate-200 rounded-lg font-mono font-bold text-xs text-right"
                  />
                  <span className="font-bold text-slate-500">€ HT{m.unite ? ` / ${m.unite}` : ' / an'}</span>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 mt-1 pl-5 leading-snug line-clamp-3">
                {m.description}
              </p>
            </div>
          );
        })}
      </div>

      {/* Récapitulatif financier */}
      <div className="bg-gradient-to-r from-blue-900 to-[#0b192c] text-white px-4 py-2.5 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold tracking-wider uppercase text-blue-300">
            HONORAIRES PROPOSÉS AU CLIENT
          </span>
          <h4 className="text-base font-bold text-white mt-0.5">
            {selectedProspect.forme} {selectedProspect.raisonSociale}
          </h4>
          <p className="text-xs text-blue-200/90">
            Règlement lissé en 12 mensualités par prélèvement SEPA au 10 du mois.
          </p>
        </div>

        <div className="flex items-center gap-6 bg-white/10 px-3 py-1.5 rounded-xl border border-white/20">
          <div className="text-right">
            <span className="text-[11px] text-blue-200 block">Total Annuel HT</span>
            <span className="text-xl font-bold font-mono text-white">
              {formatEuro(selectedProspect.honoHT || 0)}
            </span>
          </div>
          <div className="text-right pl-6 border-l border-white/20">
            <span className="text-[11px] text-blue-200 block">Mensualité TTC (/12)</span>
            <span className="text-xl font-bold font-mono text-emerald-300">
              {formatEuro(selectedProspect.ttcMois || 0)} / mois
            </span>
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center pt-2 border-t border-slate-100">
        <button
          onClick={() => setActiveStep(3)}
          className="flex items-center gap-1.5 px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Retour à l’acceptation</span>
        </button>

        <button
          onClick={() => setActiveStep(5)}
          className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm"
        >
          <span>Passer à la demande des pièces</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
);
};
