import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { ProspectClient } from '../types';
import { api } from '../serverSync';
import { useTickets } from '../utils/ticketsApi';

type Type = 'dossier' | 'echange' | 'note' | 'historique' | 'ticket' | 'fichier';
const TYPES: Record<Type, { label: string; cls: string }> = {
  dossier: { label: 'Fiche', cls: 'bg-blue-100 text-blue-800' },
  echange: { label: 'Échange', cls: 'bg-emerald-100 text-emerald-800' },
  note: { label: 'Notes / synthèse', cls: 'bg-violet-100 text-violet-800' },
  historique: { label: 'Historique', cls: 'bg-slate-100 text-slate-700' },
  ticket: { label: 'Ticket', cls: 'bg-orange-100 text-orange-800' },
  fichier: { label: 'Document (GED)', cls: 'bg-amber-100 text-amber-800' },
};
interface Resultat {
  type: Type;
  dossier?: ProspectClient;
  titre: string;
  extrait: string;
  date?: string;
}
const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const nom = (p: ProspectClient) => [p.forme, p.raisonSociale].filter(Boolean).join(' ') || `${p.repPrenom || ''} ${p.repNom || ''}`.trim() || `Dossier ${p.id}`;

/** Extrait autour du mot trouvé. */
function extrait(texte: string, q: string): string | null {
  const i = norm(texte).indexOf(q);
  if (i < 0) return null;
  const a = Math.max(0, i - 70);
  return `${a > 0 ? '…' : ''}${texte.slice(a, i + q.length + 110).replace(/\s+/g, ' ')}${i + q.length + 110 < texte.length ? '…' : ''}`;
}

/**
 * Recherche d'un mot dans tout l'outil : fiches, registre des échanges, notes et synthèses, historique, tickets et
 * noms des documents de la GED — sur les seuls dossiers que la personne voit. Filtrable par type et par dossier.
 */
export const RechercheView: React.FC<{ prospects: ProspectClient[]; dossierInitial?: number; onOpen: (p: ProspectClient) => void }> = ({ prospects, dossierInitial, onOpen }) => {
  const [q, setQ] = useState('');
  const [type, setType] = useState<'' | Type>('');
  const [dossierId, setDossierId] = useState<string>(dossierInitial ? String(dossierInitial) : '');
  const [fichiers, setFichiers] = useState<Resultat[]>([]);
  const [busy, setBusy] = useState(false);
  const { tickets } = useTickets();
  const nq = norm(q.trim());

  useEffect(() => {
    if (nq.length < 2) return setFichiers([]);
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await api(`/api/recherche/fichiers?q=${encodeURIComponent(q.trim())}${dossierId ? `&dossier=${dossierId}` : ''}`);
        const d = r.ok ? await r.json() : [];
        setFichiers(d.map((f: any) => ({ type: 'fichier', dossier: prospects.find((p) => p.id === f.dossierId), titre: f.name, extrait: `Rubrique ${f.folder}`, date: f.addedAt })));
      } finally {
        setBusy(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [nq, dossierId]);

  const resultats = useMemo(() => {
    if (nq.length < 2) return [];
    const out: Resultat[] = [];
    const scope = dossierId ? prospects.filter((p) => String(p.id) === dossierId) : prospects;
    for (const p of scope) {
      const fiche = [p.raisonSociale, p.forme, p.repNom, p.repPrenom, p.repTel, p.repMail, p.siren, p.siret, p.numClient, p.activite, p.villeSiege, p.codeApe].filter(Boolean).join(' · ');
      const e0 = extrait(fiche, nq);
      if (e0) out.push({ type: 'dossier', dossier: p, titre: nom(p), extrait: e0 });
      for (const e of p.echanges || []) {
        const x = extrait(`${e.resume} ${e.notes || ''} ${e.interlocuteur || ''}`, nq);
        if (x) out.push({ type: 'echange', dossier: p, titre: `Échange du ${e.date.split('-').reverse().join('/')}`, extrait: x, date: e.date });
      }
      const org: any = p.organisation || {};
      for (const [label, v] of [
        ['Notes d’appel', p.callNotes],
        ['Synthèse d’appel', p.callSynthese],
        ['Compte rendu de RDV', (p as any).rdvCompteRendu],
        ['Synthèse de RDV', (p as any).rdvSynthese],
        ['Particularités', org.particularites],
        ['Points de vigilance', org.vigilance],
        ['Synthèse du dossier', p.syntheseDossier?.texte],
      ] as [string, unknown][]) {
        const x = typeof v === 'string' ? extrait(v, nq) : null;
        if (x) out.push({ type: 'note', dossier: p, titre: label, extrait: x });
      }
      for (const h of p.historique || []) {
        const x = extrait(h.msg || '', nq);
        if (x) out.push({ type: 'historique', dossier: p, titre: h.at, extrait: x });
      }
    }
    for (const t of tickets) {
      if (dossierId && String(t.dossierId) !== dossierId) continue;
      const x = extrait(`${t.titre} ${t.description} ${t.commentaires.map((c) => c.texte).join(' ')}`, nq);
      if (x) out.push({ type: 'ticket', dossier: prospects.find((p) => p.id === t.dossierId), titre: `Ticket #${t.numero} — ${t.titre}`, extrait: x, date: t.majLe });
    }
    return out;
  }, [nq, dossierId, prospects, tickets]);

  const tous = [...resultats, ...fichiers].filter((r) => !type || r.type === type);
  const compte = (t: Type) => [...resultats, ...fichiers].filter((r) => r.type === t).length;

  return (
    <div className="p-6 space-y-3 text-xs">
      <h2 className="text-lg font-bold text-slate-900">Recherche</h2>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[280px] max-w-xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Un mot, un nom, un numéro… (conversations, notes, tickets, documents)" className="w-full pl-8 p-2.5 border border-slate-300 rounded-xl text-sm" />
        </div>
        <select value={dossierId} onChange={(e) => setDossierId(e.target.value)} className="p-2 border border-slate-300 rounded-xl max-w-[260px]">
          <option value="">Tous les dossiers</option>
          {[...prospects]
            .sort((a, b) => nom(a).localeCompare(nom(b)))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {nom(p)}
              </option>
            ))}
        </select>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => setType('')} className={`px-2.5 py-1 rounded-full font-semibold ${!type ? 'bg-[#152a4a] text-white' : 'bg-white border border-slate-300'}`}>
          Tout ({resultats.length + fichiers.length})
        </button>
        {(Object.keys(TYPES) as Type[]).map((t) => (
          <button key={t} onClick={() => setType(t)} className={`px-2.5 py-1 rounded-full font-semibold ${type === t ? 'bg-[#152a4a] text-white' : `${TYPES[t].cls}`}`}>
            {TYPES[t].label} ({compte(t)})
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        {tous.slice(0, 300).map((r, i) => (
          <button key={i} onClick={() => r.dossier && onOpen(r.dossier)} className="w-full text-left p-2.5 bg-white border border-slate-200 rounded-lg hover:border-blue-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-1.5 rounded font-semibold ${TYPES[r.type].cls}`}>{TYPES[r.type].label}</span>
              {r.dossier && <span className="font-bold">{nom(r.dossier)}</span>}
              <span className="text-slate-500">{r.titre}</span>
            </div>
            <div className="mt-1 text-slate-700">{r.extrait}</div>
          </button>
        ))}
        {nq.length >= 2 && !tous.length && !busy && <p className="text-slate-500">Aucun résultat.</p>}
        {nq.length < 2 && <p className="text-slate-500">Tapez au moins 2 caractères.</p>}
      </div>
    </div>
  );
};
