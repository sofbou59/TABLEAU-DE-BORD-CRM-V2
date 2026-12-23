import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, FileText, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { AutomationStatus, OnboardingState, ProspectClient } from '../types';
import { lmMissingFields, structuresOf } from '../utils/lmValues';
import { getStoredTeamList } from '../utils/userSession';
import { missingForBdd } from '../utils/bddRules';
import { piecesSummary } from './PiecesTrackingPanel';
import { ESignaturePanel } from './ESignaturePanel';
import { flushWrites } from '../serverSync';
import { getStoredAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { createOutlookClientFolder, createOutlookContact, isOutlookSendConfigured, prepareOutlookAutomations } from '../utils/outlookMail';

interface Props {
  client: ProspectClient;
  prospects: ProspectClient[];
  onUpdate: (client: ProspectClient) => void;
  onOpenMandats: () => void;
}

const nowIso = () => new Date().toISOString();
const frDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '');

/** Nom commun au NAS et à Outlook : « N° DE DOSSIER - NOM SOCIÉTÉ » (modèle réglable dans Paramètres). */
export function clientFolderName(num: number | undefined, p: ProspectClient): string {
  const pattern = getStoredAdvancedSettings().outlookSubfolderPattern || '{NUM_CLIENT} - {RAISON_SOCIALE}';
  return pattern
    .replace(/\{NUM_CLIENT\}/g, String(num ?? ''))
    .replace(/\{RAISON_SOCIALE\}/g, (p.raisonSociale || '').toUpperCase())
    .replace(/\{FORME\}/g, p.forme || '')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.ok !== false, detail: data.detail || data.error || (res.ok ? '' : `Erreur ${res.status}`) };
}

/**
 * Fin de l'entrée en relation, dans l'ordre du cabinet :
 * 1. pièces reçues → 2. intégration en base (N° de dossier) → 3. lettre de mission préparée (générée depuis la base)
 * → 4. lettre de mission signée → 5. créations automatiques (Pennylane, contact Outlook, dossier mail, GED NAS).
 */
