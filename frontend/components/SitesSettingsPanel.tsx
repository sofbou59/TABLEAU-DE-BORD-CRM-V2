import React, { useEffect, useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import { apiJson as call } from '../serverSync';

interface Site {
  id: string;
  nom: string;
  url: string;
  cle: string;
  actif: boolean;
  structure?: 'compta' | 'social';
}

/** Formulaire HTML prêt à coller sur le site (fonctionne sur tout site : WordPress, Wix…). */
const formulaire = (s: Site) => `<form method="post" action="${window.location.origin}/public/site/${s.id}">
  <input type="hidden" name="cle" value="${s.cle}">
  <input name="website" style="display:none" tabindex="-1" autocomplete="off">
  <p><input name="nom" placeholder="Nom *" required> <input name="prenom" placeholder="Prénom"></p>
  <p><input name="societe" placeholder="Société"> <input name="siret" placeholder="SIRET"></p>
  <p><input name="email" type="email" placeholder="E-mail *" required> <input name="telephone" placeholder="Téléphone"></p>
  <p><input name="ville" placeholder="Ville"> <input name="activite" placeholder="Activité"></p>
  <p><input name="ca" placeholder="Chiffre d'affaires estimé (€)"> <input name="effectif" placeholder="Salariés"></p>
  <p>Besoins :
    <label><input type="checkbox" name="besoins" value="presentation_comptes" checked> Comptabilité</label>
    <label><input type="checkbox" name="besoins" value="social"> Paie</label>
    <label><input type="checkbox" name="besoins" value="juridique"> Juridique</label>
    <label><input type="checkbox" name="besoins" value="conseil"> Conseil</label>
  </p>
  <p><textarea name="message" placeholder="Votre message"></textarea></p>
  <p><button type="submit">Envoyer</button></p>
</form>`;

/** Paramètres › 18 : sites internet reliés au CRM (formulaire de contact → fiche prospect + ticket à l'expert). */
export const SitesSettingsPanel: React.FC<{ entite?: 'compta' | 'social' }> = ({ entite = 'compta' }) => {
  const [sites, setSites] = useState<Site[]>([]);
  const [nom, setNom] = useState('');
  const [url, setUrl] = useState('https://');
  const [msg, setMsg] = useState<string | null>(null);
  const [voir, setVoir] = useState<string | null>(null);
  const load = () => call('/api/sites').then(setSites).catch((e) => setMsg(`✗ ${e.message}`));
  useEffect(() => {
    load();
  }, []);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      load();
    } catch (e: any) {
      setMsg(`✗ ${e.message}`);
    }
  };
  return (
    <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-3 text-xs">
      <div className="font-bold text-sm flex items-center gap-2">
        <Globe className="w-4 h-4 text-cyan-600" /> Sites internet reliés au CRM — {entite === 'social' ? 'Q3 Social' : 'Q3 Expertise'}
      </div>
      <p className="text-slate-600">
        Une demande envoyée par le formulaire d’un site crée la fiche prospect (source « Site … ») et un ticket pour l’expert-comptable. Sur la fiche, l’expert
        accepte le client avec les honoraires proposés d’après la grille, puis demande de pièces et lettre de mission.
      </p>
      <div className="flex flex-wrap gap-2">
        <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Nom du site (ex. Q3 Expertise)" className="p-1.5 border border-slate-300 rounded w-56" />
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.…" className="p-1.5 border border-slate-300 rounded w-72" />
        <button
          onClick={() => run(() => call('/api/sites', { method: 'POST', body: JSON.stringify({ nom, url, structure: entite }) }).then(() => setNom('')), '✓ Site ajouté.')}
          className="px-3 py-1.5 bg-blue-600 text-white rounded font-bold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> Ajouter le site
        </button>
      </div>
      {msg && <p className={`p-2 rounded ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{msg}</p>}
      {sites.filter((s) => (s.structure || 'compta') === entite).map((s) => (
        <div key={s.id} className="p-3 rounded-lg border border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{s.nom}</span>
            <a href={s.url} target="_blank" rel="noreferrer" className="text-blue-700 underline">
              {s.url}
            </a>
            <label className="flex items-center gap-1 ml-auto">
              <input type="checkbox" checked={s.actif} onChange={(e) => run(() => call(`/api/sites/${s.id}`, { method: 'PATCH', body: JSON.stringify({ actif: e.target.checked }) }), '✓ Enregistré.')} /> Actif
            </label>
            <button onClick={() => setVoir(voir === s.id ? null : s.id)} className="px-2 py-1 border border-slate-300 rounded font-semibold">
              Formulaire à coller
            </button>
            <button
              onClick={() => window.confirm('Nouvelle clé : l’ancien formulaire ne fonctionnera plus. Continuer ?') && run(() => call(`/api/sites/${s.id}`, { method: 'PATCH', body: JSON.stringify({ nouvelleCle: true }) }), '✓ Nouvelle clé générée : recollez le formulaire.')}
              className="px-2 py-1 border border-slate-300 rounded font-semibold"
            >
              Nouvelle clé
            </button>
            <button onClick={() => window.confirm(`Supprimer ${s.nom} ?`) && run(() => call(`/api/sites/${s.id}`, { method: 'DELETE' }), '✓ Site supprimé.')} aria-label="Supprimer">
              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            </button>
          </div>
          {voir === s.id && (
            <div className="space-y-1">
              <p className="text-slate-600">
                Adresse de réception (formulaire HTML, ou outil type Make / Zapier en JSON avec l’en-tête X-Site-Key) :{' '}
                <code className="bg-slate-100 px-1">{`${window.location.origin}/public/site/${s.id}`}</code>
              </p>
              <textarea readOnly rows={12} value={formulaire(s)} className="w-full p-2 border border-slate-300 rounded font-mono" />
              <button onClick={() => navigator.clipboard.writeText(formulaire(s))} className="px-2 py-1 bg-[#152a4a] text-white rounded font-bold">
                Copier le formulaire
              </button>
            </div>
          )}
        </div>
      ))}
      {!sites.length && <p className="text-slate-500">Aucun site relié.</p>}
    </div>
  );
};
