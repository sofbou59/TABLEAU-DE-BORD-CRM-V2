/**
 * Service API Gouvernementale Française pour la recherche d'entreprises (INSEE / RNE)
 * et le géocodage d'adresses (Base Adresse Nationale - BAN).
 * 
 * APIs 100% publiques, officielles et gratuites sans clé d'API requise :
 * - Recherche Entreprises (DINUM / INSEE) : https://recherche-entreprises.api.gouv.fr
 * - Base Adresse Nationale (BAN) : https://api-adresse.data.gouv.fr
 */

export interface InseeEntrepriseResult {
  siren: string;
  nom_complet: string;
  nom_raison_sociale: string;
  sigle?: string;
  forme_juridique?: string;
  nature_juridique?: string;
  categorie_entreprise?: string;
  date_creation?: string;
  activite_principale?: string; // Code APE
  activite_principale_libelle?: string;
  siege: {
    siret: string;
    adresse: string;
    code_postal: string;
    commune: string;
    voie?: string;
    numero_voie?: string;
    type_voie?: string;
    libelle_voie?: string;
  };
  dirigeants?: {
    nom: string;
    prenoms: string;
    qualite: string;
  }[];
}

export interface BanAdresseResult {
  label: string;
  name: string;
  postcode: string;
  city: string;
  context: string;
}

// Map des formes juridiques INSEE vers formes courantes du cabinet
export const mapNatureJuridiqueToForme = (nature = '', raison = ''): string => {
  const n = nature.toLowerCase();
  const r = raison.toUpperCase();

  if (r.startsWith('SASU ') || r.endsWith(' SASU') || n.includes('société par actions simplifiée à associé unique')) {
    return 'SASU';
  }
  if (r.startsWith('SAS ') || r.endsWith(' SAS') || n.includes('société par actions simplifiée')) {
    return 'SAS';
  }
  if (r.startsWith('EURL ') || r.endsWith(' EURL') || n.includes('sarl unipersonnelle') || n.includes('société à responsabilité limitée (sans autre indication) à associé unique')) {
    return 'EURL';
  }
  if (r.startsWith('SARL ') || r.endsWith(' SARL') || n.includes('société à responsabilité limitée')) {
    return 'SARL';
  }
  if (r.startsWith('SCI ') || r.endsWith(' SCI') || n.includes('société civile immobilière')) {
    return 'SCI';
  }
  if (n.includes('entrepreneur individuel') || n.includes('profession libérale') || n.includes('artisan')) {
    return 'EI';
  }
  if (n.includes('société civile professionnelle') || n.includes('scp')) {
    return 'SCP';
  }
  return 'SAS';
};

// Dictionnaire des codes APE courants pour enrichir l'activité exercée
export const NAF_LIBELLES: Record<string, string> = {
  '6201Z': 'Programmation informatique et développement de logiciels',
  '6202A': 'Conseil en systèmes et logiciels informatiques',
  '6202B': 'Tierce maintenance de systèmes et d’applications informatiques',
  '7022Z': 'Conseil pour les affaires et autres conseils de gestion',
  '7111Z': 'Activités d’architecture et maîtrise d’œuvre',
  '7112B': 'Ingénierie, études techniques et diagnostics',
  '7311Z': 'Activités des agences de publicité et communication',
  '7410Z': 'Activités spécialisées de design',
  '4120A': 'Construction de maisons individuelles',
  '4120B': 'Construction d’autres bâtiments',
  '4321A': 'Travaux d’installation électrique dans tous locaux',
  '4322A': 'Travaux d’installation d’eau et de gaz en tous locaux (plomberie)',
  '4332A': 'Travaux de menuiserie bois et PVC',
  '4711D': 'Supermarchés et commerces d’alimentation générale',
  '5610A': 'Restauration traditionnelle',
  '5610C': 'Restauration de type rapide',
  '6820B': 'Location de terrains et d’autres biens immobiliers (SCI)',
  '8621Z': 'Activité des médecins généralistes',
  '8622A': 'Activités de radiodiagnostic et de radiothérapie',
  '8690D': 'Activités des infirmiers et des sages-femmes',
  '8690E': 'Activités des masseurs-kinésithérapeutes',
  '9602A': 'Coiffure et soins de beauté',
};

/**
 * Recherche une entreprise par SIREN (9 chiffres) ou dénomination via l'API officielle
 */
export const fetchEntrepriseBySiren = async (query: string): Promise<InseeEntrepriseResult | null> => {
  const cleaned = query.replace(/\s/g, '');
  if (!cleaned || cleaned.length < 3) return null;

  try {
    const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(cleaned)}&page=1&per_page=1`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;

    const data = await res.json();
    if (!data.results || data.results.length === 0) return null;

    const ent = data.results[0];
    const siege = ent.siege || {};

    let adresseClean = siege.adresse || '';
    if (!adresseClean && siege.numero_voie) {
      adresseClean = `${siege.numero_voie} ${siege.type_voie || ''} ${siege.libelle_voie || ''}`.trim();
    }

    const apeCode = ent.activite_principale ? ent.activite_principale.replace('.', '') : '';
    const apeLibelle = NAF_LIBELLES[apeCode] || ent.activite_principale_libelle || 'Prestations de services et activités commerciales';

    return {
      siren: ent.siren,
      nom_complet: ent.nom_complet || ent.nom_raison_sociale,
      nom_raison_sociale: ent.nom_raison_sociale || ent.nom_complet,
      sigle: ent.sigle,
      forme_juridique: mapNatureJuridiqueToForme(ent.nature_juridique, ent.nom_complet),
      nature_juridique: ent.nature_juridique,
      categorie_entreprise: ent.categorie_entreprise,
      date_creation: ent.date_creation,
      activite_principale: apeCode,
      activite_principale_libelle: apeLibelle,
      siege: {
        siret: siege.siret || `${ent.siren}00018`,
        adresse: adresseClean,
        code_postal: siege.code_postal || '',
        commune: siege.commune || '',
        voie: siege.libelle_voie,
        numero_voie: siege.numero_voie,
      },
      dirigeants: ent.dirigeants || [],
    };
  } catch (err) {
    console.warn('Erreur appel recherche-entreprises.api.gouv.fr', err);
    return null;
  }
};

/**
 * Recherche d'adresses en temps réel via la Base Adresse Nationale (BAN)
 */
export const searchAdressesBan = async (query: string): Promise<BanAdresseResult[]> => {
  if (!query || query.length < 3) return [];
  try {
    const url = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(query)}&limit=5`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.features || []).map((f: any) => ({
      label: f.properties.label,
      name: f.properties.name,
      postcode: f.properties.postcode,
      city: f.properties.city,
      context: f.properties.context,
    }));
  } catch (e) {
    return [];
  }
};

/**
 * Génère automatiquement la ville à partir d'un code postal français (5 chiffres)
 */
export const fetchCityByPostalCode = async (postcode: string): Promise<string | null> => {
  const clean = postcode.replace(/\s/g, '');
  if (clean.length !== 5 || isNaN(Number(clean))) return null;
  try {
    const url = `https://api-adresse.data.gouv.fr/search/?q=${clean}&type=municipality&limit=1`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.features && data.features.length > 0) {
      return data.features[0].properties.city || null;
    }
    return null;
  } catch (e) {
    return null;
  }
};
