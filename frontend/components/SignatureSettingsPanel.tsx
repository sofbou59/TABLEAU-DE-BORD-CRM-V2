import React, { useState } from 'react';
import { Image as ImageIcon, Loader2, RotateCcw, Save, Upload } from 'lucide-react';
import { CabinetAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { UserProfile } from '../utils/userSession';
import { buildSignatureHtml, detectEmailLogo } from '../utils/emailLogoService';

interface Props {
  settings: CabinetAdvancedSettings;
  onChange: (settings: CabinetAdvancedSettings) => void;
  onSave: () => void;
  previewUser: UserProfile;
  /** Sous-onglet : Q3 Expertise (logo, coordonnées, signature) ou Q3 Social ; absent = tout */
  structure?: 'compta' | 'social';
}

/** Paramètres › Logo & signature des e-mails (réservé aux administrateurs). */
export const SignatureSettingsPanel: React.FC<Props> = ({ settings, onChange, onSave, previewUser, structure }) => {
  const [logoVersion, setLogoVersion] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const flash = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(null), 4000);
  };

  const refreshLogo = async () => {
    await detectEmailLogo();
    setLogoVersion(Date.now());
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'compta' | 'social' = 'compta') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return flash('Image trop lourde (2 Mo maximum).');
    setBusy(true);
    try {
      const res = await fetch(`/api/branding/logo${kind === 'social' ? '?kind=social' : ''}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'X-Q3-Request': '1', 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      await refreshLogo();
      flash('✓ Logo mis à jour : il est utilisé immédiatement dans tous les e-mails.');
    } catch (err: any) {
      flash(`Échec : ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLogoReset = async (kind: 'compta' | 'social' = 'compta') => {
    if (!window.confirm('Revenir au logo d’origine ?')) return;
    await fetch(`/api/branding/logo${kind === 'social' ? '?kind=social' : ''}`, { method: 'DELETE', credentials: 'same-origin', headers: { 'X-Q3-Request': '1' } });
    await refreshLogo();
    flash('Logo d’origine rétabli.');
  };


  const social = structure === 'social';
  const nomStructure = social ? settings.socialStructureName || 'Q3 Social' : 'Q3 Expertise';
  // Mêmes rubriques pour les deux structures, chacune avec ses propres champs
  const K = social
    ? {
        logo: '/logo-social.png',
        kind: 'social' as const,
        phone: 'socialPhone',
        email: 'socialEmail',
        site: 'socialWebsite',
        subtitle: 'socialSubtitle',
        addr1: 'socialAddressLine1',
        addr2: 'socialAddressLine2',
        confid: 'socialConfidentiality',
        eco: 'socialEcoEnabled',
        collab: 'socialUseCollabContact',
      }
    : {
        logo: '/logo-q3.png',
        kind: 'compta' as const,
        phone: 'signatureCabinetPhone',
        email: 'signatureCabinetEmail',
        site: 'signatureWebsite',
        subtitle: 'signatureSubtitle',
        addr1: 'signatureAddressLine1',
        addr2: 'signatureAddressLine2',
        confid: 'signatureConfidentiality',
        eco: 'signatureEcoEnabled',
        collab: 'signatureUseCollabContact',
      };
  // Q3 Social : adresse et mentions reprises de Q3 tant qu'elles ne sont pas renseignées
  const val = (key: string, q3Key: string) => (settings as any)[key] ?? (social ? (settings as any)[q3Key] : undefined);
  const set = (key: string, v: unknown) => onChange({ ...settings, [key]: v } as CabinetAdvancedSettings);
  const text = (key: string, label: string, placeholder = '', q3Key = key) => (
    <label className="block">
      <span className="text-[11px] font-semibold text-slate-600 block mb-1">{label}</span>
      <input
        type="text"
        value={val(key, q3Key) || ''}
        placeholder={placeholder}
        onChange={(e) => set(key, e.target.value)}
        className="w-full p-2 bg-white border border-slate-200 rounded-lg text-slate-900"
      />
    </label>
  );

  const previewHtml = buildSignatureHtml(
    {
      name: `${previewUser.prenom} ${previewUser.nom}`.trim(),
      title: previewUser.titre || previewUser.roleLabel,
      email: previewUser.email,
      phone: previewUser.tel,
      structure: K.kind,
    },
    settings,
  );

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ImageIcon className="w-5 h-5 text-blue-600" />
          Logo & signature des e-mails — {nomStructure}
        </h3>
        <p className="text-slate-500 text-[11px] mt-0.5">
          Chaque e-mail {social ? 'envoyé au nom de ' + nomStructure + ' ' : ''}est signé automatiquement au nom du collaborateur connecté. Le logo renvoie vers le site
          quand on clique dessus.
        </p>
      </div>

      {/* Logo */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
          <span className="font-bold text-slate-800 block">Logo actuel</span>
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-center min-h-[110px]">
            <img src={`${K.logo}?v=${logoVersion}`} alt={`Logo ${nomStructure}`} className="max-h-24 w-auto" />
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>Remplacer le logo</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={busy} onChange={(e) => handleLogoUpload(e, K.kind)} />
            </label>
            <button
              type="button"
              onClick={() => handleLogoReset(K.kind)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Logo d’origine
            </button>
          </div>
          <p className="text-[10px] text-slate-500">
            PNG, JPG ou WEBP, 2 Mo maximum. Utilisez le logo seul (sans les coordonnées), de préférence sur fond blanc,
            environ 400 px de large.
          </p>
        </div>

        {/* Coordonnées */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
          <span className="font-bold text-slate-800 block">Coordonnées de la signature</span>
          <div className="grid grid-cols-2 gap-3">
            {social && text('socialStructureName', 'Nom de la structure', 'Q3 Social')}
            {text(K.phone, social ? 'Téléphone' : 'Téléphone du cabinet', '03.20.89.63.50')}
            {text(K.email, social ? 'E-mail' : 'E-mail du cabinet', social ? 'centralepaye@outlook.fr' : 'q3expertise@outlook.fr')}
            {text(K.site, 'Site internet', social ? 'www.q3expertise.fr/social' : 'www.q3expertise.fr')}
            {text(K.subtitle, 'Sous-titre', social ? 'Gestion Ressources Humaines' : "Cabinet d'Expertise Comptable")}
            {text(K.addr1, 'Adresse (ligne 1)', '', 'signatureAddressLine1')}
            {text(K.addr2, 'Adresse (ligne 2)', '', 'signatureAddressLine2')}
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input type="checkbox" checked={Boolean((settings as any)[K.collab])} onChange={(e) => set(K.collab, e.target.checked)} />
            Utiliser le téléphone et l’e-mail du collaborateur connecté (sinon ceux {social ? 'de la structure' : 'du cabinet'})
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600 block mb-1">Mention de confidentialité</span>
          <textarea
            rows={2}
            value={val(K.confid, 'signatureConfidentiality') || ''}
            onChange={(e) => set(K.confid, e.target.value)}
            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-slate-900"
          />
        </label>
        <label className="flex items-center gap-2 text-slate-700">
          <input type="checkbox" checked={Boolean(val(K.eco, 'signatureEcoEnabled'))} onChange={(e) => set(K.eco, e.target.checked)} />
          Afficher « Adoptez l’éco-attitude »
        </label>
      </div>


      {/* Aperçu */}
      <div className="space-y-2">
        <span className="font-bold text-slate-800 block">
          Aperçu {nomStructure} (signature de {previewUser.prenom} {previewUser.nom})
        </span>
        <div className="p-4 bg-white border border-slate-200 rounded-xl overflow-x-auto" dangerouslySetInnerHTML={{ __html: previewHtml }} />
      </div>

      <div className="flex items-center justify-end gap-3">
        {message && <span className="text-[11px] font-semibold text-slate-700">{message}</span>}
        <button
          type="button"
          onClick={onSave}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#0d1e38] hover:bg-[#1d3a63] text-white font-bold rounded-xl"
        >
          <Save className="w-4 h-4" />
          Enregistrer la signature
        </button>
      </div>
    </div>
  );
};
