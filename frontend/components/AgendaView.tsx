import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCog, ChevronLeft, ChevronRight, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { getStoredTeamList } from '../utils/userSession';
import { apiJson, getServerIdentity } from '../serverSync';
import { createCalendarEvent, deleteCalendarEventByUid, isOutlookSendConfigured } from '../utils/outlookMail';

interface Calendrier {
  id: string;
  nom: string;
  couleur: string;
  profileId: string;
  email: string;
}
interface Evt {
  cal: string;
  uid: string;
  titre: string;
  lieu?: string;
  debut: string;
  fin: string;
  journee: boolean;
}

const HEURE_DEBUT = 7;
const HEURE_FIN = 20;
const PX_HEURE = 40;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lundi = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
const premierDuMois = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const n = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const minutes = (local: string) => Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
const CLE_FILTRE = 'q3_agenda_filtre';

/**
 * Agenda partagé : calendriers Outlook publiés de chaque salarié et des ressources (salle de réception…), fusionnés sur
 * une semaine. Chacun voit son calendrier par défaut et coche ceux des autres (ex. savoir si la salle est prise).
 */
export const AgendaView: React.FC = () => {
  const me = getServerIdentity()?.profileId || '';
  const [cals, setCals] = useState<Calendrier[]>([]);
  const [coches, setCoches] = useState<string[] | null>(null);
  const [semaine, setSemaine] = useState(() => lundi(new Date()));
  const [vue, setVue] = useState<'jour' | 'semaine' | 'mois'>('semaine');
  const [jourSel, setJourSel] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); });
  const [mois, setMois] = useState(() => premierDuMois(new Date()));
  const [search, setSearch] = useState('');
  const [ouvert, setOuvert] = useState<Evt | null>(null);
  const [nouveau, setNouveau] = useState<{ titre: string; date: string; heure: string; duree: number; lieu: string; teams: boolean; agenda: string; invites: string[] } | null>(null);
  const [monAgenda, setMonAgenda] = useState<{ url: string; email: string; couleur: string; urlFin?: string } | null>(null);
  const team = getStoredTeamList().filter((u) => u.email && u.id !== me);
  const [masques, setMasques] = useState<string[]>([]);
  const [recharger, setRecharger] = useState(0);
  const [evts, setEvts] = useState<Evt[]>([]);
  const [erreurs, setErreurs] = useState<{ cal: string; detail: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiJson('/api/agenda/calendriers')
      .then((l: Calendrier[]) => {
        setCals(l);
        let saved: string[] | null = null;
        try {
          saved = JSON.parse(localStorage.getItem(CLE_FILTRE) || 'null');
        } catch {
          /* filtre non mémorisé */
        }
        // Par défaut : mon calendrier + les ressources partagées (salle…)
        setCoches(saved?.filter((id) => l.some((c) => c.id === id)) ?? l.filter((c) => c.profileId === me || !c.profileId).map((c) => c.id));
      })
      .catch((e) => setMsg(e.message));
  }, []);
  useEffect(() => {
    if (coches) localStorage.setItem(CLE_FILTRE, JSON.stringify(coches));
  }, [coches]);

  const jours = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(semaine.getFullYear(), semaine.getMonth(), semaine.getDate() + i)), [semaine]);
  // Vue mois : 6 semaines à partir du lundi qui précède le 1er
  const joursMois = useMemo(() => {
    const l = lundi(mois);
    return Array.from({ length: 42 }, (_, i) => new Date(l.getFullYear(), l.getMonth(), l.getDate() + i));
  }, [mois]);
  // Vue jour : une seule colonne ; vue semaine : sept
  const colonnes = vue === 'jour' ? [jourSel] : jours;
  const periode = vue === 'mois' ? [joursMois[0], joursMois[41]] : [colonnes[0], colonnes[colonnes.length - 1]];
  useEffect(() => {
    if (!cals.length) return;
    let actuel = true; // ignore la réponse d'une semaine déjà quittée
    setBusy(true);
    setMsg(null);
    apiJson(`/api/agenda/evenements?du=${iso(periode[0])}&au=${iso(periode[1])}${recharger ? '&frais=1' : ''}`)
      .then((d) => {
        if (!actuel) return;
        setEvts(d.evenements);
        setErreurs(d.erreurs);
      })
      .catch((e) => setMsg(e.message))
      .finally(() => actuel && setBusy(false));
    return () => {
      actuel = false;
    };
  }, [semaine, mois, vue, jourSel, cals.length, recharger]);

  const couleur = (id: string) => cals.find((c) => c.id === id)?.couleur || '#64748b';
  const nomCal = (id: string) => cals.find((c) => c.id === id)?.nom || '';
  const visibles = evts
    .filter((e) => coches?.includes(e.cal) && !masques.includes(`${e.cal}${e.uid}`))
    .filter((e) => !search.trim() || n(`${e.titre} ${e.lieu || ''}`).includes(n(search.trim())));
  const decaler = (k: number) =>
    vue === 'mois'
      ? setMois(new Date(mois.getFullYear(), mois.getMonth() + k, 1))
      : vue === 'jour'
        ? setJourSel(new Date(jourSel.getFullYear(), jourSel.getMonth(), jourSel.getDate() + k))
        : setSemaine(new Date(semaine.getFullYear(), semaine.getMonth(), semaine.getDate() + 7 * k));
  // Clic sur un créneau libre : nouveau rendez-vous à cette date et cette heure (comme dans Outlook)
  const ouvrirCreneau = (d: Date, heure: number) => {
    if (!isOutlookSendConfigured()) return setMsg('Pour créer un rendez-vous depuis l’agenda, reliez d’abord Outlook (Paramètres › Connexions › Outlook).');
    setNouveau({ titre: '', date: iso(d), heure: `${String(heure).padStart(2, '0')}:00`, duree: 60, lieu: '', teams: false, agenda: '', invites: [] });
  };
  const [maintenant, setMaintenant] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setMaintenant(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const monCal = (calId: string) => cals.find((c) => c.id === calId)?.profileId === me;
  // Agenda modifiable depuis l'outil : le sien (compte Outlook connecté) ou une boîte dont l'adresse est renseignée
  const boiteDe = (calId: string) => (monCal(calId) ? undefined : cals.find((c) => c.id === calId)?.email || undefined);
  const modifiable = (calId: string) => monCal(calId) || Boolean(boiteDe(calId));
  const ouvrirMonAgenda = () =>
    apiJson('/api/agenda/mon-calendrier')
      .then((c) => setMonAgenda({ url: '', email: c?.email || getServerIdentity()?.login || '', couleur: c?.couleur || '#2563eb', urlFin: c?.urlFin }))
      .catch((e) => setMsg(`✗ ${e.message}`));
  const enregistrerMonAgenda = async () => {
    try {
      await apiJson('/api/agenda/mon-calendrier', { method: 'POST', body: JSON.stringify(monAgenda) });
      setMonAgenda(null);
      setMsg('✓ Votre agenda est relié et partagé avec l’équipe.');
      setCals(await apiJson('/api/agenda/calendriers'));
      setRecharger((x) => x + 1);
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    }
  };
  const ajouter = async () => {
    if (!nouveau?.titre.trim() || !nouveau.date) return setMsg('Titre et date obligatoires.');
    setBusy(true);
    try {
      const r = await createCalendarEvent({
        subject: nouveau.titre.trim(),
        startLocal: `${nouveau.date}T${nouveau.heure}:00`,
        durationMinutes: nouveau.duree,
        location: nouveau.lieu.trim() || undefined,
        teams: nouveau.teams,
        boite: nouveau.agenda ? boiteDe(nouveau.agenda) : undefined,
        invites: nouveau.invites,
      });
      setNouveau(null);
      setMsg(
        `✓ Rendez-vous ajouté${nouveau.agenda && boiteDe(nouveau.agenda) ? ` à l’agenda « ${nomCal(nouveau.agenda)} »` : ' à votre agenda Outlook'}${r.joinUrl ? ' (réunion Teams créée)' : ''}${nouveau.invites.length ? `, invitation envoyée à ${nouveau.invites.length} personne(s)` : ''}. Il apparaîtra ici dès qu’Outlook aura mis à jour les calendriers publiés (quelques minutes).`,
      );
    } catch (e: any) {
      setMsg(`✗ Rendez-vous non créé : ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  const supprimer = async (e: Evt) => {
    if (!window.confirm(`Supprimer « ${e.titre} » de l’agenda « ${nomCal(e.cal)} » ?${e.uid ? ' (un rendez-vous répétitif est supprimé en entier)' : ''}`)) return;
    setBusy(true);
    try {
      await deleteCalendarEventByUid(e.uid, boiteDe(e.cal));
      setMasques((m) => [...m, `${e.cal}${e.uid}`]);
      setOuvert(null);
      setMsg('✓ Rendez-vous supprimé de l’agenda Outlook.');
    } catch (er: any) {
      setMsg(`✗ Suppression impossible : ${er.message}`);
    } finally {
      setBusy(false);
    }
  };
  const aujourdhui = iso(new Date());

  return (
    <div className="p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold text-slate-900 mr-2">Agenda</h2>
        <button onClick={() => decaler(-1)} className="p-1.5 rounded border border-slate-300 bg-white" aria-label="Semaine précédente">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button onClick={() => { const d = new Date(); setSemaine(lundi(d)); setMois(premierDuMois(d)); setJourSel(new Date(d.getFullYear(), d.getMonth(), d.getDate())); }} className="px-3 py-1.5 rounded border border-slate-300 bg-white font-semibold">
          Aujourd’hui
        </button>
        <button onClick={() => decaler(1)} className="p-1.5 rounded border border-slate-300 bg-white" aria-label="Semaine suivante">
          <ChevronRight className="w-4 h-4" />
        </button>
        <span className="font-semibold">
          {vue === 'mois'
            ? mois.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
            : vue === 'jour'
              ? jourSel.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
              : `Semaine du ${jours[0].toLocaleDateString('fr-FR')} au ${jours[6].toLocaleDateString('fr-FR')}`}
        </span>
        <div className="flex rounded-lg border border-slate-300 overflow-hidden">
          {(
            [
              ['jour', 'Jour'],
              ['semaine', 'Semaine'],
              ['mois', 'Mois'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => {
                const ref = vue === 'mois' ? mois : vue === 'jour' ? jourSel : semaine;
                if (k === 'mois') setMois(premierDuMois(ref));
                else if (k === 'jour') setJourSel(vue === 'semaine' && lundi(new Date()).getTime() === semaine.getTime() ? new Date(new Date().setHours(0, 0, 0, 0)) : ref);
                else setSemaine(lundi(ref));
                setVue(k);
              }}
              className={`px-3 py-1.5 font-semibold ${vue === k ? 'bg-[#152a4a] text-white' : 'bg-white'}`}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un rendez-vous…" className="pl-7 pr-2 py-1.5 border border-slate-300 rounded-lg w-52" />
        </div>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        <button onClick={() => setRecharger((x) => x + 1)} className="px-2 py-1.5 rounded border border-slate-300 bg-white">
          Actualiser
        </button>
        <button
          onClick={() => setNouveau({ titre: '', date: iso(new Date()), heure: '09:00', duree: 60, lieu: '', teams: false, agenda: '', invites: [] })}
          disabled={!isOutlookSendConfigured()}
          title={isOutlookSendConfigured() ? 'Ajouter un rendez-vous dans votre calendrier Outlook' : 'Outlook non configuré (Paramètres › Connexions › Outlook)'}
          className="ml-auto px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold flex items-center gap-1 disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" /> Nouveau rendez-vous
        </button>
        <button onClick={ouvrirMonAgenda} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold flex items-center gap-1" title="Relier le calendrier publié de votre boîte Outlook">
          <CalendarCog className="w-3.5 h-3.5" /> Mon agenda
        </button>
      </div>

      {!cals.length && !msg && (
        <p className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
          Aucun calendrier relié. Chacun relie le sien avec « Mon agenda » ; un administrateur ajoute les autres (salle…) dans Paramètres › Connexions & API › Agendas partagés.
        </p>
      )}
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
      {search.trim() && (
        <div className="p-2 rounded-lg bg-white border border-slate-200 max-h-40 overflow-auto">
          <div className="font-semibold mb-1">{visibles.length} rendez-vous trouvé(s) sur la période affichée</div>
          {visibles.map((e) => (
            <button key={`${e.cal}${e.uid}${e.debut}`} onClick={() => setOuvert(e)} className="block w-full text-left hover:bg-slate-50 px-1">
              <span className="inline-block w-2 h-2 rounded-sm mr-1" style={{ background: couleur(e.cal) }} />
              {e.debut.slice(0, 10).split('-').reverse().join('/')} {e.journee ? '' : e.debut.slice(11)} — {e.titre} <span className="text-slate-400">({nomCal(e.cal)})</span>
            </button>
          ))}
        </div>
      )}

      {cals.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {cals.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-white cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(coches?.includes(c.id))}
                onChange={(e) => setCoches((cur) => (e.target.checked ? [...(cur || []), c.id] : (cur || []).filter((x) => x !== c.id)))}
              />
              <span className="w-3 h-3 rounded-sm" style={{ background: c.couleur }} />
              {c.nom}
              {c.profileId === me && <span className="text-slate-400">(moi)</span>}
            </label>
          ))}
          <button onClick={() => setCoches(cals.map((c) => c.id))} className="px-2 py-1 rounded border border-slate-300 font-semibold">
            Tout voir
          </button>
        </div>
      )}
      {erreurs.length > 0 && (
        <p className="p-2 rounded bg-amber-50 text-amber-900">
          Calendrier(s) non lu(s) : {erreurs.map((e) => `${nomCal(e.cal)} (${e.detail})`).join(' · ')}
        </p>
      )}

      {vue === 'mois' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="grid grid-cols-7">
            {['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map((j) => (
              <div key={j} className="p-1 text-center font-bold border-b border-slate-100">
                {j}
              </div>
            ))}
            {joursMois.map((d) => {
              const du = visibles.filter((e) => (e.journee ? e.debut.slice(0, 10) <= iso(d) && e.fin.slice(0, 10) > iso(d) : e.debut.slice(0, 10) === iso(d)));
              return (
                <div key={iso(d)} className={`border-t border-l border-slate-100 p-0.5 h-24 overflow-hidden ${d.getMonth() !== mois.getMonth() ? 'bg-slate-50 text-slate-400' : ''}`}>
                  <button
                    onClick={() => (setJourSel(d), setVue('jour'))}
                    className={`text-[11px] font-bold px-1 rounded ${iso(d) === aujourdhui ? 'bg-blue-600 text-white' : ''}`}
                  >
                    {d.getDate()}
                  </button>
                  {du.slice(0, 4).map((e) => (
                    <button key={`${e.cal}${e.uid}${e.debut}`} onClick={() => setOuvert(e)} className="block w-full text-left px-1 rounded text-white truncate mt-0.5" style={{ background: couleur(e.cal) }} title={`${nomCal(e.cal)} — ${e.titre}`}>
                      {e.journee ? '' : `${e.debut.slice(11)} `}
                      {e.titre}
                    </button>
                  ))}
                  {du.length > 4 && <div className="text-[10px] text-slate-500 px-1">+ {du.length - 4} autre(s)</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {vue !== 'mois' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="grid" style={{ gridTemplateColumns: `48px repeat(${colonnes.length}, 1fr)` }}>
            <div />
            {colonnes.map((d) => (
              <div key={iso(d)} className={`p-1.5 text-center font-bold border-l border-slate-100 ${iso(d) === aujourdhui ? 'bg-blue-50 text-blue-800' : ''}`}>
                {d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })}
              </div>
            ))}
            {/* Journées entières */}
            <div className="text-[10px] text-slate-400 p-1 border-t border-slate-100">jour</div>
            {colonnes.map((d) => (
              <div key={iso(d)} className="border-l border-t border-slate-100 p-0.5 space-y-0.5 min-h-[22px]">
                {visibles
                  .filter((e) => e.journee && e.debut.slice(0, 10) <= iso(d) && e.fin.slice(0, 10) > iso(d))
                  .map((e) => (
                    <div key={`${e.cal}${e.uid}${e.debut}`} onClick={() => setOuvert(e)} role="button" className="px-1 rounded text-white truncate cursor-pointer" style={{ background: couleur(e.cal) }} title={`${nomCal(e.cal)} — ${e.titre}`}>
                      {e.titre}
                    </div>
                  ))}
              </div>
            ))}
            {/* Heures */}
            <div className="border-t border-slate-100">
              {Array.from({ length: HEURE_FIN - HEURE_DEBUT }, (_, h) => (
                <div key={h} className="text-[10px] text-slate-400 text-right pr-1" style={{ height: PX_HEURE }}>
                  {HEURE_DEBUT + h} h
                </div>
              ))}
            </div>
            {colonnes.map((d) => {
              const du = visibles.filter((e) => !e.journee && e.debut.slice(0, 10) === iso(d));
              return (
                <div key={iso(d)} className="relative border-l border-t border-slate-100" style={{ height: PX_HEURE * (HEURE_FIN - HEURE_DEBUT) }}>
                  {Array.from({ length: HEURE_FIN - HEURE_DEBUT }, (_, h) => (
                    <div key={h} onClick={() => ouvrirCreneau(d, HEURE_DEBUT + h)} title="Nouveau rendez-vous à cette heure" className="border-b border-slate-100 hover:bg-blue-50 cursor-pointer" style={{ height: PX_HEURE }} />
                  ))}
                  {iso(d) === aujourdhui && maintenant.getHours() >= HEURE_DEBUT && maintenant.getHours() < HEURE_FIN && (
                    <div className="absolute left-0 right-0 h-0.5 bg-red-500 z-10 pointer-events-none" style={{ top: ((maintenant.getHours() * 60 + maintenant.getMinutes() - HEURE_DEBUT * 60) / 60) * PX_HEURE }} />
                  )}
                  {du.map((e, i) => {
                    const top = Math.max(0, ((minutes(e.debut) - HEURE_DEBUT * 60) / 60) * PX_HEURE);
                    const fin = e.fin.slice(0, 10) === iso(d) ? minutes(e.fin) : HEURE_FIN * 60;
                    const h = Math.min(PX_HEURE * (HEURE_FIN - HEURE_DEBUT) - top, Math.max(16, ((fin - Math.max(minutes(e.debut), HEURE_DEBUT * 60)) / 60) * PX_HEURE));
                    // Chevauchements : les événements simultanés se partagent la largeur
                    const meme = du.filter((x) => x.debut < e.fin && x.fin > e.debut);
                    const rang = meme.indexOf(e);
                    return (
                      <div
                        key={`${e.cal}${e.uid}${e.debut}${i}`}
                        onClick={() => setOuvert(e)}
                        role="button"
                        className="absolute rounded px-1 text-white overflow-hidden leading-tight cursor-pointer"
                        style={{ top, height: h, left: `${(rang / meme.length) * 100}%`, width: `${100 / meme.length}%`, background: couleur(e.cal) }}
                        title={`${nomCal(e.cal)}\n${e.debut.slice(11)} – ${e.fin.slice(11)} ${e.titre}${e.lieu ? `\n${e.lieu}` : ''}`}
                      >
                        <span className="font-bold">{e.debut.slice(11)}</span> {e.titre}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {ouvert && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setOuvert(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div className="text-base font-bold">{ouvert.titre}</div>
              <button onClick={() => setOuvert(null)} aria-label="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <span className="inline-block w-2.5 h-2.5 rounded-sm mr-1" style={{ background: couleur(ouvert.cal) }} />
              {nomCal(ouvert.cal)}
            </div>
            <div>
              {ouvert.debut.slice(0, 10).split('-').reverse().join('/')}
              {ouvert.journee ? ' (journée entière)' : ` de ${ouvert.debut.slice(11)} à ${ouvert.fin.slice(11)}`}
            </div>
            {ouvert.lieu && <div>Lieu : {ouvert.lieu}</div>}
            {modifiable(ouvert.cal) ? (
              <button onClick={() => supprimer(ouvert)} disabled={busy} className="px-3 py-1.5 border border-rose-300 text-rose-700 rounded-lg font-bold flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> Supprimer de l’agenda Outlook
              </button>
            ) : (
              <p className="text-slate-500">Adresse de cette boîte non renseignée (Paramètres › Agendas partagés) : à modifier par son propriétaire dans Outlook.</p>
            )}
          </div>
        </div>
      )}

      {monAgenda && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 w-full max-w-lg space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-base font-bold">Mon agenda (partagé avec l’équipe)</div>
              <button onClick={() => setMonAgenda(null)} aria-label="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              Dans Outlook (outlook.fr ou Microsoft 365) : ⚙ Paramètres › Calendrier › Calendriers partagés › <strong>Publier un calendrier</strong> › « Peut
              afficher tous les détails » › Publier › copier le lien <strong>ICS</strong>. Si vous changez d’adresse e-mail, refaites-le avec la nouvelle boîte.
            </p>
            {monAgenda.urlFin && <p className="text-emerald-700">Agenda déjà relié (…{monAgenda.urlFin}) : un nouveau lien le remplace.</p>}
            <input value={monAgenda.url} onChange={(e) => setMonAgenda({ ...monAgenda, url: e.target.value })} placeholder="https://outlook.live.com/owa/calendar/…/calendar.ics" className="w-full p-2 border border-slate-300 rounded font-mono" />
            <div className="flex gap-2 items-center">
              <input value={monAgenda.email} onChange={(e) => setMonAgenda({ ...monAgenda, email: e.target.value })} placeholder="Adresse de ma boîte" className="flex-1 p-2 border border-slate-300 rounded" />
              <input type="color" value={monAgenda.couleur} onChange={(e) => setMonAgenda({ ...monAgenda, couleur: e.target.value })} aria-label="Couleur" className="h-9 w-12" />
            </div>
            <div className="flex justify-end gap-2">
              {monAgenda.urlFin && (
                <button
                  onClick={() =>
                    window.confirm('Retirer votre agenda de l’agenda partagé ?') &&
                    apiJson('/api/agenda/mon-calendrier', { method: 'DELETE' })
                      .then(async () => (setMonAgenda(null), setCals(await apiJson('/api/agenda/calendriers'))))
                      .catch((e) => setMsg(`✗ ${e.message}`))
                  }
                  className="px-3 py-1.5 border border-rose-300 text-rose-700 rounded-lg mr-auto"
                >
                  Retirer
                </button>
              )}
              <button onClick={() => setMonAgenda(null)} className="px-3 py-1.5 border border-slate-300 rounded-lg">
                Annuler
              </button>
              <button onClick={enregistrerMonAgenda} disabled={!monAgenda.url.trim()} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {nouveau && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-base font-bold">Nouveau rendez-vous (mon calendrier Outlook)</div>
              <button onClick={() => setNouveau(null)} aria-label="Fermer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input value={nouveau.titre} onChange={(e) => setNouveau({ ...nouveau, titre: e.target.value })} placeholder="Objet du rendez-vous" className="w-full p-2 border border-slate-300 rounded" autoFocus />
            <div className="flex gap-2">
              <input type="date" value={nouveau.date} onChange={(e) => setNouveau({ ...nouveau, date: e.target.value })} className="p-2 border border-slate-300 rounded" />
              <input type="time" step={900} value={nouveau.heure} onChange={(e) => setNouveau({ ...nouveau, heure: e.target.value })} className="p-2 border border-slate-300 rounded" />
              <select value={nouveau.duree} onChange={(e) => setNouveau({ ...nouveau, duree: Number(e.target.value) })} className="p-2 border border-slate-300 rounded">
                {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
            </div>
            <label className="block">
              <span className="font-semibold">Agenda</span>
              <select value={nouveau.agenda} onChange={(e) => setNouveau({ ...nouveau, agenda: e.target.value })} className="w-full p-2 border border-slate-300 rounded">
                <option value="">Mon agenda (compte Outlook connecté)</option>
                {cals
                  .filter((c) => c.profileId !== me && c.email)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nom} ({c.email})
                    </option>
                  ))}
              </select>
            </label>
            {team.length > 0 && (
              <div>
                <span className="font-semibold">Inviter (le rendez-vous arrive dans leur agenda)</span>
                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1">
                  {team.map((u) => (
                    <label key={u.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={nouveau.invites.includes(u.email)}
                        onChange={(e) => setNouveau({ ...nouveau, invites: e.target.checked ? [...nouveau.invites, u.email] : nouveau.invites.filter((x) => x !== u.email) })}
                      />
                      {u.prenom} {u.nom}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <input value={nouveau.lieu} onChange={(e) => setNouveau({ ...nouveau, lieu: e.target.value })} placeholder="Lieu (facultatif, ex. salle de réception)" className="w-full p-2 border border-slate-300 rounded" />
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={nouveau.teams} onChange={(e) => setNouveau({ ...nouveau, teams: e.target.checked })} /> Réunion Teams
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setNouveau(null)} className="px-3 py-1.5 border border-slate-300 rounded-lg">
                Annuler
              </button>
              <button onClick={ajouter} disabled={busy} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold">
                Ajouter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
