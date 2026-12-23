import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { config } from './config';

/**
 * Procès-verbal d'approbation des comptes (AGO / décisions de l'associé unique) et déclaration de confidentialité,
 * rédigés à partir des réponses de l'assistant. La mise en page est celle des modèles Word du cabinet : chaque
 * paragraphe reprend exactement les propriétés (styles, retraits, polices) du paragraphe équivalent du modèle.
 * Le document produit reste un brouillon à relire : il est modifiable dans Word avant signature.
 */

export interface Associe {
  nom: string;
  type: 'physique' | 'morale';
  /** Pour une personne morale : son représentant */
  representant?: string;
  titres: number;
}

export interface AgoData {
  raisonSociale: string;
  forme: string;
  capital: number;
  siege: string;
  cpVille: string;
  rcs: string;
  /** Date de clôture de l'exercice (AAAA-MM-JJ) */
  exerciceClos: string;
  premierExercice: boolean;
  dateAg: string;
  heureAg: string;
  lieuAg: string;
  dirigeantNom: string;
  dirigeantCiv: 'M.' | 'Mme';
  associes: Associe[];
  /** Résultat de l'exercice : positif = bénéfice, négatif = perte */
  resultat: number;
  reportANouveauAnterieur: number;
  autresReserves: number;
  dotationReserveLegale: number;
  dividendes: number;
  soldeVers: 'report_a_nouveau' | 'autres_reserves';
  datePaiementDividendes: string;
  dividendesAnterieurs: { exercice: string; montant: number; eligibleAbattement: boolean }[];
  depensesSomptuaires: number;
  conventions: string[];
  vote: 'unanimite' | 'majorite';
  villeSignature: string;
  confidentialite: 'aucune' | 'micro' | 'petite';
}

