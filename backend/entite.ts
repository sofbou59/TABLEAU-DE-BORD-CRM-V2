/** Structure du cabinet : Q3 Expertise (compta) ou Q3 Social (social). Chaque connexion a ses propres réglages. */
export type Entite = 'compta' | 'social';
export const entiteOf = (v: unknown): Entite => (v === 'social' ? 'social' : 'compta');
/** Clé des réglages serveur : « pennylane » pour Q3, « pennylaneSocial » pour Q3 Social. */
export const keyFor = (base: string, e: Entite) => (e === 'social' ? `${base}Social` : base);
