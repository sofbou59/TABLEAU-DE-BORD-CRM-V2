import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, FileSpreadsheet, FileText, Loader2, XCircle } from 'lucide-react';
import { AcceptationClient, ProspectClient } from '../types';
import { FILES_UPDATED_EVENT } from '../utils/filesApi';

/**
 * Fiche d'acceptation du cabinet (modèle « 1_03 Acceptation et maintien de la mission »), en version courte :
 * chaque question se répond d'un clic. La fiche Excel du cabinet est remplie à l'identique et rangée dans la GED.
 */

type Q = { id: string; label: string; attendu?: string; kind?: 'risque' };

export const ACCEPTATION_SECTIONS: { titre: string; questions: Q[]; si?: (r: Record<string, string>) => boolean }[] = [
  {
    titre: 'Prise de connaissance',
    questions: [{ id: 'connaissance', label: 'Le client a été rencontré pour prendre connaissance de ses besoins et découvrir l’entreprise.', attendu: 'oui' }],
  },
  {
    titre: 'Analyse des risques du client (E : élevé – M : moyen – F : faible)',
    questions: [
      { id: 'risque_activite', label: 'Activité', kind: 'risque' },
      { id: 'risque_juridique', label: 'Caractéristiques juridiques (structure, détenteurs du capital, dirigeants)', kind: 'risque' },
      { id: 'risque_si', label: 'Système d’information (fiabilité, conformité, sécurité)', kind: 'risque' },
      { id: 'risque_orga', label: 'Organisation comptable (fonction comptable, qualification, qualité des travaux)', kind: 'risque' },
      { id: 'risque_historique', label: 'Historique fiscal et social (contrôles fiscaux, contrôles URSSAF)', kind: 'risque' },
    ],
  },
  {
    titre: 'Analyse des besoins : informations collectées',
    questions: [
      { id: 'besoin_repartition', label: 'Répartition des travaux comptables entre le client et le cabinet', attendu: 'oui' },
      { id: 'besoin_volume', label: 'Volume d’écritures comptables', attendu: 'oui' },
      { id: 'besoin_specificites', label: 'Spécificités comptables, fiscales et sociales de l’activité', attendu: 'oui' },
      { id: 'besoin_delais', label: 'Délais spécifiques à respecter', attendu: 'oui' },
    ],
  },
  {
    titre: 'Faisabilité de la mission',
    questions: [
      { id: 'independance', label: 'Le cabinet est indépendant vis-à-vis du client.', attendu: 'oui' },
      { id: 'competence', label: 'Le cabinet a la compétence pour réaliser cette mission.', attendu: 'oui' },
      { id: 'moyens', label: 'Le cabinet a les moyens d’assurer la mission dans de bonnes conditions (délais).', attendu: 'oui' },
    ],
  },
  {
    titre: 'Lutte anti-blanchiment (questionnaire simplifié)',
    questions: [
      { id: 'lcb_coherence', label: 'L’activité, les flux et l’origine des fonds paraissent cohérents et licites.', attendu: 'oui' },
      { id: 'lcb_ppe', label: 'Le dirigeant ou un bénéficiaire effectif est une personne politiquement exposée ou lié à un pays à risque.', attendu: 'non' },
      { id: 'identite', label: 'Un document d’identité du ou des dirigeants a été demandé, reçu et vérifié.', attendu: 'oui' },
    ],
  },
  {
    titre: 'Lettre au confrère',
    questions: [{ id: 'confrere_deja', label: 'Le client fait déjà appel à un professionnel de l’expertise comptable.' }],
  },
  {
    titre: 'Si oui…',
    si: (r) => r.confrere_deja === 'oui',
    questions: [
      { id: 'confrere_lettre', label: 'La lettre au confrère (art. 163 du code de déontologie) a été envoyée.', attendu: 'oui' },
      { id: 'confrere_opposition', label: 'Le confrère s’oppose à notre entrée en fonction ou a formulé des remarques.', attendu: 'non' },
    ],
  },
];

const visibleQuestions = (r: Record<string, string>) => ACCEPTATION_SECTIONS.filter((s) => !s.si || s.si(r)).flatMap((s) => s.questions);

export const isAccepted = (p: ProspectClient) => p.acceptation?.decision === 'acceptee';