export const OnboardingPanel: React.FC<Props> = ({ client, prospects, onUpdate, onOpenMandats }) => {
  const ob: OnboardingState = client.onboarding || {};
  const st = structuresOf(client);
  const adv = getStoredAdvancedSettings();
  const socialName = adv.socialStructureName || 'Q3 Social';
  const [running, setRunning] = useState<string | null>(null);
  const [signDate, setSignDate] = useState(new Date().toISOString().slice(0, 10));
  const [caps, setCaps] = useState<{ nas: boolean; nasSocial: boolean; pennylane: boolean; pennylaneSocial?: boolean } | null>(null);

  useEffect(() => {
    fetch('/api/onboarding/capabilities', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then(setCaps)
      .catch(() => setCaps(null));
  }, []);

  const save = (patch: Partial<OnboardingState>, extra: Partial<ProspectClient> = {}) => {
    const next = { ...client, ...extra, onboarding: { ...ob, ...patch } };
    onUpdate(next);
    return next;
  };

  // 2. Numéros de dossier propres à chaque structure
  const [bddBusy, setBddBusy] = useState(false);
  const [bddError, setBddError] = useState<string | null>(null);
  const [bddExcel, setBddExcel] = useState<string | null>(null);
  const bddMissing = missingForBdd(client);
  const pieces = piecesSummary(client);
  const lmMissing = lmMissingFields(client, getStoredTeamList());
  const lmReady = Boolean(ob.lmGenereeAt) && lmMissing.length === 0;

  // 2. Entrée en base exécutée par le serveur : succès affiché uniquement après sa confirmation
  const integrateBdd = async () => {
    if (bddBusy) return; // double clic
    setBddError(null);
    if (bddMissing.length) {
      setBddError(`Informations manquantes : ${bddMissing.join(', ')}.`);
      return;
    }
    const nums = [st.compta && 'un N° de dossier Q3 Expertise', st.social && `un N° de dossier ${socialName}`].filter(Boolean).join(' et ');
    if (!window.confirm(`Créer définitivement l'entrée en base pour ${[client.forme, client.raisonSociale].filter(Boolean).join(' ')} ?\n\nLe serveur attribuera ${nums}.`)) return;
    setBddBusy(true);
    try {
      if (!(await flushWrites())) throw new Error('Les dernières modifications de la fiche n’ont pas pu être enregistrées sur le serveur.');
      const res = await fetch(`/api/clients/${client.id}/integrate`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.missing?.length ? `Informations manquantes : ${data.missing.join(', ')}.` : data.error || `Erreur ${res.status}`);
      }
      onUpdate(data.prospect);
      setBddExcel(data.excel ? `${data.excel.ok ? '✓' : '⚠'} Classeur Excel : ${data.excel.detail}` : null);
    } catch (e: any) {
      setBddError(`L’entrée en base n’a pas été faite : ${e.message}`);
    } finally {
      setBddBusy(false);
    }
  };

  // 5. Créations automatiques après signature
  type Automation = { key: string; label: string; enabled: boolean; run: (c: ProspectClient) => Promise<AutomationStatus> };
  const ALL_AUTOMATIONS: Automation[] = [
    {
      key: 'pennylane',
      label: 'Dossier Pennylane',
      enabled: st.compta,
      run: async (c) => {
        const r = await postJson(`/api/onboarding/pennylane`, {
          client: {
            clientId: c.id,
            rue: c.siegeSociale,
            cp: c.cpSiege,
            ville: c.villeSiege,
            numeroDossier: c.numClient,
            nomDossier: clientFolderName(c.numClient, c),
            raisonSociale: c.raisonSociale,
            forme: c.forme,
            siren: c.siren,
            siret: c.siret,
            adresse: [c.siegeSociale, c.cpSiege, c.villeSiege].filter(Boolean).join(' '),
            dirigeant: [c.repCiv, c.repPrenom, c.repNom].filter(Boolean).join(' '),
            email: c.repMail,
            telephone: c.repTel,
            clotureExercice: c.exercice,
            expertComptable: c.expertComptable,
            collaborateur: c.collaborateur,
          },
        });
        return { ok: r.ok, at: nowIso(), detail: r.detail };
      },
    },
    {
      key: 'pennylaneSocial',
      label: `Dossier Pennylane (${socialName})`,
      enabled: st.social && Boolean(caps?.pennylaneSocial),
      run: async (c) => {
        const r = await postJson(`/api/onboarding/pennylane`, {
          entite: 'social',
          client: {
            clientId: c.id,
            rue: c.siegeSociale,
            cp: c.cpSiege,
            ville: c.villeSiege,
            numeroDossier: c.numClientSocial,
            nomDossier: clientFolderName(c.numClientSocial, c),
            raisonSociale: c.raisonSociale,
            forme: c.forme,
            siren: c.siren,
            siret: c.siret,
            adresse: [c.siegeSociale, c.cpSiege, c.villeSiege].filter(Boolean).join(' '),
            dirigeant: [c.repCiv, c.repPrenom, c.repNom].filter(Boolean).join(' '),
            email: c.repMail,
            telephone: c.repTel,
            clotureExercice: c.exercice,
            expertComptable: c.expertComptable,
            collaborateur: c.collaborateur,
          },
        });
        return { ok: r.ok, at: nowIso(), detail: r.detail };
      },
    },
    {
      key: 'ged',
      label: 'Dossier GED sur le NAS (Q3 Expertise)',
      enabled: st.compta,
      run: async (c) => {
        const r = await postJson('/api/onboarding/ged', { clientId: c.id, structure: 'compta', folderName: clientFolderName(c.numClient, c) });
        return { ok: r.ok, at: nowIso(), detail: r.detail };
      },
    },
    {
      key: 'gedSocial',
      label: `Dossier GED sur le NAS (${socialName})`,
      enabled: st.social,
      run: async (c) => {
        const r = await postJson('/api/onboarding/ged', { clientId: c.id, structure: 'social', folderName: clientFolderName(c.numClientSocial, c) });
        return { ok: r.ok, at: nowIso(), detail: r.detail };
      },
    },
    {
      key: 'outlookContact',
      label: 'Contact Outlook du dirigeant',
      enabled: true,
      run: async (c) => {
        if (!isOutlookSendConfigured()) return { ok: false, at: nowIso(), detail: 'Outlook non configuré (Paramètres › Connexions › Outlook).' };
        const detail = await createOutlookContact({
          givenName: c.repPrenom || '',
          surname: (c.repNom || '').toUpperCase(),
          companyName: [c.forme, c.raisonSociale].filter(Boolean).join(' '),
          email: c.repMail,
          phone: c.repTel,
          street: c.siegeSociale,
          postalCode: c.cpSiege,
          city: c.villeSiege,
          fileAs: clientFolderName(c.numClient ?? c.numClientSocial, c),
        });
        return { ok: true, at: nowIso(), detail };
      },
    },
    {
      key: 'outlookFolder',
      label: 'Dossier client dans la messagerie Outlook',
      enabled: st.compta,
      run: async (c) => {
        if (!isOutlookSendConfigured()) return { ok: false, at: nowIso(), detail: 'Outlook non configuré (Paramètres › Connexions › Outlook).' };
        const detail = await createOutlookClientFolder(clientFolderName(c.numClient, c), adv.outlookRootFolder || 'Clients', adv.q3Email || undefined);
        return { ok: true, at: nowIso(), detail };
      },
    },
    {
      key: 'outlookFolderSocial',
      label: `Dossier client dans la messagerie ${socialName}`,
      enabled: st.social,
      run: async (c) => {
        if (!isOutlookSendConfigured()) return { ok: false, at: nowIso(), detail: 'Outlook non configuré (Paramètres › Connexions › Outlook).' };
        const detail = await createOutlookClientFolder(clientFolderName(c.numClientSocial, c), adv.outlookRootFolderSocial || 'Clients', adv.socialEmail);
        return { ok: true, at: nowIso(), detail };
      },
    },
  ];
  const AUTOMATIONS = ALL_AUTOMATIONS.filter((a) => a.enabled);

  const runAutomations = async (base: ProspectClient, only?: string) => {
    let current = base;
    for (const a of AUTOMATIONS) {
      if (only && a.key !== only) continue;
      setRunning(a.key);
      let status: AutomationStatus;
      try {
        status = await a.run(current);
      } catch (e: any) {
        status = { ok: false, at: nowIso(), detail: e?.message || 'Erreur' };
      }
      const obNow = current.onboarding || {};
      current = { ...current, onboarding: { ...obNow, automations: { ...(obNow.automations || {}), [a.key]: status } } };
      onUpdate(current);
    }
    setRunning(null);
  };

  const latestClient = useRef(client);
  latestClient.current = client;

  const markSigned = async (signedIso?: string, base?: ProspectClient, note?: string) => {
    // Connexion Microsoft demandée tout de suite (geste de l'utilisateur), avant les appels serveur
    if (isOutlookSendConfigured()) await prepareOutlookAutomations().catch(() => undefined);
    const signedAt = signedIso || new Date(`${signDate}T12:00:00`).toISOString();
    const cur = base || latestClient.current;
    // Le prospect devient client actif du portefeuille
    const next: ProspectClient = {
      ...cur,
      statut: 'ACTIF',
      stage: 8,
      dateCrea: cur.dateCrea || new Date().toLocaleDateString('fr-FR'),
      dateLM: cur.dateLM || new Date(signedAt).toLocaleDateString('fr-FR'),
      onboarding: { ...(cur.onboarding || {}), lmSigneeAt: signedAt },
      historique: [
        ...(cur.historique || []),
        { at: new Date().toLocaleString('fr-FR'), msg: `Lettre de mission signée le ${new Date(signedAt).toLocaleDateString('fr-FR')}${note ? ` (${note})` : ''}` },
      ],
    };
    onUpdate(next);
    await runAutomations(next);
  };

  const step = (done: boolean, n: number, title: string, body: React.ReactNode, enabled = true) => (
    <div className={`flex gap-3 p-3 rounded-xl border ${done ? 'bg-emerald-50/60 border-emerald-200' : enabled ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-60'}`}>
      {done ? <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> : <Circle className="w-5 h-5 text-slate-300 shrink-0" />}
      <div className="flex-1 space-y-1.5">
        <div className="font-bold text-slate-900">
          {n}. {title}
        </div>
        {body}
      </div>
    </div>
  );

  const nums = [
    st.compta && client.numClient ? `N° ${client.numClient} (Q3 Expertise)` : '',
    st.social && client.numClientSocial ? `N° ${client.numClientSocial} (${socialName})` : '',
  ].filter(Boolean);

  return (
    <div className="space-y-3 text-xs max-w-3xl mx-auto">
      <div>
        <h3 className="font-bold text-sm text-slate-900">Entrée en relation : de la réception des pièces à la création du dossier</h3>
        <p className="text-slate-500">Chaque étape débloque la suivante. La lettre de mission est générée à partir des informations de la base.</p>
      </div>

      {step(
        Boolean(ob.piecesRecuesAt),
        1,
        'Pièces du client reçues et contrôlées',
        ob.piecesRecuesAt ? (
          <span>Reçues le {frDate(ob.piecesRecuesAt)}.</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {pieces.obligatoiresNonValidees.length ? (
              <span className="text-amber-800 font-semibold">
                {pieces.obligatoiresNonValidees.length} pièce(s) obligatoire(s) non validée(s) : {pieces.obligatoiresNonValidees.map((p) => p.label).join(' ; ')}.
                {pieces.enAttente.length ? ` ${pieces.enAttente.length} en attente du client.` : ''}
              </span>
            ) : (
              <span className="text-emerald-700 font-semibold">Toutes les pièces obligatoires sont validées ({pieces.validees.length}/{pieces.total - pieces.nonApplicables.length}).</span>
            )}
            <button
              onClick={() => {
                if (
                  pieces.obligatoiresNonValidees.length &&
                  !window.confirm(`Des pièces obligatoires ne sont pas validées :\n- ${pieces.obligatoiresNonValidees.map((p) => p.label).join('\n- ')}\n\nPoursuivre quand même ?`)
                )
                  return;
                save({ piecesRecuesAt: nowIso() });
              }}
              className="px-3 py-1.5 bg-[#0d1e38] text-white font-bold rounded-lg"
            >
              {pieces.obligatoiresNonValidees.length ? 'Poursuivre malgré les pièces manquantes' : 'Confirmer : pièces contrôlées'}
            </button>
          </div>
        ),
      )}

      {step(
        Boolean(ob.bddAt),
        2,
        'Intégration en base clients',
        ob.bddAt ? (
          <span>
            Enregistré en base le {frDate(ob.bddAt)} — {nums.join(' · ')}
            {bddExcel && <span className="block text-slate-600">{bddExcel}</span>}
          </span>
        ) : (
          <div className="space-y-1.5">
            {bddMissing.length > 0 && (
              <p className="text-amber-800 font-semibold">À compléter sur la fiche avant l’entrée en base : {bddMissing.join(', ')}.</p>
            )}
            <button
              disabled={!ob.piecesRecuesAt || bddBusy || bddMissing.length > 0}
              onClick={integrateBdd}
              className="px-3 py-1.5 bg-[#0d1e38] text-white font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5"
            >
              {bddBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {bddBusy ? 'Enregistrement en cours…' : 'Valider l’entrée en base (numéro de dossier)'}
            </button>
            {bddError && <p role="alert" className="text-rose-700 font-semibold">{bddError}</p>}
          </div>
        ),
        Boolean(ob.piecesRecuesAt),
      )}

      {step(
        lmReady,
        3,
        st.social && !st.compta ? `Contrat ${socialName} préparé` : 'Lettre de mission préparée',
        <div className="flex flex-wrap items-center gap-2">
          {lmMissing.length > 0 && (
            <span className="w-full text-amber-800 font-semibold">
              À compléter avant une lettre de mission définitive : {lmMissing.join(', ')}.
            </span>
          )}
          {ob.lmGenereeAt && <span>Générée le {frDate(ob.lmGenereeAt)}.</span>}
          <button disabled={!ob.bddAt} onClick={onOpenMandats} className="px-3 py-1.5 bg-blue-600 text-white font-bold rounded-lg flex items-center gap-1 disabled:opacity-50">
            <FileText className="w-3.5 h-3.5" /> {ob.lmGenereeAt ? 'Revoir les documents' : 'Préparer les documents (Word)'}
          </button>
        </div>,
        Boolean(ob.bddAt),
      )}

      {step(
        Boolean(ob.lmSigneeAt),
        4,
        'Signature de la lettre de mission',
        ob.lmSigneeAt ? (
          <span>Signée le {frDate(ob.lmSigneeAt)} — le client est actif dans le portefeuille.</span>
        ) : (
          <div className="space-y-3">
            <ESignaturePanel client={client} missing={lmMissing} onUpdate={onUpdate} onSigned={(iso, latest) => markSigned(iso, latest)} />
            <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50">
              <span className="font-semibold">Sans document à déposer :</span>
              <span>signée le</span>
              <input type="date" value={signDate} onChange={(e) => setSignDate(e.target.value)} className="p-1.5 border border-slate-300 rounded" />
              <button
                disabled={!ob.bddAt || running !== null}
                onClick={() =>
                  window.confirm(
                    `Passer à l’étape suivante sans déposer la lettre signée ?${lmMissing.length ? `\n\nInformations encore manquantes : ${lmMissing.join(', ')}.` : ''}\n\nLe dossier client sera créé partout (Pennylane, NAS, Outlook) ; pensez à déposer la lettre signée dans la GED.`,
                  ) && markSigned(undefined, undefined, 'sans document signé déposé')
                }
                className="px-3 py-1.5 bg-slate-700 text-white font-bold rounded-lg disabled:opacity-50"
              >
                Passer à l’étape suivante
              </button>
              {!ob.bddAt && <span className="text-amber-800">Validez d’abord l’entrée en base (étape 2).</span>}
            </div>
          </div>
        ),
        Boolean(ob.bddAt),
      )}

      {step(
        Boolean(ob.lmSigneeAt) && AUTOMATIONS.every((a) => ob.automations?.[a.key]?.ok),
        5,
        'Créations automatiques',
        <div className="space-y-1.5">
          {AUTOMATIONS.map((a) => {
            const res = ob.automations?.[a.key];
            return (
              <div key={a.key} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200">
                <span className="flex items-center gap-1.5">
                  {running === a.key ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  ) : res?.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : res ? (
                    <XCircle className="w-4 h-4 text-rose-600" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-300" />
                  )}
                  <span className="font-semibold">{a.label}</span>
                  {res?.detail && <span className="text-slate-500">— {res.detail}</span>}
                </span>
                {(ob.lmSigneeAt || ob.bddAt) && !res?.ok && (
                  <button
                    disabled={running !== null}
                    onClick={() =>
                      (ob.lmSigneeAt || window.confirm('La lettre de mission n’est pas encore signée. Créer quand même maintenant (prendre de l’avance) ?')) &&
                      runAutomations(client, a.key)
                    }
                    className="px-2 py-1 border border-slate-300 rounded flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3" /> {res ? 'Relancer' : 'Lancer'}
                  </button>
                )}
              </div>
            );
          })}
          {caps && (!caps.pennylane || !caps.nas) && (
            <p className="text-[11px] text-slate-500">
              Sur le serveur : {!caps.pennylane && 'flux Pennylane à configurer (PENNYLANE_WEBHOOK_URL)'}
              {!caps.pennylane && !caps.nas && ' · '}
              {!caps.nas && 'NAS à relier (NAS_ROOT)'}. Voir le README.
            </p>
          )}
          {!ob.lmSigneeAt && ob.bddAt && (
            <p className="text-[11px] text-slate-500">Vous pouvez lancer ces créations avant la signature pour prendre de l’avance (numéro de dossier déjà attribué).</p>
          )}
        </div>,
        Boolean(ob.lmSigneeAt || ob.bddAt),
      )}
    </div>
  );
};