// ─── Nombres et dates en lettres ────────────────────────────────────────────
const UNITES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const DIZAINES = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
function moinsDeCent(n: number): string {
  if (n <= 16) return UNITES[n];
  if (n < 20) return `dix-${UNITES[n - 10]}`;
  if (n < 70) {
    const d = Math.floor(n / 10);
    const u = n % 10;
    return u === 0 ? DIZAINES[d] : u === 1 ? `${DIZAINES[d]}-et-un` : `${DIZAINES[d]}-${UNITES[u]}`;
  }
  if (n < 80) return n === 71 ? 'soixante-et-onze' : `soixante-${moinsDeCent(n - 60)}`;
  return n === 80 ? 'quatre-vingts' : `quatre-vingt-${moinsDeCent(n - 80)}`;
}
export function enLettres(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n < 100) return moinsDeCent(n);
  if (n < 1000) {
    const c = Math.floor(n / 100);
    const r = n % 100;
    const cent = c === 1 ? 'cent' : `${UNITES[c]} cent${r === 0 ? 's' : ''}`;
    return r ? `${cent} ${moinsDeCent(r)}` : cent;
  }
  const m = Math.floor(n / 1000);
  const r = n % 1000;
  const mille = m === 1 ? 'mille' : `${enLettres(m)} mille`;
  return r ? `${mille} ${enLettres(r)}` : mille;
}
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const d = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`);
export const dateLongue = (iso: string) => {
  const x = d(iso);
  return `${x.getDate() === 1 ? '1er' : x.getDate()} ${MOIS[x.getMonth()]} ${x.getFullYear()}`;
};
const montant = (v: number) =>
  `${Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ')} €`;

// ─── Vocabulaire selon la forme ─────────────────────────────────────────────
function vocabulaire(forme: string) {
  const f = forme.toUpperCase();
  const sas = /SAS|SA\b/.test(f);
  const sci = /^SCI|^SC\b|SCM/.test(f);
  return {
    sas,
    sci,
    titre: sas ? 'action' : 'part sociale',
    titres: sas ? 'actions' : 'parts sociales',
    dirigeant: sas ? 'président' : 'gérant',
    articleConventions: sas ? "l'article L.227-10 du Code de commerce" : sci ? '' : "l'article L.223-19 du Code de commerce",
    formeLongue:
      { SASU: 'Société par actions simplifiée unipersonnelle', SAS: 'Société par actions simplifiée', SARL: 'Société à responsabilité limitée', EURL: 'Société à responsabilité limitée unipersonnelle', SCI: 'Société civile immobilière', SA: 'Société anonyme', SELARL: "Société d'exercice libéral à responsabilité limitée" }[f] || forme,
  };
}

/** Contrôles avant génération (montants incohérents, réserve légale, etc.) : liste d'alertes, jamais bloquantes. */
export function controlesAgo(a: AgoData): string[] {
  const out: string[] = [];
  const distribuable = a.resultat + a.reportANouveauAnterieur - a.dotationReserveLegale + a.autresReserves;
  if (a.dividendes > 0 && a.dividendes > distribuable + 0.005) out.push(`Dividendes (${montant(a.dividendes)}) supérieurs aux sommes distribuables (${montant(distribuable)}).`);
  const totalTitres = a.associes.reduce((s, x) => s + (x.titres || 0), 0);
  if (!a.associes.length) out.push('Aucun associé renseigné.');
  if (a.dividendes > 0 && !totalTitres) out.push('Nombre de titres inconnu : impossible de calculer le dividende par titre.');
  if (a.resultat < 0 && a.dotationReserveLegale > 0) out.push('Pas de dotation à la réserve légale en cas de perte.');
  return out;
}

// ─── Construction des paragraphes ───────────────────────────────────────────
type Bloc = { role: string; text: string };
const P = (role: string, text = ''): Bloc => ({ role, text });

export function blocsAgo(a: AgoData): Bloc[] {
  const v = vocabulaire(a.forme);
  const unique = a.associes.length === 1;
  const totalTitres = a.associes.reduce((s, x) => s + (x.titres || 0), 0);
  const physique = a.associes.some((x) => x.type === 'physique');
  const qui = unique ? "L'associé unique" : "L'assemblée générale";
  const clos = dateLongue(a.exerciceClos);
  const ag = d(a.dateAg);
  const [hh, mm] = (a.heureAg || '10:00').split(':').map(Number);
  const vote = unique ? '' : a.vote === 'unanimite' ? 'Cette résolution est adoptée à l’unanimité.' : 'Cette résolution est adoptée à la majorité requise.';
  const associeTexte = (x: Associe) =>
    x.type === 'morale' ? `La société ${x.nom}${x.representant ? `, représentée par ${x.representant},` : ''}` : x.nom;
  const b: Bloc[] = [];

  b.push(P('societe', a.raisonSociale), P('sous_titre', `${v.formeLongue} au capital de ${montant(a.capital)}`), P('sous_titre', `Siège social : ${a.siege}`));
  if (a.cpVille) b.push(P('sous_titre', a.cpVille));
  if (a.rcs) b.push(P('sous_titre', a.rcs));
  b.push(P('trait', '_____'), P('para'));
  b.push(
    P(
      'titre',
      unique
        ? `DÉCISIONS ANNUELLES ORDINAIRES DE L'ASSOCIÉ UNIQUE EN DATE DU ${dateLongue(a.dateAg).toUpperCase()}`
        : `PROCÈS-VERBAL DE L'ASSEMBLÉE GÉNÉRALE ORDINAIRE ANNUELLE DU ${dateLongue(a.dateAg).toUpperCase()}`,
    ),
    P('para'),
  );
  b.push(P('para', `L’an ${enLettres(ag.getFullYear())},`));
  b.push(P('para', `Le ${ag.getDate() === 1 ? 'premier' : enLettres(ag.getDate())} ${MOIS[ag.getMonth()]}, à ${enLettres(hh || 0)} heure${hh > 1 ? 's' : ''}${mm ? ` ${enLettres(mm)}` : ''},`));

  if (unique) {
    const x = a.associes[0];
    b.push(P('para', `${x.type === 'morale' ? associeTexte(x) : `${x.nom}`}, agissant en qualité d'associé unique de la société ${a.raisonSociale}, a procédé à l'examen des comptes annuels de l'exercice clos le ${clos}.`));
  } else {
    b.push(P('para', `Les associés de la société ${a.raisonSociale} se sont réunis en assemblée générale ordinaire annuelle, ${a.lieuAg ? `à ${a.lieuAg}` : 'au siège social'}, sur convocation du ${v.dirigeant}.`));
    b.push(P('para', 'Sont présents ou représentés :'));
    for (const x of a.associes) b.push(P('retrait', `-${associeTexte(x).replace(/,$/, '')}, titulaire de ${x.titres} ${x.titres > 1 ? v.titres : v.titre},`));
    b.push(P('para', `soit ${totalTitres} ${v.titres} sur les ${totalTitres} composant le capital social. L'assemblée peut valablement délibérer.`));
    b.push(P('para', `L'assemblée est présidée par ${a.dirigeantCiv} ${a.dirigeantNom}, ${v.dirigeant}.`));
  }
  b.push(P('para', `Le ${v.dirigeant} a établi et arrêté les comptes annuels de l’exercice susvisé.`), P('para'));
  b.push(P('para', `${unique ? "L'associé unique est" : "L'assemblée est"} en possession des documents suivants :`));
  b.push(
    P('retrait', `-l'inventaire des valeurs actives et passives de la société, le bilan, le compte de résultat et l'annexe de l'exercice clos le ${clos},`),
    P('retrait', '-le tableau des résultats financiers,'),
    P('retrait', '-le texte des résolutions proposées.'),
  );
  b.push(P('para', `Les points suivants font l’objet des décisions à prendre par ${unique ? "l'associé unique" : "l'assemblée"} :`));
  b.push(P('retrait', '-Approbation des comptes annuels,'), P('retrait', '-Affectation des résultats,'));
  if (v.articleConventions) b.push(P('retrait', `-Approbation des conventions visées à ${v.articleConventions},`));
  b.push(P('retrait', '-Pouvoirs pour les formalités,'), P('retrait', '-Questions diverses.'), P('para'));

  const nom = ['PREMIÈRE', 'DEUXIÈME', 'TROISIÈME', 'QUATRIÈME', 'CINQUIÈME'];
  let n = 0;
  const decision = () => P('decision', `${nom[n++]} ${unique ? 'DÉCISION' : 'RÉSOLUTION'}`);

  // 1. Approbation des comptes
  b.push(decision());
  b.push(
    P(
      'para',
      `${qui} approuve les comptes annuels arrêtés à la date du ${clos} tels qu'ils ont été établis, ainsi que les opérations traduites dans ces comptes et résumées dans ces rapports et donne quitus de sa gestion au ${v.dirigeant}.`,
    ),
  );
  b.push(
    P(
      'para',
      a.depensesSomptuaires > 0
        ? `${qui} prend acte que les comptes de l'exercice écoulé, conformément aux dispositions de l'article 223 quater du Code général des impôts, prennent en charge une somme de ${montant(a.depensesSomptuaires)} correspondant à des dépenses non déductibles du résultat fiscal au sens des dispositions de l'article 39-4 du même code.`
        : `${qui} prend acte que les comptes de l'exercice écoulé, conformément aux dispositions de l'article 223 quater du Code général des impôts, ne prennent pas en charge de dépenses non déductibles du résultat fiscal au sens des dispositions de l'article 39-4 du même code.`,
    ),
  );
  if (vote) b.push(P('para', vote));

  // 2. Affectation du résultat
  b.push(decision());
  const solde = a.resultat + a.reportANouveauAnterieur - a.dotationReserveLegale - a.dividendes;
  const compteSolde = a.soldeVers === 'autres_reserves' ? 'au compte "Autres réserves"' : 'au compte "Report à nouveau"';
  if (a.resultat >= 0) {
    b.push(P('para', `${qui} décide d'affecter le bénéfice de l'exercice clos le ${clos}, s'élevant à ${montant(a.resultat)}, de la manière suivante :`));
    b.push(P('montant', `- Bénéfice de l'exercice ........................................................................ ${montant(a.resultat)}`));
    if (a.reportANouveauAnterieur) b.push(P('montant', `- Report à nouveau antérieur ............................................................ ${a.reportANouveauAnterieur < 0 ? '-' : ''}${montant(a.reportANouveauAnterieur)}`));
    if (a.dotationReserveLegale > 0) b.push(P('montant', `- À la réserve légale .......................................................................... ${montant(a.dotationReserveLegale)}`));
    if (a.dividendes > 0) {
      b.push(P('montant', `- À la distribution de dividendes ..................................................... ${montant(Math.min(a.dividendes, a.resultat + a.reportANouveauAnterieur - a.dotationReserveLegale))}`));
      if (a.dividendes > a.resultat + a.reportANouveauAnterieur - a.dotationReserveLegale)
        b.push(P('montant', `- Prélevés sur le compte "Autres réserves" ................................................ ${montant(a.dividendes - (a.resultat + a.reportANouveauAnterieur - a.dotationReserveLegale))}`));
    }
    b.push(P('montant', `- Le solde, soit ................................................................................ ${montant(Math.max(solde, 0))} ${compteSolde}`));
  } else {
    b.push(
      P(
        'para',
        `${qui} décide d'affecter la perte de l'exercice clos le ${clos}, s'élevant à ${montant(a.resultat)}, en totalité au compte "Report à nouveau", qui se trouve ainsi porté à ${a.reportANouveauAnterieur + a.resultat < 0 ? '-' : ''}${montant(a.reportANouveauAnterieur + a.resultat)}.`,
      ),
    );
    if (a.dividendes > 0) b.push(P('para', `${qui} décide en outre de distribuer un dividende de ${montant(a.dividendes)}, prélevé sur le compte "Autres réserves".`));
  }
  if (a.dividendes > 0 && totalTitres) {
    const parTitre = Math.floor((a.dividendes / totalTitres) * 100) / 100;
    b.push(P('para'), P('para', `En conséquence, chaque ${v.titre} se verra attribuer un dividende de ${montant(parTitre)}.`));
    b.push(
      P(
        'para',
        `Ce dividende sera mis en paiement au plus tard le ${dateLongue(a.datePaiementDividendes)}${physique ? ', sous déduction, pour les associés personnes physiques, des prélèvements sociaux et du prélèvement forfaitaire non libératoire de l’impôt sur le revenu' : ''}.`,
      ),
    );
    if (physique) b.push(P('para', "Pour les associés personnes physiques optant pour l'imposition au barème progressif, ces dividendes sont éligibles à l'abattement de 40 % prévu à l'article 158, 3-2° du Code général des impôts."));
  }
  b.push(P('sous_titre_para', 'Dividendes antérieurement distribués'));
  if (a.premierExercice) {
    b.push(P('para', `${qui}, pour répondre aux prescriptions de l'article 243 bis du Code général des impôts, s'agissant du premier exercice social, rappelle qu'il n'a été procédé à aucune distribution antérieure de dividendes.`));
  } else if (!a.dividendesAnterieurs.some((x) => x.montant > 0)) {
    b.push(P('para', `${qui}, pour répondre aux prescriptions de l'article 243 bis du Code général des impôts, rappelle qu'aucune distribution de dividendes n'est intervenue au titre des trois exercices précédents.`));
  } else {
    b.push(P('para', `${qui}, pour répondre aux prescriptions de l'article 243 bis du Code général des impôts, rappelle que les dividendes distribués au titre des trois exercices précédents ont été les suivants :`));
    for (const x of a.dividendesAnterieurs)
      b.push(P('retrait', `-Exercice clos le ${dateLongue(x.exercice)} : ${montant(x.montant)}${x.montant > 0 ? (x.eligibleAbattement ? ", éligibles à l'abattement de 40 %" : ", non éligibles à l'abattement de 40 %") : ''}`));
  }
  if (vote) b.push(P('para', vote));

  // 3. Conventions réglementées
  if (v.articleConventions) {
    b.push(decision());
    if (a.conventions.length) {
      b.push(P('para', `${qui} approuve les conventions visées à ${v.articleConventions}, conclues ou poursuivies au cours de l'exercice écoulé, telles qu'elles résultent du rapport spécial, entre :`));
      for (const c of a.conventions) b.push(P('liste', c));
    } else {
      b.push(P('para', `${qui} prend acte qu'aucune convention visée à ${v.articleConventions} n'a été conclue ni poursuivie au cours de l'exercice écoulé.`));
    }
    if (vote) b.push(P('para', vote));
  }

  // 4. Pouvoirs
  b.push(decision());
  b.push(P('para', `${qui} confère tous pouvoirs au porteur d'un original, d'une copie ou d'un extrait du présent procès-verbal pour accomplir toutes formalités de dépôt et de publicité.`));
  if (vote) b.push(P('para', vote));

  b.push(P('para'));
  b.push(
    P(
      'para',
      unique
        ? "De tout ce que dessus, il a été dressé le présent procès-verbal qui, après lecture, a été signé par l'associé unique et sera consigné sur le registre des décisions."
        : "L'ordre du jour étant épuisé, la séance est levée. De tout ce que dessus, il a été dressé le présent procès-verbal qui, après lecture, a été signé par le président de séance et sera consigné sur le registre des assemblées.",
    ),
    P('para'),
    P('para'),
  );
  b.push(P('signature', unique ? "L'associé unique" : 'Le président de séance'));
  return b;
}

export function blocsDc(a: AgoData): Bloc[] {
  const micro = a.confidentialite === 'micro';
  const v = vocabulaire(a.forme);
  const signataire = `${a.dirigeantNom}, en sa qualité de ${v.dirigeant}`;
  const b: Bloc[] = [
    P('cadre_vide'),
    P('cadre_titre', micro ? 'Déclaration de confidentialité des comptes annuels - Micro-entreprises' : 'Déclaration de confidentialité du compte de résultat - Petites entreprises'),
    P('cadre_vide'),
    P('para'),
    P('section', 'Déclarant (Informations telles que figurant au RCS)'),
    P('para'),
    P('para', `Dénomination ou raison sociale de la personne morale : ${a.raisonSociale},`),
    P('para', `Immatriculée au RCS, numéro : ${a.rcs},`),
    P('para', `Identité et qualité du représentant légal signataire : ${signataire}.`),
    P('para'),
    P('section', 'Objet de la déclaration'),
    P('para'),
    P(
      'para',
      micro
        ? `Déclare que les comptes annuels de l'exercice clos le ${dateLongue(a.exerciceClos)} et qui sont déposés en annexe au registre du commerce et des sociétés ne seront pas rendus publics en application de l'article L. 232-25 du code de commerce et du premier alinéa de l'article L. 524-6-6 du code rural et de la pêche maritime.`
        : `Déclare que le compte de résultat de l'exercice clos le ${dateLongue(a.exerciceClos)}, déposé en annexe au registre du commerce et des sociétés, ne sera pas rendu public en application du deuxième alinéa de l'article L. 232-25 du code de commerce et du deuxième alinéa de l'article L. 524-6-6 du code rural et de la pêche maritime.`,
    ),
    P('para'),
    P('section', 'Engagement du déclarant'),
    P('para'),
    P(
      'para',
      micro
        ? "Le (La) soussigné (e) atteste sur l'honneur que les renseignements contenus dans la présente déclaration sont exacts et que la société susvisée répond à la définition des microentreprises au sens de l'article L. 123-16-1 du code de commerce, n'est pas mentionnée à l'article L. 123-16-2 et n'a pas pour activité la gestion des titres de participations et de valeurs mobilières."
        : "Le (La) soussigné (e) atteste sur l'honneur que les renseignements contenus dans la présente déclaration sont exacts et que la société susvisée répond à la définition des petites entreprises au sens de l'article L. 123-16 du code de commerce et n'est pas mentionnée à l'article L. 123-16-2 du même code.",
    ),
    P('para'),
    P('para', "Toute fausse déclaration de confidentialité des comptes annuels constitue un faux et usage de faux passible des peines d'amende et d'emprisonnement prévues aux articles 441-1 et suivants du code pénal."),
    P('para'),
    P('para', `Fait à ${a.villeSignature || '…'}, `),
    P('para', `le ${dateLongue(a.dateAg)}.`),
    P('para'),
    P('signature', `Le ${v.dirigeant}`),
    P('para'),
    P('nota', 'NOTA : '),
    P('nota', "Conformément à l'article 5 de l'arrêté du 30 mai 2016, les présentes dispositions du présent arrêté s'appliquent aux comptes afférents aux exercices clos à compter du 31 décembre 2015 et déposés à compter du 7 août 2016."),
  ];
  return b;
}

// ─── Assemblage du Word à partir du modèle du cabinet ───────────────────────
const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function templatePath(kind: 'ago' | 'dc') {
  const name = kind === 'ago' ? 'ago-modele.docx' : 'dc-modele.docx';
  const custom = path.join(config.dataDir, 'templates', name);
  return fs.existsSync(custom) ? custom : path.resolve('backend/templates', name);
}

export async function buildWord(kind: 'ago' | 'dc', blocs: Bloc[]): Promise<Buffer> {
  const zip = await JSZip.loadAsync(fs.readFileSync(templatePath(kind)), { createFolders: false });
  const xml = await zip.file('word/document.xml')!.async('string');
  const start = xml.indexOf('<w:body>') + 8;
  const end = xml.indexOf('</w:body>');
  const body = xml.slice(start, end);
  // Paragraphes-types du modèle : un par rôle (texte « ROLE:x »)
  const kit = new Map<string, { ppr: string; rpr: string }>();
  for (const p of body.match(/<w:p>.*?<\/w:p>/gs) || []) {
    const role = p.match(/ROLE:([a-z_]+)/)?.[1];
    if (role) kit.set(role, { ppr: p.match(/<w:pPr>.*?<\/w:pPr>/s)?.[0] || '', rpr: p.match(/<w:r>(<w:rPr>.*?<\/w:rPr>)/s)?.[1] || '' });
  }
  const sect = body.match(/<w:sectPr.*?<\/w:sectPr>/s)?.[0] || '';
  const out = blocs
    .map((bl) => {
      const k = kit.get(bl.role) || kit.get('para') || { ppr: '', rpr: '' };
      return bl.text ? `<w:p>${k.ppr}<w:r>${k.rpr}<w:t xml:space="preserve">${xmlEscape(bl.text)}</w:t></w:r></w:p>` : `<w:p>${k.ppr}</w:p>`;
    })
    .join('');
  zip.file('word/document.xml', xml.slice(0, start) + out + sect + xml.slice(end), { createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
