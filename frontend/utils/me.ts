import { getServerIdentity } from '../serverSync';
import { getStoredTeamList, USERS_LIST, UserProfile } from './userSession';

/** Profil de la personne connectée (compte authentifié par le serveur). */
export function getMe(): UserProfile {
  const identity = getServerIdentity();
  const profileId = identity?.profileId || '';
  const found = getStoredTeamList().find((u) => u.id === profileId) || USERS_LIST.find((u) => u.id === profileId);
  if (found) return found;
  return {
    id: profileId || 'inconnu',
    nom: identity?.login || 'Utilisateur',
    prenom: '',
    initiales: (identity?.login || '?').slice(0, 2).toUpperCase(),
    role: identity?.role === 'admin' ? 'expert_admin' : 'collaborateur',
    roleLabel: identity?.role === 'admin' ? 'Administrateur' : 'Collaborateur',
    titre: '',
    email: identity?.login || '',
    tel: '',
    avatarColor: 'bg-slate-600',
  } as UserProfile;
}

/** « Prénom Nom » d'un profil (identifiant de compte), sinon l'identifiant. */
export function nomDe(profileId?: string): string {
  if (!profileId) return '—';
  const u = getStoredTeamList().find((x) => x.id === profileId) || USERS_LIST.find((x) => x.id === profileId);
  return u ? `${u.prenom} ${u.nom}`.trim() : profileId;
}
