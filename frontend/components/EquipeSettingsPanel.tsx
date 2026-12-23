import React, { useState } from 'react';
import { Users, Plus, Trash2, Check, Phone } from 'lucide-react';
import { CabinetAdvancedSettings } from '../utils/cabinetSettingsStorage';
import { UserProfile, saveStoredTeamList } from '../utils/userSession';
import { CompteAccesMini, useComptes } from './CompteAccesMini';
interface EquipeProps {
  team: UserProfile[];
  setTeam: (t: UserProfile[]) => void;
  comptes: ReturnType<typeof useComptes>;
  entite: 'compta' | 'social';
  settings: CabinetAdvancedSettings;
  showSaveSuccess: (msg?: string) => void;
}

/** Paramètres › Équipe & collaborateurs (fiches, entité Q3 / Q3 Social, accès au site). */
export const EquipeSettingsPanel: React.FC<EquipeProps> = ({ comptes, entite, setTeam, settings, showSaveSuccess, team }) => {
  const [newCollabModalOpen, setNewCollabModalOpen] = useState(false);
  const [newCollabForm, setNewCollabForm] = useState<Partial<UserProfile>>({
    prenom: '',
    nom: '',
    role: 'collaborateur',
    roleLabel: 'Collaborateur Comptable',
    titre: 'Collaborateur Comptable',
    email: '',
    tel: '03 20 89 63 50',
    initiales: '',
    avatarColor: 'bg-blue-600',
  });

  // 4 Pôles Métiers & Import de catalogue
  const handleUpdateCollabField = (collabId: string, field: keyof UserProfile, value: any) => {
    const updated = team.map((c) => (c.id === collabId ? { ...c, [field]: value } : c));
    setTeam(updated);
    saveStoredTeamList(updated);
  };

  const handleAddCollab = () => {
    if (!newCollabForm.prenom || !newCollabForm.nom || !newCollabForm.email) {
      alert("Veuillez renseigner le prénom, le nom et l'adresse email.");
      return;
    }

    const initials = `${newCollabForm.prenom.charAt(0)}${newCollabForm.nom.charAt(0)}`.toUpperCase();
    const newCollab: UserProfile = {
      id: `collab_${Date.now()}`,
      prenom: newCollabForm.prenom,
      nom: newCollabForm.nom.toUpperCase(),
      initiales: initials,
      role: newCollabForm.role as any || 'collaborateur',
      roleLabel: newCollabForm.role === 'expert_admin' ? 'Expert-Comptable' : 'Collaborateur Comptable',
      titre: newCollabForm.titre || (newCollabForm.role === 'expert_admin' ? 'Expert-Comptable' : 'Collaborateur Comptable'),
      email: newCollabForm.email,
      tel: newCollabForm.tel || '03 20 89 63 50',
      avatarColor: 'bg-indigo-600',
      structure: entite,
    };

    const updated = [...team, newCollab];
    setTeam(updated);
    saveStoredTeamList(updated);
    setNewCollabModalOpen(false);
    setNewCollabForm({
      prenom: '',
      nom: '',
      role: 'collaborateur',
      roleLabel: 'Collaborateur Comptable',
      titre: 'Collaborateur Comptable',
      email: '',
      tel: '03 20 89 63 50',
      initiales: '',
      avatarColor: 'bg-blue-600',
    });
    showSaveSuccess(`Nouveau membre de l'équipe ajouté : ${newCollab.prenom} ${newCollab.nom}`);
  };

  const handleDeleteCollab = (id: string) => {
    if (id === 'fmorouche') {
      alert("Le compte de l'expert-comptable référent ne peut pas être supprimé.");
      return;
    }
    const updated = team.filter((c) => c.id !== id);
    setTeam(updated);
    saveStoredTeamList(updated);
    showSaveSuccess("Collaborateur retiré de l'équipe.");
  };


  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-600" />
            Configuration de l'Équipe & des Collaborateurs du Cabinet ({team.length})
          </h3>
          <p className="text-slate-500 text-[11px] mt-0.5">
            Configurez l'adresse mail de l'expert-comptable, les lignes directes et les collaborateurs habilités à intervenir sur les dossiers.
          </p>
        </div>

        <button
          onClick={() => setNewCollabModalOpen(true)}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-2 transition-colors self-start sm:self-auto shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>Ajouter un membre à l'équipe</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {team
          .filter((c) => (c.structure || 'compta') === entite || c.structure === 'both')
          .map((collab) => {
          const isExpert = collab.role === 'expert_admin';

          return (
            <div
              key={collab.id}
              className={`p-5 rounded-2xl border flex flex-col justify-between space-y-4 transition-all ${
                isExpert
                  ? 'bg-gradient-to-br from-white to-blue-50/50 border-blue-300 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-11 h-11 rounded-xl ${collab.avatarColor} text-white font-bold flex items-center justify-center text-sm shadow-xs`}
                    >
                      {collab.initiales}
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900 text-sm">
                        {collab.prenom} {collab.nom}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase inline-block mt-0.5 ${
                          isExpert ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {collab.roleLabel || (isExpert ? 'Expert-Comptable' : 'Collaborateur Comptable')}
                      </span>
                    </div>
                  </div>

                  {collab.id !== 'fmorouche' && (
                    <button
                      onClick={() => handleDeleteCollab(collab.id)}
                      className="p-1 text-slate-300 hover:text-rose-600 transition-colors"
                      title="Supprimer ce collaborateur"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div>
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Titre / Rôle officiel :
                    </label>
                    <input
                      type="text"
                      value={collab.titre || ''}
                      onChange={(e) => handleUpdateCollabField(collab.id, 'titre', e.target.value)}
                      className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Adresse E-mail professionnelle :
                    </label>
                    <input
                      type="email"
                      value={collab.email}
                      onChange={(e) => handleUpdateCollabField(collab.id, 'email', e.target.value)}
                      className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-blue-700 font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Ligne téléphonique directe :
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={collab.tel}
                        onChange={(e) => handleUpdateCollabField(collab.id, 'tel', e.target.value)}
                        className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-mono font-bold text-xs"
                      />
                      <a
                        href={`tel:${collab.tel}`}
                        className="p-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-lg transition-colors"
                        title="Composer"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px]">
                <span className="font-semibold">Entité</span>
                <select value={collab.structure || 'compta'} onChange={(e) => handleUpdateCollabField(collab.id, 'structure', e.target.value)} className="p-1 border border-slate-300 rounded">
                  <option value="compta">Q3 Expertise</option>
                  <option value="social">{settings.socialStructureName || 'Q3 Social'}</option>
                  <option value="both">Les deux</option>
                </select>
              </label>
              <CompteAccesMini collab={collab} comptes={comptes} />
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                <span className="text-emerald-700 font-bold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Habilité à intervenir
                </span>
                <span className="text-slate-400 font-mono text-[10px]">ID: {collab.id}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Nouvel Ajout Collaborateur */}
      {newCollabModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">
                Ajouter un Collaborateur Intervenant
              </h3>
              <button
                onClick={() => setNewCollabModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-700 font-semibold block mb-1">Prénom</label>
                  <input
                    type="text"
                    value={newCollabForm.prenom || ''}
                    onChange={(e) => setNewCollabForm({ ...newCollabForm, prenom: e.target.value })}
                    placeholder="Ex: Romain"
                    className="w-full p-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-1">Nom</label>
                  <input
                    type="text"
                    value={newCollabForm.nom || ''}
                    onChange={(e) => setNewCollabForm({ ...newCollabForm, nom: e.target.value })}
                    placeholder="Ex: DHAINAUT"
                    className="w-full p-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-1">Rôle au cabinet</label>
                <select
                  value={newCollabForm.role || 'collaborateur'}
                  onChange={(e) => {
                    const r = e.target.value as any;
                    const label = r === 'expert_admin' ? 'Expert-Comptable' : 'Collaborateur Comptable';
                    setNewCollabForm({ ...newCollabForm, role: r, roleLabel: label });
                  }}
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg font-semibold"
                >
                  <option value="collaborateur">Collaborateur Comptable</option>
                  <option value="expert_admin">Expert-Comptable</option>
                </select>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-1">Intitulé / Titre</label>
                <input
                  type="text"
                  value={newCollabForm.titre || ''}
                  onChange={(e) => setNewCollabForm({ ...newCollabForm, titre: e.target.value })}
                  placeholder="Ex: Collaborateur comptable référent"
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-1">Adresse E-mail professionnelle</label>
                <input
                  type="email"
                  value={newCollabForm.email || ''}
                  onChange={(e) => setNewCollabForm({ ...newCollabForm, email: e.target.value })}
                  placeholder="r.dhainaut@q3expertise.fr"
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg font-mono"
                />
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-1">Ligne Téléphonique directe</label>
                <input
                  type="text"
                  value={newCollabForm.tel || ''}
                  onChange={(e) => setNewCollabForm({ ...newCollabForm, tel: e.target.value })}
                  placeholder="03 20 89 63 51"
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                onClick={() => setNewCollabModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
              >
                Annuler
              </button>
              <button
                onClick={handleAddCollab}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl"
              >
                Ajouter le collaborateur
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
