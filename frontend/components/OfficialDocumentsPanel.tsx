import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, FileDown, Loader2 } from 'lucide-react';
import { LmInfos, ProspectClient } from '../types';
import { buildLmValues, buildSocialValues, LM_FIELD_LABELS, SOCIAL_FIELD_LABELS, structuresOf } from '../utils/lmValues';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { SocialInfos } from '../types';
import { getStoredTeamList } from '../utils/userSession';
import { FILES_UPDATED_EVENT } from '../utils/filesApi';
import { LmTasksEditor } from './LmTasksEditor';
import { LmPartsPanel } from './LmPartsPanel';
import { LmTypeInfo, fetchLmTypes, lmTypeFor } from '../utils/lmTypes';


interface Props {
  client: ProspectClient;
  onUpdateClient?: (client: ProspectClient) => void;
}

/**
 * Génère les documents Word du cabinet à l'identique des modèles (publipostage) avec les
 * données du dossier. Le fichier est téléchargé et rangé dans le dossier GED du client.
 */
export const OfficialDocumentsPanel: React.FC<Props> = ({ client, onUpdateClient }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [lmTypes, setLmTypes] = useState<LmTypeInfo[]>([]);
  useEffect(() => {
    fetchLmTypes().then(setLmTypes).catch(() => setLmTypes([]));
  }, []);
  const lmType = lmTypeFor(client, lmTypes);
  const [message, setMessage] = useState<string | null>(null);
  const team = useMemo(() => getStoredTeamList(), []);
  const adv = getStoredAdvancedSettings();
  const socialName = adv.socialStructureName || 'Q3 Social';
  const structures = structuresOf(client);
  const values = useMemo(() => buildLmValues(client, team), [client, team]);
  const socialValues = useMemo(() => buildSocialValues(client, team, adv.socialEmail || undefined), [client, team, adv.socialEmail]);
  const lm: LmInfos = client.lm || {};
  const social: SocialInfos = client.social || {};

  const missing = Object.keys(LM_FIELD_LABELS).filter((k) => !values[k]);
  const missingSocial = Object.keys(SOCIAL_FIELD_LABELS).filter((k) => !socialValues[k]);

  const updateLm = (patch: Partial<LmInfos>) => onUpdateClient?.({ ...client, lm: { ...lm, ...patch } });
  const updateSocial = (patch: Partial<SocialInfos>) => onUpdateClient?.({ ...client, social: { ...social, ...patch } });

  const [preview, setPreview] = useState<{ url: string; id: string; label: string; vals: Record<string, string> } | null>(null);
  const closePreview = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  /** Aperçu PDF exact du document final (non rangé dans la GED). */
  const showPreview = async (id: string, label: string, vals: Record<string, string> = values) => {
    setBusy(`${id}-preview`);
    setMessage(null);
    try {
      const res = await fetch(`/api/documents/${client.id}/${id}?format=pdf&preview=1`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: JSON.stringify({ values: vals, taches: client.lmTaches || {}, lmType: lmType?.id }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
      setPreview({ url: URL.createObjectURL(await res.blob()), id, label, vals });
    } catch (e: any) {
      setMessage(`Aperçu impossible : ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const generate = async (id: string, label: string, vals: Record<string, string> = values, format: 'docx' | 'pdf' = 'docx') => {
    setBusy(`${id}-${format}`);
    setMessage(null);
    try {
      const res = await fetch(`/api/documents/${client.id}/${id}${format === 'pdf' ? '?format=pdf' : ''}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: JSON.stringify({ values: vals, taches: client.lmTaches || {}, lmType: lmType?.id }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erreur ${res.status}`);
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const name = decodeURIComponent((/filename\*=UTF-8''([^;]+)/.exec(disposition) || [])[1] || `${label}.${format}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      window.dispatchEvent(new CustomEvent(FILES_UPDATED_EVENT, { detail: { clientId: client.id } }));
      // La lettre de mission (ou le contrat social) prête fait avancer l'entrée en relation
      if ((id === 'lettre-de-mission' || id === 'contrat-social') && !client.onboarding?.lmGenereeAt) {
        onUpdateClient?.({ ...client, onboarding: { ...(client.onboarding || {}), lmGenereeAt: new Date().toISOString() } });
      }
      const empty = (res.headers.get('x-missing-fields') || '').split(',').filter(Boolean);
      setMessage(
        `✓ ${label} (${format.toUpperCase()}) générée et rangée dans le dossier client (${id === 'contrat-social' ? `${socialName} › A - Contrat` : 'A - Définition, organisation et suivi de la mission'}).` +
          (empty.length ? ` Champs restés vides : ${empty.join(', ')}.` : ''),
      );
    } catch (e: any) {
      setMessage(`Échec : ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const yn = (key: keyof LmInfos, label: string) => (
    <label className="flex items-center justify-between gap-2 py-1">
      <span>{label}</span>
      <select
        value={lm[key] === undefined ? '' : lm[key] ? 'oui' : 'non'}
        onChange={(e) => updateLm({ [key]: e.target.value === '' ? undefined : e.target.value === 'oui' } as Partial<LmInfos>)}
        className="p-1 border border-slate-300 rounded bg-white"
      >
        <option value="">—</option>
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </select>
    </label>
  );

  const text = (key: keyof LmInfos, label: string, type = 'text') => (
    <label className="block">
      <span className="text-[11px] text-slate-600 block mb-0.5">{label}</span>
      <input
        type={type}
        value={String(lm[key] ?? '')}
        onChange={(e) => updateLm({ [key]: e.target.value } as Partial<LmInfos>)}
        className="w-full p-1.5 border border-slate-300 rounded bg-white"
      />
    </label>
  );

  return (
    <div className="bg-white border-2 border-blue-200 rounded-2xl p-5 space-y-4 text-xs print:hidden">
      <div>
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <FileDown className="w-4 h-4 text-blue-600" />
          Documents officiels (modèles Word du cabinet)
        </h3>
        <p className="text-slate-500 mt-0.5">
          Les documents sont produits à l’identique de vos modèles, avec les données du dossier. Ils sont téléchargés et rangés
          automatiquement dans le dossier du client.
        </p>
      </div>

      {structures.compta && (<>
      {missing.length > 0 ? (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex gap-2 text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            À compléter avant envoi : <strong>{missing.map((k) => LM_FIELD_LABELS[k]).join(', ')}</strong>
          </span>
        </div>
      ) : (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex gap-2 text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> Toutes les informations de la lettre de mission sont renseignées.
        </div>
      )}

      {/* Questions de la lettre de mission absentes de la fiche */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 bg-slate-50 border border-slate-200 rounded-xl">
        <div className="space-y-1">
          {yn('suiviParCabinet', 'Déjà suivie par un cabinet comptable ?')}
          {lm.suiviParCabinet && (
            <div className="grid grid-cols-2 gap-2 pl-2 border-l-2 border-blue-200">
              {text('ancienComptableNom', 'Cabinet actuel')}
              {text('ancienComptableAdresse', 'Adresse')}
              {text('ancienComptableTel', 'Téléphone')}
              {text('ancienComptableMail', 'E-mail')}
            </div>
          )}
          {yn('bilanAncienExo', 'Bilan à établir pour un exercice déjà écoulé ?')}
          {lm.bilanAncienExo && yn('retardBilan', 'Ce bilan sera-t-il établi en retard ?')}
          {yn('difficultesFinancieres', 'Difficultés financières actuellement ?')}
        </div>
        <div className="grid grid-cols-2 gap-2 content-start">
          {text('debut1erExo', 'Début du 1er exercice', 'date')}
          {text('fin1erExo', 'Fin du 1er exercice', 'date')}
          <label className="block">
            <span className="text-[11px] text-slate-600 block mb-0.5">Civilité expert</span>
            <select value={lm.expertCiv || 'M.'} onChange={(e) => updateLm({ expertCiv: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
              <option>M.</option>
              <option>Mme</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-600 block mb-0.5">Civilité chef de mission</span>
            <select value={lm.chefMissionCiv || 'M.'} onChange={(e) => updateLm({ chefMissionCiv: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
              <option>M.</option>
              <option>Mme</option>
            </select>
          </label>
        </div>
      </div>

      {/* Type de lettre de mission (paramétrage) + répartition des travaux adaptée au client */}
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="font-semibold block">Type de lettre de mission</span>
            <select
              value={lmType?.id || ''}
              onChange={(e) => onUpdateClient?.({ ...client, lmType: e.target.value, lmTaches: {} })}
              className="p-1.5 border border-slate-300 rounded bg-white min-w-[260px]"
            >
              {lmTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold block">Régime de TVA du client</span>
            <select
              value={client.tva || ''}
              onChange={(e) => onUpdateClient?.({ ...client, tva: e.target.value as any })}
              className="p-1.5 border border-slate-300 rounded bg-white"
            >
              <option value="">—</option>
              <option value="Mensuelle">Soumis — mensuelle</option>
              <option value="Trimestrielle">Soumis — trimestrielle</option>
              <option value="RSI">Soumis — régime simplifié</option>
              <option value="Franchise">Non soumis (franchise en base)</option>
            </select>
          </label>
          {lmType && (
            <a href={`/api/documents/lm-types/${lmType.id}/word`} className="text-blue-700 underline font-semibold pb-1.5">
              Télécharger le modèle Word d’origine (publipostage relié à BDD.xlsm)
            </a>
          )}
        </div>
        {!client.lmType && lmType && <p className="text-slate-500">Type proposé d’après le régime de TVA ; choisissez-en un autre si besoin.</p>}
        {lmType && onUpdateClient && (
          <LmTasksEditor
            typeId={lmType.id}
            mode="client"
            overrides={client.lmType === lmType.id || !client.lmType ? client.lmTaches || {} : {}}
            onChange={(o) => onUpdateClient({ ...client, lmType: lmType.id, lmTaches: o })}
          />
        )}
      </div>

      <LmPartsPanel client={client} values={values} lmTypeId={lmType?.id} onUpdateClient={onUpdateClient} />

      </>)}

      {/* Structure sociale : contrat Q3 Social */}
      {structures.social && (
        <div className="space-y-3 p-3 border-2 border-purple-200 bg-purple-50/40 rounded-xl">
          <div className="font-bold text-purple-900">
            {socialName} — contrat d’externalisation de la paie ({adv.socialEmail || 'centralepaye@outlook.fr'})
          </div>
          {missingSocial.length > 0 && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
              À compléter : <strong>{missingSocial.map((k) => SOCIAL_FIELD_LABELS[k]).join(', ')}</strong>
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <label className="block">
              <span className="text-[11px] text-slate-600 block mb-0.5">Début de la paie (mois)</span>
              <input type="month" value={social.debutMission || ''} onChange={(e) => updateSocial({ debutMission: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white" />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600 block mb-0.5">Établissements</span>
              <input type="number" min={1} value={social.nbEtablissements ?? 1} onChange={(e) => updateSocial({ nbEtablissements: Number(e.target.value) || 1 })} className="w-full p-1.5 border border-slate-300 rounded bg-white" />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600 block mb-0.5">Salariés actifs</span>
              <input type="number" min={0} value={social.nbSalaries ?? client.effectif ?? 0} onChange={(e) => updateSocial({ nbSalaries: Number(e.target.value) || 0 })} className="w-full p-1.5 border border-slate-300 rounded bg-white" />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600 block mb-0.5">N° de contrat</span>
              <input type="text" value={social.numContrat || ''} placeholder={socialValues.N_CONTRAT || 'auto'} onChange={(e) => updateSocial({ numContrat: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white" />
            </label>
            <label className="block col-span-2">
              <span className="text-[11px] text-slate-600 block mb-0.5">Convention collective</span>
              <input type="text" value={social.conventionCollective || ''} placeholder="ex. Bâtiment ouvriers (IDCC 1597)" onChange={(e) => updateSocial({ conventionCollective: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white" />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600 block mb-0.5">Gestionnaire de paie</span>
              <select value={social.gestionnaireId || ''} onChange={(e) => updateSocial({ gestionnaireId: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
                <option value="">— Choisir —</option>
                {team.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.prenom} {t.nom}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600 block mb-0.5">Civilité gestionnaire</span>
              <select value={social.gestionnaireCiv || 'Mme'} onChange={(e) => updateSocial({ gestionnaireCiv: e.target.value })} className="w-full p-1.5 border border-slate-300 rounded bg-white">
                <option>Mme</option>
                <option>M.</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => showPreview('contrat-social', `Contrat ${socialName}`, socialValues)} disabled={busy !== null} className="px-3 py-2 rounded-lg bg-purple-700 text-white font-bold flex items-center gap-1 disabled:opacity-60">
              {busy === 'contrat-social-preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Aperçu PDF du contrat {socialName}
            </button>
            <button onClick={() => generate('contrat-social', `Contrat ${socialName}`, socialValues, 'pdf')} disabled={busy !== null} className="px-3 py-2 rounded-lg bg-purple-100 border border-purple-300 text-purple-900 font-bold flex items-center gap-1 disabled:opacity-60">
              {busy === 'contrat-social-pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />} PDF
            </button>
            <button onClick={() => generate('contrat-social', `Contrat ${socialName}`, socialValues)} disabled={busy !== null} className="px-3 py-2 rounded-lg bg-purple-100 border border-purple-300 text-purple-900 font-semibold flex items-center gap-1 disabled:opacity-60">
              {busy === 'contrat-social-docx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />} Word
            </button>
          </div>
        </div>
      )}

      {message && <div className="p-2.5 rounded-lg bg-slate-100 text-slate-800">{message}</div>}

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/70 flex flex-col p-2 sm:p-6" role="dialog" aria-label={`Aperçu ${preview.label}`}>
          <div className="bg-white rounded-t-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-900">Aperçu — {preview.label} (document final, tel qu’imprimé ou envoyé en signature)</div>
            <div className="flex flex-wrap gap-2">
              <a href={preview.url} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold">
                Ouvrir pour imprimer
              </a>
              <button
                onClick={() => {
                  const p = preview;
                  closePreview();
                  generate(p.id, p.label, p.vals, 'pdf');
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold"
              >
                Télécharger et ranger dans la GED
              </button>
              <button onClick={closePreview} className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-bold">
                Fermer
              </button>
            </div>
          </div>
          <iframe title={`Aperçu ${preview.label}`} src={preview.url} className="flex-1 w-full bg-slate-200 rounded-b-xl" />
        </div>
      )}
    </div>
  );
};
