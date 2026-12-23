import React, { useState } from 'react';
import { Landmark, Loader2 } from 'lucide-react';
import { ProspectClient } from '../types';
import { isIbanValid, isMaskedIban } from '../utils/calculations';
import { RibField } from './RibField';
import { api, flushWrites } from '../serverSync';
import { buildLmValues } from '../utils/lmValues';
import { getStoredTeamList } from '../utils/userSession';
import { fetchLmTypes, lmTypeFor } from '../utils/lmTypes';
import { FILES_UPDATED_EVENT } from '../utils/filesApi';

/**
 * Coordonnées bancaires du dossier (compte prélevé pour les honoraires) : IBAN masqué, « Afficher » journalisé,
 * changement de compte contrôlé (mod 97) puis chiffré par le serveur ; l'ancien IBAN reste dans le journal d'audit
 * et le mandat SEPA est signalé à renvoyer.
 */
export const RibPanel: React.FC<{ client: ProspectClient; onSave: (c: ProspectClient) => void }> = ({ client, onSave }) => {
  const [iban, setIban] = useState(client.iban || '');
  const [bic, setBic] = useState(client.codeBic || '');
  const [banque, setBanque] = useState(client.banqueNom || '');
  const [key, setKey] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Mandat SEPA seul (annexe 4 de la LM), généré avec le nouveau RIB (déchiffré par le serveur) et rangé dans la GED
  const genererSepa = async () => {
    setBusy(true);
    setMsg(null);
    try {
      // Le serveur lit le RIB dans sa base : on y envoie d'abord le compte qui vient d'être enregistré
      if (!(await flushWrites())) throw new Error('le nouveau RIB n’a pas pu être enregistré sur le serveur');
      const lmType = lmTypeFor(client, await fetchLmTypes())?.id;
      const res = await api(`/api/documents/${client.id}/lettre-de-mission`, {
        method: 'POST',
        body: JSON.stringify({ values: buildLmValues(client, getStoredTeamList()), taches: client.lmTaches || {}, lmType, parties: ['sepa'] }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
      const name = decodeURIComponent(res.headers.get('x-file-name') || 'Mandat SEPA.docx');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId: client.id } }));
      setMsg(`✓ ${name} généré et rangé dans la GED. Envoi en signature : Mandats & LM › Mandat SEPA seul.`);
    } catch (e: any) {
      setMsg(`✗ Mandat SEPA non généré : ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  const changed = iban !== (client.iban || '') || bic !== (client.codeBic || '') || banque !== (client.banqueNom || '');
  const save = () => {
    if (iban && !isMaskedIban(iban) && !isIbanValid(iban)) return setMsg('✗ IBAN invalide (clé de contrôle).');
    onSave({
      ...client,
      iban,
      codeBic: bic.toUpperCase().replace(/\s/g, ''),
      banqueNom: banque,
      historique: [...(client.historique || []), { at: new Date().toLocaleString('fr-FR'), msg: 'Coordonnées bancaires modifiées' }],
    });
    setKey((k) => k + 1);
    setMsg('✓ Enregistré (chiffré sur le serveur). Générez maintenant le nouveau mandat SEPA.');
  };
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-2 shadow-2xs text-xs space-y-1">
      <div className="font-bold uppercase tracking-wide flex items-center gap-1.5">
        <Landmark className="w-4 h-4 text-blue-600" /> Coordonnées bancaires (prélèvement des honoraires)
      </div>
      <div className="grid grid-cols-1 md:grid-cols-6 gap-2 items-end">
        <div className="md:col-span-2">
          <span className="font-semibold block">IBAN</span>
          <RibField key={key} clientId={client.id} value={iban} onChange={setIban} />
        </div>
        <label>
          <span className="font-semibold block">BIC</span>
          <input value={bic} onChange={(e) => setBic(e.target.value)} className="w-full p-1.5 border border-slate-300 rounded font-mono" />
        </label>
        <label>
          <span className="font-semibold block">Banque</span>
          <input value={banque} onChange={(e) => setBanque(e.target.value)} className="w-full p-1.5 border border-slate-300 rounded" />
        </label>
        <div className="md:col-span-2 flex flex-wrap items-center gap-2">
        <button
          onClick={save}
          disabled={!changed}
          title="Changement de banque : « Modifier », nouvel IBAN, puis enregistrer. L’ancien compte reste tracé dans le journal d’audit."
          className="px-3 py-1.5 bg-[#152a4a] text-white rounded font-bold disabled:opacity-40"
        >
          Enregistrer le compte
        </button>
        <button onClick={genererSepa} disabled={busy || changed || !client.iban} className="px-3 py-1.5 border border-blue-300 text-blue-800 rounded font-bold flex items-center gap-1 disabled:opacity-40">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Générer le mandat SEPA
        </button>
        </div>
      </div>
      {msg && <p className={`px-2 py-1 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
    </div>
  );
};
