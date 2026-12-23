/**
 * Gestion des comptes collaborateurs (en ligne de commande, sur le serveur).
 *
 *   npm run users -- list
 *   npm run users -- add <email> <profilId> [admin|user]
 *   npm run users -- reset <email>
 *   npm run users -- disable <email>
 *   npm run users -- enable <email>
 *   npm run users -- 2fa-reset <email>   (téléphone perdu)
 *   npm run users -- delete <email>
 *
 * <profilId> = identifiant du collaborateur dans l'application
 * (sbouzyarsit, rdhainaut, fmorouche, sbelkacem, khadid…).
 * Le mot de passe est demandé de façon masquée ; s'il est laissé vide, un mot de passe fort est généré.
 */
import crypto from 'crypto';
import { hashPassword, loadUsers, Role, saveUsers, validatePasswordStrength } from './users';

const [cmd, emailArg, profileArg, roleArg] = process.argv.slice(2);
const email = (emailArg || '').trim().toLowerCase();

function fail(msg: string): never {
  console.error(`Erreur : ${msg}`);
  process.exit(1);
}

let pipedLines: string[] | null = null;

async function readPipedLine(): Promise<string> {
  if (!pipedLines) {
    let data = '';
    for await (const chunk of process.stdin) data += chunk;
    pipedLines = data.split(/\r?\n/);
  }
  return pipedLines.shift() || '';
}

/** Saisie masquée : chaque caractère tapé s'affiche sous forme d'étoile. */
function askHidden(question: string): Promise<string> {
  // Mot de passe fourni par un pipe (ex : echo "..." | npm run users -- add …)
  if (!process.stdin.isTTY) return readPipedLine();

  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          process.stdout.write('\n');
          process.exit(1);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (ch >= ' ') {
          value += ch;
          process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

function generatePassword() {
  // 18 caractères, garantit minuscule + majuscule + chiffre
  return crypto.randomBytes(12).toString('base64url') + 'aA1';
}

async function choosePassword(): Promise<string> {
  const entered = await askHidden('Mot de passe (vide = génération automatique) : ');
  if (!entered) {
    const pwd = generatePassword();
    console.log(`Mot de passe généré (à transmettre de façon sécurisée) : ${pwd}`);
    return pwd;
  }
  const weak = validatePasswordStrength(entered);
  if (weak) fail(weak);
  if (!process.stdin.isTTY) return entered;
  const confirm = await askHidden('Confirmez le mot de passe : ');
  if (confirm !== entered) fail('les deux saisies ne correspondent pas, rien n\'a été modifié.');
  return entered;
}

async function main() {
  const users = loadUsers();
  const user = users.find((u) => u.login === email);

  switch (cmd) {
    case 'list':
      if (!users.length) console.log('Aucun compte.');
      users.forEach((u) =>
        console.log(`${u.login.padEnd(36)} profil=${u.profileId.padEnd(14)} rôle=${u.role.padEnd(6)} 2FA=${u.totpSecret ? 'oui' : 'non'} ${u.disabled ? 'DÉSACTIVÉ' : 'actif'}`),
      );
      return;

    case 'add': {
      if (!email.includes('@')) fail('adresse e-mail invalide');
      if (!profileArg) fail('profilId manquant (ex : rdhainaut)');
      if (user) fail('ce compte existe déjà (utilisez "reset" pour changer le mot de passe)');
      const role: Role = roleArg === 'admin' ? 'admin' : 'user';
      const password = await choosePassword();
      users.push({
        login: email,
        profileId: profileArg,
        role,
        passwordHash: hashPassword(password),
        sessionVersion: 1,
        createdAt: new Date().toISOString(),
      });
      saveUsers(users);
      console.log(`Compte créé : ${email} (${role})`);
      return;
    }

    case 'reset': {
      if (!user) fail('compte introuvable');
      user.passwordHash = hashPassword(await choosePassword());
      user.sessionVersion += 1; // déconnecte toutes les sessions ouvertes
      saveUsers(users);
      console.log(`Mot de passe réinitialisé pour ${email}. Ses sessions ouvertes sont fermées.`);
      return;
    }

    case 'disable':
    case 'enable': {
      if (!user) fail('compte introuvable');
      user.disabled = cmd === 'disable';
      user.sessionVersion += 1;
      saveUsers(users);
      console.log(`Compte ${email} ${user.disabled ? 'désactivé' : 'réactivé'}.`);
      return;
    }

    case '2fa-reset': {
      if (!user) fail('compte introuvable');
      delete user.totpSecret;
      delete user.pendingTotpSecret;
      user.sessionVersion += 1;
      saveUsers(users);
      console.log(`Double authentification réinitialisée pour ${email} : il devra la réactiver à sa prochaine connexion.`);
      return;
    }

    case 'delete': {
      if (!user) fail('compte introuvable');
      saveUsers(users.filter((u) => u.login !== email));
      console.log(`Compte ${email} supprimé.`);
      return;
    }

    default:
      console.log('Commandes : list | add <email> <profilId> [admin|user] | reset <email> | 2fa-reset <email> | disable <email> | enable <email> | delete <email>');
  }
}

main();
