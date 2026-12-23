/**
 * Gestion multi-utilisateurs & Synchronisation collaborative en temps réel
 * Q3 Expertise
 */

export interface UserProfile {
  id: string;
  nom: string;
  prenom: string;
  initiales: string;
  role: 'collaborateur' | 'expert_admin';
  /** Entité : Q3 Expertise (compta), Q3 Social (social) ou les deux (absent = Q3 Expertise) */
  structure?: 'compta' | 'social' | 'both';
  roleLabel: string;
  titre: string;
  email: string;
  tel: string;
  avatarColor: string;
}

export const USERS_LIST: UserProfile[] = [
  {
    id: 'sbouzyarsit',
    nom: 'BOUZYARSIT',
    prenom: 'Sofiane',
    initiales: 'SB',
    role: 'expert_admin',
    roleLabel: 'Expert-Comptable Associé',
    titre: 'Expert-Comptable Dirigeant',
    email: 'sofbou@hotmail.fr',
    tel: '03 20 89 63 50',
    avatarColor: 'bg-emerald-600',
  },
  {
    id: 'rdhainaut',
    nom: 'DHAINAUT',
    prenom: 'Romain',
    initiales: 'RD',
    role: 'collaborateur',
    roleLabel: 'Collaborateur Comptable',
    titre: 'Collaborateur comptable référent',
    email: 'r.dhainaut@q3expertise.fr',
    tel: '03 20 89 63 51',
    avatarColor: 'bg-blue-600',
  },
  {
    id: 'fmorouche',
    nom: 'MOROUCHE',
    prenom: 'Farid',
    initiales: 'FM',
    role: 'expert_admin',
    roleLabel: 'Expert-Comptable',
    titre: 'Expert-Comptable',
    email: 'f.morouche@q3expertise.fr',
    tel: '03 20 89 63 50',
    avatarColor: 'bg-emerald-700',
  },
  {
    id: 'sbelkacem',
    nom: 'BELKACEM',
    prenom: 'Sarah',
    initiales: 'SB',
    role: 'collaborateur',
    roleLabel: 'Responsable Pôle Social & Paie',
    titre: 'Gestionnaire de paie & RH',
    email: 's.belkacem@q3expertise.fr',
    tel: '03 20 89 63 53',
    avatarColor: 'bg-purple-600',
  },
  {
    id: 'khadid',
    nom: 'HADID',
    prenom: 'Kamel',
    initiales: 'KH',
    role: 'expert_admin',
    roleLabel: 'Expert-Comptable & Associé',
    titre: 'Direction générale & Arbitrage',
    email: 'k.hadid@q3expertise.fr',
    tel: '03 20 89 63 52',
    avatarColor: 'bg-slate-800',
  },
];

export const getStoredTeamList = (): UserProfile[] => {
  try {
    const saved = localStorage.getItem('q3_team_collaborateurs_v1');
    if (saved) return JSON.parse(saved);
  } catch (e) {}
  return USERS_LIST;
};

export const saveStoredTeamList = (team: UserProfile[]) => {
  try {
    localStorage.setItem('q3_team_collaborateurs_v1', JSON.stringify(team));
  } catch (e) {}
};

// Broadcast channel pour synchronisation inter-onglets instantanée sans latence
let broadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    broadcastChannel = new BroadcastChannel('q3_realtime_crm_sync');
  }
} catch (e) {
  console.warn('BroadcastChannel non supporté');
}

export interface SyncEvent {
  type: 'PROSPECT_UPDATED' | 'PROSPECT_ADDED' | 'PROSPECT_DELETED' | 'DOCS_UPDATED' | 'USER_ACTIVITY';
  userId: string;
  userName: string;
  timestamp: string;
  message: string;
  payload?: any;
}

export const broadcastSyncEvent = (event: Omit<SyncEvent, 'timestamp'>) => {
  const fullEvent: SyncEvent = {
    ...event,
    timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  };

  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage(fullEvent);
    } catch (e) {
      console.warn('Erreur envoi BroadcastChannel', e);
    }
  }

  // Stocker également dans le localStorage pour déclencher l'événement storage
  try {
    localStorage.setItem('q3_last_sync_event', JSON.stringify(fullEvent));
  } catch (e) {}
};

export const subscribeToSyncEvents = (callback: (event: SyncEvent) => void): (() => void) => {
  const handleBroadcast = (e: MessageEvent) => {
    if (e.data && e.data.type) {
      callback(e.data);
    }
  };

  const handleStorage = (e: StorageEvent) => {
    if (e.key === 'q3_last_sync_event' && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        callback(parsed);
      } catch (err) {}
    }
  };

  if (broadcastChannel) {
    broadcastChannel.addEventListener('message', handleBroadcast);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }

  return () => {
    if (broadcastChannel) {
      broadcastChannel.removeEventListener('message', handleBroadcast);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
};
