import React, { useEffect, useState } from 'react';
import { Copy, KeyRound, Loader2, Mail, ShieldOff, Trash2, UserPlus } from 'lucide-react';
import { apiJson as call, getServerIdentity } from '../serverSync';
import { UserProfile } from '../utils/userSession';
import { sendCabinetEmail } from '../utils/outlookMail';

interface Account {
  login: string;
  profileId: string;
  role: 'admin' | 'user';
  poste: Poste;
  disabled: boolean;
  twoFactorEnabled: boolean;
  hasPassword: boolean;
  resetRequestedAt: string | null;
  linkPending: boolean;
  createdAt: string;
}

export type Poste = 'expert' | 'chef_mission' | 'collaborateur';
export const POSTE_LABELS: Record<Poste, string> = {
  expert: 'Expert-comptable (tous les dossiers)',
  chef_mission: 'Chef de mission (tous les dossiers)',
  collaborateur: 'Collaborateur (ses dossiers)',
};

interface Props {
  team: UserProfile[];
  currentUser?: UserProfile;
}

/** Paramètres › Comptes d'accès : invitations, mots de passe oubliés, désactivation (administrateurs). */
export const AccountsPanel: React.FC<Props> = ({ team, currentUser }) => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteProfile, setInviteProfile] = useState(team[0]?.id || '');
  const [inviteRole, setInviteRole] = useState<'user' | 'admin'>('user');
  const [invitePoste, setInvitePoste] = useState<Poste>('collaborateur');
  const [link, setLink] = useState<{ login: string; url: string; hours: number; invite: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const me = getServerIdentity()?.login;


  const reload = async () => {
    try {
      setAccounts(await call('/api/admin/users'));
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  const showLink = (login: string, token: string, hours: number, invite: boolean) =>
    setLink({ login, url: `${window.location.origin}/reset?token=${token}`, hours, invite });

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await call('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ login: inviteEmail, profileId: inviteProfile, role: inviteRole, poste: invitePoste }),
      });
      showLink(data.user.login, data.token, data.hours, true);
      setInviteEmail('');
    });
  };

  const sendLinkByEmail = async () => {
    if (!link || !currentUser) return;
    const body = link.invite
      ? `Bonjour,\n\nVoici votre accès à l'espace interne du cabinet Q3 Expertise.\n\nCliquez sur ce lien pour choisir votre mot de passe (valable ${link.hours} heures, utilisable une seule fois) :\n${link.url}\n\nVotre identifiant est votre adresse e-mail : ${link.login}\n\nBien cordialement,`
      : `Bonjour,\n\nSuite à votre demande, voici le lien pour choisir un nouveau mot de passe (valable ${link.hours} heures, utilisable une seule fois) :\n${link.url}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n\nBien cordialement,`;
    try {
      const result = await sendCabinetEmail({
        recipient: link.login,
        subject: link.invite ? 'Votre accès à l’espace interne Q3 Expertise' : 'Réinitialisation de votre mot de passe — Q3 Expertise',
        body,
        senderName: `${currentUser.prenom} ${currentUser.nom}`.trim(),
        senderTitle: currentUser.titre || currentUser.roleLabel,
        senderEmail: currentUser.email,
        senderPhone: currentUser.tel,
      });
      if (result === 'sent') alert(`Lien envoyé à ${link.login}`);
    } catch (e: any) {
      alert(`Envoi impossible : ${e.message}`);
    }
  };

  const requests = accounts.filter((a) => a.resetRequestedAt);
  // Nombre de dossiers où la personne est collaborateur fixe / suppléant
  const assigned = (profileId: string) => {
    let list: { collabFixe?: string; collabSuppleant?: string }[] = [];
    try {
      list = JSON.parse(localStorage.getItem('q3_prospects_crm_v8') || '[]');
    } catch {
      /* liste illisible */
    }
    return { fixe: list.filter((p) => p.collabFixe === profileId).length, suppl: list.filter((p) => p.collabSuppleant === profileId).length };
  };
  // Administrateur principal : le plus ancien compte administrateur actif (en principe l'expert-comptable) ; les autres sont secondaires
  const principal = accounts
    .filter((a) => a.role === 'admin' && !a.disabled)
    .sort((x, y) => x.createdAt.localeCompare(y.createdAt))[0]?.login;
  const profileName = (id: string) => {
    const p = team.find((t) => t.id === id);
    return p ? `${p.prenom} ${p.nom}` : id || '—';
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6 text-xs">
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-blue-600" />
          Comptes d’accès au site
        </h3>
        <p className="text-slate-500 text-[11px] mt-0.5">
          Invitez un collaborateur : il reçoit un lien personnel pour choisir lui-même son mot de passe. Aucun mot de passe ne
          transite par vous. Le poste fixe les dossiers visibles ; le droit d’administrateur s’ajoute au poste (il en faut toujours au moins un).
        </p>
      </div>

      {error && <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl">{error}</div>}

      {/* Demandes « mot de passe oublié » */}
      {requests.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
          <div className="font-bold text-amber-900">Demandes « mot de passe oublié » ({requests.length})</div>
          {requests.map((a) => (
            <div key={a.login} className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg p-2.5">
              <span>
                <strong>{a.login}</strong> — le {new Date(a.resetRequestedAt!).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
              <span className="flex gap-2">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const d = await call(`/api/admin/users/${encodeURIComponent(a.login)}/reset-link`, { method: 'POST' });
                      showLink(a.login, d.token, d.hours, false);
                    })
                  }
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg"
                >
                  Créer le lien de réinitialisation
                </button>
                <button
                  disabled={busy}
                  onClick={() => run(async () => void (await call(`/api/admin/users/${encodeURIComponent(a.login)}/dismiss-request`, { method: 'POST' })))}
                  className="px-3 py-1.5 text-slate-500 hover:text-slate-800"
                >
                  Ignorer
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Lien généré */}
      {link && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl space-y-2">
          <div className="font-bold text-emerald-900">
            {link.invite ? 'Invitation créée' : 'Lien de réinitialisation créé'} pour {link.login}
          </div>
          <p className="text-emerald-900">
            Transmettez ce lien personnel (valable {link.hours} h, utilisable une seule fois). Il ne sera plus affiché ensuite.
          </p>
          <div className="flex gap-2">
            <input readOnly value={link.url} className="flex-1 p-2 bg-white border border-emerald-200 rounded-lg font-mono text-[11px]" onFocus={(e) => e.target.select()} />
            <button
              onClick={() => navigator.clipboard.writeText(link.url)}
              className="px-3 py-2 bg-white border border-emerald-300 rounded-lg font-semibold flex items-center gap-1"
            >
              <Copy className="w-3.5 h-3.5" /> Copier
            </button>
            <button onClick={sendLinkByEmail} className="px-3 py-2 bg-emerald-600 text-white rounded-lg font-semibold flex items-center gap-1">
              <Mail className="w-3.5 h-3.5" /> Envoyer par e-mail
            </button>
          </div>
          <button onClick={() => setLink(null)} className="text-emerald-800 underline">
            Fermer
          </button>
        </div>
      )}

      {/* Invitation */}
      <form onSubmit={handleInvite} className="p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <label className="block md:col-span-2">
          <span className="text-[11px] font-semibold text-slate-600 block mb-1">Adresse e-mail du collaborateur</span>
          <input
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="w-full p-2 bg-white border border-slate-200 rounded-lg"
            placeholder="prenom.nom@q3expertise.fr"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600 block mb-1">Fiche collaborateur</span>
          <select value={inviteProfile} onChange={(e) => setInviteProfile(e.target.value)} className="w-full p-2 bg-white border border-slate-200 rounded-lg">
            {team.map((t) => (
              <option key={t.id} value={t.id}>
                {t.prenom} {t.nom}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600 block mb-1">Poste</span>
          <select value={invitePoste} onChange={(e) => setInvitePoste(e.target.value as Poste)} className="w-full p-2 bg-white border border-slate-200 rounded-lg">
            {(Object.keys(POSTE_LABELS) as Poste[]).map((p) => (
              <option key={p} value={p}>
                {POSTE_LABELS[p]}
              </option>
            ))}
          </select>
          <span className="flex items-center gap-1.5 mt-1.5">
            <input type="checkbox" checked={inviteRole === 'admin'} onChange={(e) => setInviteRole(e.target.checked ? 'admin' : 'user')} />
            Administrateur (paramètres, comptes, attribution des dossiers)
          </span>
        </label>
        <button disabled={busy} className="md:col-span-4 py-2.5 bg-[#0d1e38] hover:bg-[#1d3a63] text-white font-bold rounded-xl flex items-center justify-center gap-2">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
          Inviter et créer le lien d’accès
        </button>
      </form>

      {/* Liste */}
      {loading ? (
        <div className="text-slate-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Chargement…
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 pr-3">Compte</th>
                <th className="py-2 pr-3">Fiche</th>
                <th className="py-2 pr-3">Poste</th>
                <th className="py-2 pr-3">Administrateur</th>
                <th className="py-2 pr-3">Dossiers attribués</th>
                <th className="py-2 pr-3">État</th>
                <th className="py-2 pr-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => {
                const self = a.login === me;
                return (
                  <tr key={a.login} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-semibold text-slate-900">
                      {a.login}
                      {self && <span className="ml-1 text-[10px] text-slate-400">(vous)</span>}
                    </td>
                    <td className="py-2 pr-3">{profileName(a.profileId)}</td>
                    <td className="py-2 pr-3">
                      <select
                        disabled={self || busy}
                        value={a.poste}
                        onChange={(e) =>
                          run(async () => void (await call(`/api/admin/users/${encodeURIComponent(a.login)}`, { method: 'PATCH', body: JSON.stringify({ poste: e.target.value }) })))
                        }
                        className="p-1 border border-slate-200 rounded"
                      >
                        {(Object.keys(POSTE_LABELS) as Poste[]).map((p) => (
                          <option key={p} value={p}>
                            {POSTE_LABELS[p]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-3">
                      <label className="flex items-center gap-1.5" title={self ? 'Un autre administrateur doit modifier vos propres droits' : ''}>
                        <input
                          type="checkbox"
                          disabled={self || busy}
                          checked={a.role === 'admin'}
                          onChange={(e) =>
                            run(async () => void (await call(`/api/admin/users/${encodeURIComponent(a.login)}`, { method: 'PATCH', body: JSON.stringify({ role: e.target.checked ? 'admin' : 'user' }) })))
                          }
                        />
                        {a.role === 'admin' ? (a.login === principal ? 'Principal' : 'Secondaire') : 'Non'}
                      </label>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {a.poste === 'collaborateur' ? `${assigned(a.profileId).fixe} fixe · ${assigned(a.profileId).suppl} suppléant` : 'Tous'}
                    </td>
                    <td className="py-2 pr-3 space-x-1">
                      {a.disabled ? (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">Désactivé</span>
                      ) : !a.hasPassword ? (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">Invitation en attente</span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">Actif</span>
                      )}
                      <span className={`px-1.5 py-0.5 rounded ${a.twoFactorEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                        2FA {a.twoFactorEnabled ? 'oui' : 'non'}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap space-x-1">
                      <button
                        disabled={busy}
                        title="Créer un lien pour choisir un nouveau mot de passe"
                        onClick={() =>
                          run(async () => {
                            const d = await call(`/api/admin/users/${encodeURIComponent(a.login)}/reset-link`, { method: 'POST' });
                            showLink(a.login, d.token, d.hours, !a.hasPassword);
                          })
                        }
                        className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50"
                      >
                        {a.hasPassword ? 'Lien mot de passe' : 'Renvoyer l’invitation'}
                      </button>
                      {a.twoFactorEnabled && (
                        <button
                          disabled={busy}
                          title="Téléphone perdu : le collaborateur devra réactiver la double authentification"
                          onClick={() =>
                            window.confirm(`Réinitialiser la double authentification de ${a.login} ?`) &&
                            run(async () => void (await call(`/api/admin/users/${encodeURIComponent(a.login)}/2fa-reset`, { method: 'POST' })))
                          }
                          className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50"
                        >
                          <ShieldOff className="w-3.5 h-3.5 inline" /> 2FA
                        </button>
                      )}
                      {!self && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => void (await call(`/api/admin/users/${encodeURIComponent(a.login)}`, { method: 'PATCH', body: JSON.stringify({ disabled: !a.disabled }) })))
                          }
                          className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50"
                        >
                          {a.disabled ? 'Réactiver' : 'Désactiver'}
                        </button>
                      )}
                      {!self && (
                        <button
                          disabled={busy}
                          title="Supprimer le compte"
                          onClick={() =>
                            window.confirm(`Supprimer définitivement le compte ${a.login} ?`) &&
                            run(async () => void (await call(`/api/admin/users/${encodeURIComponent(a.login)}`, { method: 'DELETE' })))
                          }
                          className="px-2 py-1 border border-rose-200 text-rose-600 rounded hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
