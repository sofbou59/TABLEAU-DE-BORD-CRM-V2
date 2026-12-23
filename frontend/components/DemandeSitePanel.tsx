import React, { useMemo, useState } from 'react';
import { Globe } from 'lucide-react';
import { MissionItem, ProspectClient } from '../types';
import { calculateTtcMensuel } from '../utils/calculations';
import { getPoleLabel } from '../utils/poles';

/** Missions proposées d'après les besoins cochés sur le site : missions favorites de chaque pôle (sinon la 1re). */
export function missionsProposees(besoins: string[], missions: MissionItem[]): MissionItem[] {
  const poles = besoins.length ? besoins : ['presentation_comptes'];
  return poles.flatMap((pole) => {
    const du = missions.filter((m) => m.pole === pole);
    const fav = du.filter((m) => m.isFavorite);
    return fav.length ? fav : du.slice(0, 1);
  });
}

/**
 * Prospect arrivé par un site internet : honoraires proposés d'après la grille des prestations ; l'expert
 * ajuste si besoin et accepte en un clic. La fiche passe alors à la demande de pièces puis à la lettre de mission.
 */
export const DemandeSitePanel: React.FC<{
  prospect: ProspectClient;
  missions: MissionItem[];
  auteur: string;
  onAccept: (updated: ProspectClient) => void;
}> = ({ prospect, missions, auteur, onAccept }) => {
  const d = (prospect as any).demandeSite as { recueLe: string; message?: string; besoins?: string[]; accepteeLe?: string; acceptePar?: string };
  const proposees = useMemo(() => missionsProposees(d.besoins || [], missions), [d.besoins, missions]);
  const total = proposees.reduce((s, m) => s + m.priceAnnualHT, 0);
  const [hono, setHono] = useState(String(total));
  if (!d) return null;
  const accept = () => {
    const h = Math.max(0, Math.round(Number(hono.replace(',', '.')) || 0));
    if (!h && !window.confirm('Honoraires à 0 € : accepter quand même ?')) return;
    onAccept({
      ...prospect,
      missionsSelectionnees: proposees.map((m) => m.id),
      honoHT: h,
      ttcMois: calculateTtcMensuel(h),
      stage: Math.max(prospect.stage || 0, 5) as any,
      demandeSite: { ...d, accepteeLe: new Date().toISOString(), acceptePar: auteur },
      historique: [...(prospect.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `Client accepté sans rendez-vous (demande du site) par ${auteur} — honoraires ${h} € HT/an` }],
    } as ProspectClient);
  };
  return (
    <div className="p-3 rounded-xl border-2 border-cyan-300 bg-cyan-50 text-xs space-y-2">
      <div className="font-bold flex items-center gap-1.5">
        <Globe className="w-4 h-4 text-cyan-700" /> Demande reçue par le site le {new Date(d.recueLe).toLocaleDateString('fr-FR')}
        {d.accepteeLe && <span className="ml-2 px-2 rounded bg-emerald-600 text-white">Accepté le {new Date(d.accepteeLe).toLocaleDateString('fr-FR')} par {d.acceptePar}</span>}
      </div>
      {d.message && <p className="whitespace-pre-wrap bg-white p-2 rounded">{d.message}</p>}
      <div>
        Besoins : {(d.besoins || []).map(getPoleLabel).join(', ') || 'non précisés'} · CA {prospect.caEstime || '—'} € · effectif {prospect.effectif ?? '—'} · écritures {prospect.nbrEcritures || '—'}
      </div>
      {!d.accepteeLe && (
        <>
          <div>
            Missions proposées (grille des prestations) : {proposees.map((m) => `${m.label} (${m.priceAnnualHT} €)`).join(' + ') || 'aucune'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label>
              Honoraires annuels HT{' '}
              <input value={hono} onChange={(e) => setHono(e.target.value)} className="w-24 p-1 border border-slate-300 rounded text-right" /> €
            </label>
            <button onClick={accept} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold">
              Accepter le client (sans rendez-vous)
            </button>
          </div>
          <p className="text-slate-600">Ensuite : demande de pièces (étape 5) puis lettre de mission et signature Yousign (étape 6), chacune avec son statut réel.</p>
        </>
      )}
    </div>
  );
};
