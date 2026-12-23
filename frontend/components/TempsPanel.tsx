import React, { useEffect, useState } from 'react';
import { Loader2, Send, Trash2 } from 'lucide-react';
import { ProspectClient } from '../types';
import { getServerIdentity } from '../serverSync';
import { nomDe } from '../utils/me';
import { getPoleLabel } from '../utils/poles';
import { Personne, expertParDefaut, fetchPersonnes } from '../utils/ticketsApi';
import { Prestation, TEMPS_STATUTS, Temps, facturerTemps, fetchPrestations, fetchTemps, saisirTemps, soumettreTemps, supprimerTemps } from '../utils/tempsApi';

const fr = (d: string) => d.split('-').reverse().join('/');
const eur = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;

/**
 * Temps du dossier : prestations cochées (actes de paie Silae, temps passé) avec quantité, envoi en validation
 * à l'expert par ticket ; une fois validés, facture créée dans le Pennylane du cabinet (statut réel affiché).
 */
export const TempsPanel: React.FC<{ client: ProspectClient; onSave: (c: ProspectClient) => void }> = ({ client, onSave }) => {
  const me = getServerIdentity()?.profileId || '';
  const seesAll = Boolean(getServerIdentity()?.seesAll);
  const [prestations, setPrestations] = useState<Prestation[]>([]);
  const [temps, setTemps] = useState<Temps[]>([]);
  const [personnes, setPersonnes] = useState<Personne[]>([]);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [qte, setQte] = useState<Record<string, string>>({});
  const [validateur, setValidateur] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const reload = () => fetchTemps(client.id).then(setTemps).catch((e) => setMsg(`✗ ${e.message}`));
  useEffect(() => {
    fetchPrestations().then(setPrestations).catch(() => setPrestations([]));
    fetchPersonnes()
      .then((p) => {
        setPersonnes(p);
        setValidateur(expertParDefaut(p.filter((x) => x.profileId !== me)));
      })
      .catch(() => undefined);
    reload();
  }, [client.id]);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(null);
    try {
      const m = await fn();
      if (m) setMsg(m);
      await reload();
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const cochees = Object.entries(qte).filter(([, v]) => Number(v.replace(',', '.')) > 0);
  const enregistrer = () =>
    run('saisie', async () => {
      await saisirTemps(
        client.id,
        date,
        cochees.map(([prestationId, v]) => ({ prestationId, quantite: Number(v.replace(',', '.')) })),
      );
      setQte({});
      return '✓ Temps enregistrés.';
    });
  const mesBrouillons = temps.filter((t) => t.profileId === me && (t.statut === 'saisi' || t.statut === 'refuse'));
  const aFacturer = temps.filter((t) => t.statut === 'valide');

  const actives = prestations.filter((p) => p.actif);
  const poles = [...new Set(actives.map((p) => p.pole))];

  return (
    <div className="space-y-4 text-xs">
      <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">Saisir mes temps du</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="p-1.5 border border-slate-300 rounded" />
          <label className="ml-auto flex items-center gap-1">
            N° dossier Silae
            <input value={client.silaeDossierId || ''} onChange={(e) => onSave({ ...client, silaeDossierId: e.target.value.trim() })} className="p-1 border border-slate-300 rounded w-28" />
          </label>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {poles.map((pole) => (
            <div key={pole} className="space-y-1">
              <div className="font-semibold text-slate-600">{getPoleLabel(pole)}</div>
              {actives
                .filter((p) => p.pole === pole)
                .map((p) => {
                  const v = qte[p.id] ?? '';
                  const on = v !== '';
                  return (
                    <label key={p.id} className={`flex items-center gap-2 p-1 rounded ${on ? 'bg-blue-50' : ''}`}>
                      <input type="checkbox" checked={on} onChange={(e) => setQte({ ...qte, [p.id]: e.target.checked ? '1' : '' })} />
                      <span className="flex-1">{p.libelle}</span>
                      {on && (
                        <input
                          value={v}
                          onChange={(e) => setQte({ ...qte, [p.id]: e.target.value })}
                          className="w-14 p-0.5 border border-slate-300 rounded text-right"
                          title={p.unite === 'heure' ? 'Heures (ex. 1,5)' : 'Nombre'}
                        />
                      )}
                      <span className="text-slate-400 w-20 text-right">{p.prixHT ? `${eur(p.prixHT)}/${p.unite === 'heure' ? 'h' : 'u'}` : 'prix à définir'}</span>
                    </label>
                  );
                })}
            </div>
          ))}
        </div>
        <button onClick={enregistrer} disabled={busy !== null || !cochees.length} className="px-3 py-1.5 bg-[#152a4a] text-white rounded-lg font-bold disabled:opacity-50">
          Enregistrer ({cochees.length})
        </button>
      </div>

      {mesBrouillons.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200">
          <span className="font-semibold">{mesBrouillons.length} saisie(s) à envoyer en validation à</span>
          <select value={validateur} onChange={(e) => setValidateur(e.target.value)} className="p-1 border border-slate-300 rounded">
            {personnes
              .filter((p) => p.profileId !== me && (p.admin || p.poste !== 'collaborateur'))
              .map((p) => (
              <option key={p.profileId} value={p.profileId}>
                {nomDe(p.profileId)}
              </option>
            ))}
          </select>
          <button
            onClick={() => run('soumettre', async () => `✓ Ticket #${(await soumettreTemps(mesBrouillons.map((t) => t.id), validateur)).ticket.numero} envoyé pour validation.`)}
            disabled={busy !== null || !validateur}
            className="px-3 py-1.5 bg-amber-600 text-white rounded-lg font-bold flex items-center gap-1"
          >
            <Send className="w-3.5 h-3.5" /> Envoyer en validation (ticket)
          </button>
        </div>
      )}
      {seesAll && aFacturer.length > 0 && (
        <button
          onClick={() =>
            run('facturer', async () => (await facturerTemps(aFacturer.map((t) => t.id))).facturation.map((f) => `${f.ok ? '✓' : '✗'} ${f.detail}`).join(' | '))
          }
          disabled={busy !== null}
          className="px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-bold"
        >
          Facturer dans Pennylane les temps validés ({aFacturer.length})
        </button>
      )}
      {seesAll && (
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2">
            Identifiant client Pennylane Q3 Expertise
            <input value={client.pennylaneClientId || ''} onChange={(e) => onSave({ ...client, pennylaneClientId: e.target.value.trim() })} className="p-1 border border-slate-300 rounded w-40" />
          </label>
          <label className="flex items-center gap-2">
            Identifiant client Pennylane Q3 Social (actes du pôle social)
            <input value={client.pennylaneClientIdSocial || ''} onChange={(e) => onSave({ ...client, pennylaneClientIdSocial: e.target.value.trim() })} className="p-1 border border-slate-300 rounded w-40" />
          </label>
        </div>
      )}
      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
      {msg && <p className={`p-2 rounded ${msg.startsWith('✗') ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-900'}`}>{msg}</p>}

      <table className="w-full text-left">
        <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-200">
          <tr>
            <th className="p-1">Date</th>
            <th className="p-1">Qui</th>
            <th className="p-1">Prestation</th>
            <th className="p-1 text-right">Qté</th>
            <th className="p-1 text-right">Montant HT</th>
            <th className="p-1">Statut</th>
            <th className="p-1"></th>
          </tr>
        </thead>
        <tbody>
          {[...temps]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((t) => (
              <tr key={t.id} className="border-b border-slate-100">
                <td className="p-1">{fr(t.date)}</td>
                <td className="p-1">{nomDe(t.profileId)}</td>
                <td className="p-1">{t.libelle}</td>
                <td className="p-1 text-right">{t.quantite}</td>
                <td className="p-1 text-right">{eur(t.quantite * t.prixHT)}</td>
                <td className="p-1">
                  <span className={`px-1.5 rounded font-semibold ${TEMPS_STATUTS[t.statut].cls}`}>{TEMPS_STATUTS[t.statut].label}</span>
                  {t.motifRefus && <span className="ml-1 text-rose-700">{t.motifRefus}</span>}
                  {t.factureErreur && t.statut === 'valide' && <span className="ml-1 text-amber-700">{t.factureErreur}</span>}
                </td>
                <td className="p-1 text-right">
                  {t.profileId === me && (t.statut === 'saisi' || t.statut === 'refuse') && (
                    <button onClick={() => run('del', async () => void (await supprimerTemps(t.id)))} aria-label="Supprimer">
                      <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          {!temps.length && (
            <tr>
              <td colSpan={7} className="p-2 text-slate-500">
                Aucun temps saisi sur ce dossier.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};