/** Points d'attention : risque élevé, réponse différente de celle attendue ; questions sans réponse. */
export function acceptationAlerts(a?: AcceptationClient) {
  const r = a?.reponses || {};
  const qs = visibleQuestions(r);
  return {
    sansReponse: qs.filter((q) => !r[q.id]),
    alertes: qs.filter((q) => (q.kind === 'risque' ? r[q.id] === 'E' : q.attendu && r[q.id] && r[q.id] !== q.attendu)),
  };
}

/** Niveau de risque global (le plus élevé des domaines) → vigilance proposée. */
function suggestedVigilance(r: Record<string, string>): NonNullable<AcceptationClient['vigilance']> {
  const risques = ACCEPTATION_SECTIONS[1].questions.map((q) => r[q.id]);
  if (risques.includes('E') || r.lcb_coherence === 'non' || r.lcb_ppe === 'oui') return 'renforcee';
  if (risques.includes('M') || risques.some((x) => !x)) return 'standard';
  return 'simplifiee';
}

interface Props {
  client: ProspectClient;
  userName: string;
  onUpdate: (c: ProspectClient) => void;
  onAccepted: () => void;
}

export const AcceptationPanel: React.FC<Props> = ({ client, userName, onUpdate, onAccepted }) => {
  const a: AcceptationClient = client.acceptation || { reponses: {} };
  const latest = useRef(client);
  latest.current = client;
  const [xlsxBusy, setXlsxBusy] = useState(false);
  const [xlsxMsg, setXlsxMsg] = useState<string | null>(null);
  const { sansReponse, alertes } = acceptationAlerts(a);
  const vigilance = a.vigilance || suggestedVigilance(a.reponses);
  const decided = a.decision === 'acceptee' || a.decision === 'refusee';

  const patch = (p: Partial<AcceptationClient>, log?: string): ProspectClient => {
    const cur = latest.current;
    const next: ProspectClient = {
      ...cur,
      acceptation: { ...(cur.acceptation || { reponses: {} }), ...p },
      historique: log ? [...(cur.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: log }] : cur.historique,
    };
    latest.current = next;
    onUpdate(next);
    return next;
  };

  const answer = (id: string, v: string) => {
    const reponses = { ...a.reponses, [id]: a.reponses[id] === v ? '' : v };
    const auto = suggestedVigilance(a.reponses);
    patch({ reponses, vigilance: a.vigilance && a.vigilance !== auto ? a.vigilance : suggestedVigilance(reponses) });
  };

  /**
   * Gain de temps : coche « Oui » sur toutes les questions encore sans réponse (réponse habituelle),
   * sauf les deux questions où « Oui » est une alerte (PPE, opposition du confrère), mises à « Non ».
   * Les niveaux de risque (E/M/F) et les questions de fait (client déjà suivi par un confrère) restent à choisir.
   */
  const fillUsual = () => {
    const reponses = { ...a.reponses };
    let n = 0;
    for (const q of visibleQuestions(reponses)) {
      if (!q.attendu || q.kind === 'risque' || reponses[q.id]) continue;
      reponses[q.id] = q.attendu;
      n += 1;
    }
    if (!n) return;
    const auto = suggestedVigilance(a.reponses);
    patch({ reponses, vigilance: a.vigilance && a.vigilance !== auto ? a.vigilance : suggestedVigilance(reponses) }, `Fiche d'acceptation : ${n} réponse(s) habituelle(s) cochée(s) d'un clic par ${userName}`);
  };

  /** Fiche Excel du cabinet remplie et rangée dans la GED (dossier permanent › A). */
  const exportXlsx = async (fiche: AcceptationClient, download: boolean) => {
    setXlsxBusy(true);
    setXlsxMsg(null);
    try {
      const res = await fetch(`/api/documents/${client.id}/acceptation`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: JSON.stringify({ acceptation: fiche, client: [client.forme, client.raisonSociale].filter(Boolean).join(' ') }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
      const blob = await res.blob();
      const name = decodeURIComponent(res.headers.get('x-file-name') || 'Fiche d’acceptation.xlsx');
      if (download) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        URL.revokeObjectURL(url);
      }
      window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId: client.id } }));
      setXlsxMsg(`✓ Fiche Excel du cabinet remplie et rangée dans la GED (Dossier permanent › A) : ${name}`);
    } catch (e: any) {
      setXlsxMsg(`Fiche Excel non générée : ${e.message}`);
    } finally {
      setXlsxBusy(false);
    }
  };

  const decide = (decision: 'acceptee' | 'refusee' | 'en_reflexion') => {
    if (decision === 'acceptee') {
      if (sansReponse.length) return alert(`Répondez d’abord à toutes les questions (${sansReponse.length} sans réponse).`);
      if (alertes.length && !(a.commentaire || '').trim()) {
        return alert('Des points d’attention sont relevés : indiquez dans les observations pourquoi vous acceptez malgré tout (mesures prises).');
      }
    }
    if (decision === 'refusee' && !(a.commentaire || '').trim()) return alert('Indiquez brièvement le motif du refus dans les observations.');
    const labels = { acceptee: 'acceptée', refusee: 'refusée', en_reflexion: 'mise en réflexion' };
    const next = patch(
      { decision, vigilance, decideePar: userName, decideeAt: new Date().toISOString() },
      `Mission ${labels[decision]} par ${userName}${decision !== 'en_reflexion' ? ` (vigilance ${vigilance})` : ''}`,
    );
    if (decision !== 'en_reflexion') exportXlsx(next.acceptation!, false);
    if (decision === 'acceptee') onAccepted();
  };

  const choice = (q: Q, v: string, label: string) => {
    const on = a.reponses[q.id] === v;
    const bad = on && (q.kind === 'risque' ? v === 'E' : q.attendu ? v !== q.attendu : false);
    return (
      <button
        key={v}
        type="button"
        disabled={decided}
        onClick={() => answer(q.id, v)}
        className={`min-w-[36px] px-2 py-0.5 rounded-md border font-bold ${
          on ? (bad ? 'bg-amber-500 border-amber-500 text-white' : 'bg-[#0b192c] border-[#0b192c] text-white') : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
        } disabled:cursor-not-allowed`}
      >
        {label}
      </button>
    );
  };

  let n = 0;
  const sections = ACCEPTATION_SECTIONS.filter((s) => !s.si || s.si(a.reponses));
  const total = sections.reduce((t, s) => t + s.questions.length, 0);
  let cumul = 0;
  const split = sections.findIndex((s) => (cumul += s.questions.length) >= total / 2) + 1;
  const renderSection = (s: (typeof ACCEPTATION_SECTIONS)[number]) => (
        <div key={s.titre} className="border border-slate-200 rounded-xl bg-white break-inside-avoid mb-2">
          <div className="px-3 py-1 bg-slate-50 rounded-t-xl font-bold text-[#1f497d]">{s.titre}</div>
          <div className="divide-y divide-slate-100">
            {s.questions.map((q) => {
              n += 1;
              return (
                <div key={q.id} className="px-3 py-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-slate-800">
                    <strong className="text-slate-400 mr-1">{n}.</strong>
                    {q.label}
                  </span>
                  <span className="flex gap-1.5 shrink-0">
                    {q.kind === 'risque' ? ['E', 'M', 'F'].map((v) => choice(q, v, v)) : [choice(q, 'oui', 'Oui'), choice(q, 'non', 'Non')]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
  );
  return (
    <div className="space-y-2 text-xs">
      <details className="rounded-xl border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer font-bold text-slate-800">Bénéficiaires effectifs · {a.registre || 'À consulter'}</summary>
        <a className="my-2 block text-blue-700" target="_blank" rel="noreferrer" href="https://www.experts-comptables.fr/mon-espace">Consulter via mon espace de l’Ordre ↗</a>
        <fieldset disabled={decided} className="grid gap-3 md:grid-cols-2">
          <label>Résultat<select className="block p-2 border rounded-lg" value={a.registre || ''} onChange={e=>patch({registre:e.target.value})}><option value="">À consulter</option><option>Déclaration obtenue</option><option>Absence de déclaration</option><option>À vérifier</option></select></label>
          <label>Date<input className="block p-2 border rounded-lg" type="date" value={a.consultation||''} onChange={e=>patch({consultation:e.target.value})}/></label>
          <label>Expert ou délégataire<input className="block w-full p-2 border rounded-lg" value={a.operateur||''} onChange={e=>patch({operateur:e.target.value})}/></label>
          <label>Référence GED<input className="block w-full p-2 border rounded-lg" value={a.preuve||''} onChange={e=>patch({preuve:e.target.value})}/></label>
        </fieldset>
      </details>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="font-bold text-sm text-slate-900">Acceptation de la mission</h3>
          <span className="text-slate-500">par l’expert-comptable après le rendez-vous, avant toute demande de documents.</span>
        </div>
        {a.decision && (
          <span
            className={`px-3 py-1.5 rounded-full font-bold flex items-center gap-1.5 ${
              a.decision === 'acceptee' ? 'bg-emerald-100 text-emerald-800' : a.decision === 'refusee' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
            }`}
          >
            {a.decision === 'acceptee' ? <CheckCircle2 className="w-4 h-4" /> : a.decision === 'refusee' ? <XCircle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
            {a.decision === 'acceptee' ? 'Mission acceptée' : a.decision === 'refusee' ? 'Mission refusée' : 'En réflexion'}
            {a.decideeAt && a.decision !== 'en_reflexion' && ` le ${new Date(a.decideeAt).toLocaleDateString('fr-FR')} par ${a.decideePar}`}
          </span>
        )}
      </div>

      {(client.rdvSynthese || client.rdvCompteRendu) && (
        <details className="bg-slate-50 border border-slate-200 rounded-xl p-3">
          <summary className="cursor-pointer font-semibold flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-blue-600" /> Rappel : synthèse du rendez-vous
          </summary>
          <div className="mt-2 whitespace-pre-line text-slate-700">{client.rdvSynthese || client.rdvCompteRendu}</div>
        </details>
      )}

      {!decided && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={fillUsual} className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg">
            ✓ Tout cocher « Oui »
          </button>
          <span className="text-[11px] text-slate-500" title="Les risques E/M/F et « déjà un expert-comptable » restent à choisir. Tout reste modifiable.">
            « Oui » sur les questions sans réponse (PPE et opposition du confrère à « Non »).
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        <div className="space-y-2">{sections.slice(0, split).map(renderSection)}</div>
        <div className="space-y-2">
          {sections.slice(split).map(renderSection)}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-start">
            <label className="space-y-1">
              <span className="font-semibold block">Vigilance (d’après les risques)</span>
              <select disabled={decided} value={vigilance} onChange={(e) => patch({ vigilance: e.target.value as AcceptationClient['vigilance'] })} className="w-full p-1.5 border border-slate-300 rounded-lg bg-white">
                <option value="simplifiee">Simplifiée</option>
                <option value="standard">Standard</option>
                <option value="renforcee">Renforcée</option>
              </select>
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="font-semibold block">Observations (obligatoires si refus ou point d’attention)</span>
              <textarea
                disabled={decided}
                rows={1}
                value={a.commentaire || ''}
                onChange={(e) => patch({ commentaire: e.target.value })}
                className="w-full p-1.5 border border-slate-300 rounded-lg"
                placeholder="Ex. : comptabilité en retard, mise à jour prévue dans la lettre de mission ; vigilance standard."
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2 justify-between items-center">
            <button
              type="button"
              disabled={xlsxBusy}
              onClick={() => exportXlsx(latest.current.acceptation || a, true)}
              className="px-3 py-1.5 border border-emerald-300 text-emerald-800 rounded-lg font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {xlsxBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />} Excel 1_03
            </button>
            <div className="flex flex-wrap gap-2">
              {decided ? (
                <button
                  type="button"
                  onClick={() => window.confirm('Rouvrir la fiche d’acceptation pour la modifier ?') && patch({ decision: 'en_reflexion' }, `Fiche d’acceptation rouverte par ${userName}`)}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold"
                >
                  Modifier la décision
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => decide('en_reflexion')} className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold">
                    Je réfléchis
                  </button>
                  <button type="button" onClick={() => decide('refusee')} className="px-3 py-1.5 border border-rose-300 text-rose-700 rounded-lg font-bold">
                    Je refuse
                  </button>
                  <button type="button" onClick={() => decide('acceptee')} className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold">
                    J’accepte
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {alertes.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" /> {alertes.length} point(s) d’attention
          </div>
          <ul className="list-disc ml-5">
            {alertes.map((q) => (
              <li key={q.id}>{q.kind === 'risque' ? `Risque élevé : ${q.label}` : q.label}</li>
            ))}
          </ul>
        </div>
      )}

      {xlsxMsg && <p className="text-slate-600">{xlsxMsg}</p>}
    </div>
  );
};
