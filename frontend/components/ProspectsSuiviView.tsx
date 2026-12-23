import React, { useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { ProspectClient } from '../types';
import { getServerIdentity } from '../serverSync';
import { getStoredTeamList } from '../utils/userSession';
import { stepDone, WORKFLOW_STAGES } from './CrmProspectsView';

/** Étape déduite des données de la fiche : la première qui n'est pas terminée. */
const etapeCalculee = (p: ProspectClient) => WORKFLOW_STAGES.find((s) => !stepDone(p, s.num))?.num ?? 6;
/**
 * Étape affichée : celle choisie à la main dans le tableau, tant que la fiche n'a pas avancé depuis ; dès que les données
 * font avancer le dossier, l'étape réelle reprend la main.
 */
export const etapeCourante = (p: ProspectClient) => {
  const calc = etapeCalculee(p);
  return p.etapeSuivi && p.etapeSuivi.calcule === calc ? p.etapeSuivi.etape : calc;
};
/** Date de création : l'identifiant d'une fiche est l'heure de sa création. */
export const creeLe = (p: ProspectClient) => (p.id > 1e12 ? new Date(p.id).toISOString().slice(0, 10) : '');
const nom = (p: ProspectClient) => p.raisonSociale || [p.repPrenom, p.repNom].filter(Boolean).join(' ') || 'Sans nom';

type Colonne = number | 'perdu';
const COULEURS = ['bg-sky-50', 'bg-indigo-50', 'bg-violet-50', 'bg-amber-50', 'bg-orange-50', 'bg-emerald-50'];

/**
 * Suivi des prospects en tableau (comme les tickets) : une colonne par étape du parcours, plus « Perdus » ; corbeille
 * restaurable. Chaque fiche se glisse vers une étape, « Perdus » ou la corbeille. Un clic ouvre la fiche à son étape.
 */
export const ProspectsSuiviView: React.FC<{
  prospects: ProspectClient[];
  onUpdate: (p: ProspectClient) => void;
  onDelete: (id: number) => void;
  onOpen: (p: ProspectClient, etape: number) => void;
}> = ({ prospects, onUpdate, onDelete, onOpen }) => {
  const qui = getServerIdentity()?.login || '';
  const [search, setSearch] = useState('');
  const [fCollab, setFCollab] = useState('');
  const [fDu, setFDu] = useState('');
  const [fAu, setFAu] = useState('');
  const [urgents, setUrgents] = useState(false);
  const [corbeille, setCorbeille] = useState(false);
  const [over, setOver] = useState<Colonne | 'corbeille' | null>(null);
  const team = getStoredTeamList();
  const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const base = prospects
    .filter((p) => !p.brouillon && !p.isTestClient && (p.statut === 'PROSPECT' || p.statut === 'PERDU'))
    .filter((p) => !search.trim() || n(`${nom(p)} ${p.repNom || ''} ${p.siren || ''} ${p.villeSiege || ''} ${p.repTel || ''}`).includes(n(search.trim())))
    .filter((p) => {
      if (!fCollab) return true;
      const u = team.find((x) => x.id === fCollab);
      return p.collabFixe === fCollab || p.collabSuppleant === fCollab || (u && [p.collaborateur, p.expertComptable].includes(`${u.prenom} ${u.nom}`.trim()));
    })
    .filter((p) => (!fDu || creeLe(p) >= fDu) && (!fAu || (creeLe(p) && creeLe(p) <= fAu)))
    .filter((p) => !urgents || p.urgent);
  const actifs = base.filter((p) => !p.supprime);
  const supprimes = base.filter((p) => p.supprime);
  const histo = (p: ProspectClient, msg: string) => [...(p.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: `${msg} par ${qui}` }];

  const deposer = (pid: number, cible: Colonne | 'corbeille') => {
    const p = prospects.find((x) => x.id === pid);
    if (!p) return;
    if (cible === 'corbeille') return onUpdate({ ...p, supprime: { at: new Date().toISOString(), par: qui }, urgent: false, historique: histo(p, 'Prospect mis à la corbeille') });
    if (cible === 'perdu') {
      if (p.statut === 'PERDU' && !p.supprime) return;
      const motif = window.prompt('Prospect perdu — motif (facultatif) :', '');
      if (motif === null) return;
      return onUpdate({ ...p, statut: 'PERDU', urgent: false, supprime: undefined, perdu: { at: new Date().toISOString(), par: qui, motif: motif.trim() || undefined }, historique: histo(p, 'Prospect classé perdu') });
    }
    // Vers une étape : réactive le prospect perdu ou supprimé et le place à cette étape
    const label = WORKFLOW_STAGES.find((s) => s.num === cible)?.label || '';
    if (p.statut === 'PROSPECT' && !p.supprime && etapeCourante(p) === cible) return;
    onUpdate({
      ...p,
      statut: 'PROSPECT',
      perdu: undefined,
      supprime: undefined,
      etapeSuivi: { etape: cible, calcule: etapeCalculee(p) },
      historique: histo(p, `${p.statut === 'PERDU' ? 'Prospect réactivé et placé' : p.supprime ? 'Prospect restauré et placé' : 'Prospect déplacé'} à l’étape « ${label} »`),
    });
  };
  const zone = (cible: Colonne | 'corbeille') => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(cible);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      deposer(Number(e.dataTransfer.getData('text/plain')), cible);
    },
  });

  const carte = (p: ProspectClient) => (
    <div
      key={p.id}
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', String(p.id))}
      onClick={() => onOpen(p, p.statut === 'PERDU' ? 1 : etapeCourante(p))}
      className={`bg-white rounded-lg p-2 border-l-4 ${p.urgent ? 'border-l-red-600' : 'border-l-blue-400'} border-y border-r border-slate-200 hover:shadow-md space-y-0.5 cursor-grab`}
    >
      <div className="flex items-center gap-1 flex-wrap">
        {p.urgent && <span className="px-1.5 rounded bg-red-600 text-white font-bold">URGENT</span>}
        {(p.relances?.length || 0) > 0 && <span className="px-1.5 rounded bg-amber-100 text-amber-800 font-bold">Relance ×{p.relances!.length}</span>}
        {creeLe(p) && <span className="text-slate-400">{creeLe(p).split('-').reverse().join('/')}</span>}
      </div>
      <div className="font-semibold text-slate-900">{nom(p)}</div>
      <div className="text-slate-500">{[p.villeSiege, p.collaborateur].filter(Boolean).join(' · ')}</div>
      {p.honoHT ? <div className="text-slate-600">{p.honoHT.toLocaleString('fr-FR')} € HT / an</div> : null}
      {p.statut === 'PERDU' && p.perdu?.motif && <div className="text-rose-700">Motif : {p.perdu.motif}</div>}
    </div>
  );

  const colonnes: { id: Colonne; label: string; list: ProspectClient[]; bg: string }[] = [
    ...WORKFLOW_STAGES.map((s, i) => ({ id: s.num as Colonne, label: s.label, list: actifs.filter((p) => p.statut === 'PROSPECT' && etapeCourante(p) === s.num), bg: COULEURS[i] })),
    { id: 'perdu', label: 'Perdus', list: actifs.filter((p) => p.statut === 'PERDU'), bg: 'bg-slate-100' },
  ];

  return (
    <div className="p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-white border border-slate-200">
        <h2 className="text-base font-bold text-slate-900 mr-2">Suivi des prospects</h2>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, SIREN, ville, téléphone…" className="pl-7 pr-2 py-1.5 border border-slate-300 rounded-lg w-56" />
        </div>
        <select value={fCollab} onChange={(e) => setFCollab(e.target.value)} className="p-1.5 border border-slate-300 rounded">
          <option value="">Tous les collaborateurs</option>
          {team.map((u) => (
            <option key={u.id} value={u.id}>
              {`${u.prenom} ${u.nom}`.trim()}
            </option>
          ))}
        </select>
        <label>
          créé du <input type="date" value={fDu} onChange={(e) => setFDu(e.target.value)} className="p-1 border border-slate-300 rounded" />
        </label>
        <label>
          au <input type="date" value={fAu} onChange={(e) => setFAu(e.target.value)} className="p-1 border border-slate-300 rounded" />
        </label>
        <label className="flex items-center gap-1 font-semibold text-red-700">
          <input type="checkbox" checked={urgents} onChange={(e) => setUrgents(e.target.checked)} /> Urgents
        </label>
        {(search || fCollab || fDu || fAu || urgents) && (
          <button onClick={() => (setSearch(''), setFCollab(''), setFDu(''), setFAu(''), setUrgents(false))} className="px-2 py-1 border border-slate-300 rounded">
            Effacer
          </button>
        )}
        <div
          {...zone('corbeille')}
          onClick={() => setCorbeille(!corbeille)}
          role="button"
          title="Glissez un prospect ici pour le mettre à la corbeille ; cliquez pour l’ouvrir"
          className={`ml-auto px-3 py-1.5 rounded-full border-2 font-semibold flex items-center gap-1 cursor-pointer ${over === 'corbeille' || corbeille ? 'border-rose-600 bg-rose-100 text-rose-900' : 'border-dashed border-rose-300 bg-white text-rose-700'}`}
        >
          <Trash2 className="w-3.5 h-3.5" /> Corbeille ({supprimes.length})
        </div>
      </div>

      {corbeille && (
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
          <div className="font-bold text-rose-800">Prospects supprimés (restaurables)</div>
          {!supprimes.length && <div className="text-slate-500">Corbeille vide.</div>}
          {supprimes.map((p) => (
            <div key={p.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(p.id))} className="flex items-center gap-2 bg-white rounded px-2 py-1 cursor-grab">
              <span className="font-semibold">{nom(p)}</span>
              <span className="text-slate-500">supprimé le {new Date(p.supprime!.at).toLocaleDateString('fr-FR')} par {p.supprime!.par}</span>
              <button onClick={() => onUpdate({ ...p, supprime: undefined, historique: histo(p, 'Prospect restauré') })} className="ml-auto px-2 py-0.5 border border-slate-300 rounded flex items-center gap-1">
                <RotateCcw className="w-3 h-3" /> Restaurer
              </button>
              {!p.numClient && !p.numClientSocial && (
                <button onClick={() => window.confirm(`Supprimer définitivement « ${nom(p)} » et ses notes ?`) && onDelete(p.id)} className="px-2 py-0.5 border border-rose-300 text-rose-700 rounded">
                  Supprimer définitivement
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
        {colonnes.map((c) => (
          <div key={String(c.id)} {...zone(c.id)} className={`${c.bg} rounded-xl p-2 space-y-2 min-h-[300px] border-2 ${over === c.id ? 'border-blue-500' : 'border-transparent'}`}>
            <div className="font-bold px-1 text-slate-800">
              {c.label} ({c.list.length})
            </div>
            {c.list.map(carte)}
          </div>
        ))}
      </div>
      <p className="text-slate-500">Glissez une fiche vers une autre étape, vers « Perdus » ou vers la corbeille (une fiche perdue ou supprimée glissée vers une étape est réactivée). L’étape avance aussi d’elle-même quand la fiche est complétée.</p>
    </div>
  );
};
