// Tests de sécurité de bout en bout : un vrai serveur sur une base vide (lancer « npm test » après « npm run build »).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3591;
const B = `http://127.0.0.1:${PORT}`;
const H = { 'X-Q3-Request': '1', 'Content-Type': 'application/json' };
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'q3-test-'));
let srv;

const call = (m, p, cookie, body) => fetch(B + p, { method: m, headers: { ...H, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const login = async (l, p) => ((await call('POST', '/api/login', null, { login: l, password: p })).headers.get('set-cookie') || '').split(';')[0];
const dossiers = async (c) => JSON.parse((await (await call('GET', '/api/store?since=0', c)).json()).entries.q3_prospects_crm_v8?.value || '[]');
const ecrire = (c, list) => call('PUT', '/api/store/q3_prospects_crm_v8', c, { value: JSON.stringify(list) });
async function inviter(admin, l, profileId, poste) {
  const { token } = await (await call('POST', '/api/admin/users', admin, { login: l, profileId, poste })).json();
  assert.equal((await call('POST', '/api/password-reset', null, { token, password: 'Collab1234Secure' })).status, 200);
  return login(l, 'Collab1234Secure');
}

let admin, c1;
before(async () => {
  srv = spawn(process.execPath, ['dist-server/index.mjs'], { env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: DATA, COOKIE_SECURE: '0', SETUP_TOKEN: 'code-test' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    if (await fetch(B + '/healthz').then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
});
after(() => {
  srv?.kill();
  fs.rmSync(DATA, { recursive: true, force: true });
});

test('premier compte : code de démarrage obligatoire', async () => {
  const body = { login: 'admin@test.fr', password: 'Admin1234Secure' };
  assert.equal((await call('POST', '/api/setup', null, { ...body, code: 'faux' })).status, 403);
  assert.equal((await call('POST', '/api/setup', null, { ...body, code: 'code-test' })).status, 200);
  admin = await login('admin@test.fr', 'Admin1234Secure');
  assert.ok(admin);
});

test('requête sans en-tête anti-falsification refusée', async () => {
  const r = await fetch(B + '/api/tickets', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: admin }, body: '{}' });
  assert.equal(r.status, 403);
});

test('un collaborateur ne voit, ne modifie ni ne supprime que ses dossiers', async () => {
  c1 = await inviter(admin, 'c1@test.fr', 'c1', 'collaborateur');
  await inviter(admin, 'c2@test.fr', 'c2', 'collaborateur');
  const iban = 'FR7630006000011234567890189';
  assert.equal(
    (await ecrire(admin, [
      { id: 1, statut: 'ACTIF', numClient: 1001, raisonSociale: 'A', collabFixe: 'c1', iban },
      { id: 2, statut: 'ACTIF', numClient: 1002, raisonSociale: 'B', collabFixe: 'c2', iban },
    ])).status,
    200,
  );
  const vus = await dossiers(c1);
  assert.deepEqual(vus.map((d) => d.id), [1]);
  assert.notEqual(vus[0].iban, iban, 'RIB masqué');
  assert.equal((await call('POST', '/api/clients/2/rib/reveal', c1, {})).status, 403);
  assert.equal((await (await call('POST', '/api/clients/1/rib/reveal', c1, {})).json()).iban, iban);
  // Modification d'un dossier non attribué ignorée
  await ecrire(c1, [...vus, { id: 2, statut: 'ACTIF', raisonSociale: 'PIRATE', collabFixe: 'c1' }]);
  assert.equal((await dossiers(admin)).find((d) => d.id === 2).raisonSociale, 'B');
  // Client actif : pas de suppression, même en le marquant « brouillon »
  await ecrire(c1, vus.map((d) => ({ ...d, brouillon: true })));
  await ecrire(c1, []);
  assert.ok((await dossiers(admin)).some((d) => d.id === 1));
});

test('un collaborateur ne valide pas ses propres temps', async () => {
  const [t] = await (await call('POST', '/api/temps', c1, { dossierId: 1, date: '2026-10-01', lignes: [{ prestationId: 'pl_706201', quantite: 1 }] })).json();
  assert.ok(t?.id);
  assert.equal((await call('POST', '/api/temps/soumettre', c1, { ids: [t.id], validateur: 'c1' })).status, 400);
});

test('réglages et comptes réservés aux administrateurs', async () => {
  for (const p of ['/api/admin/users', '/api/admin/audit', '/api/pennylane/settings', '/api/silae/settings?entite=social', '/api/sites']) {
    assert.equal((await call('GET', p, c1)).status, 403, p);
  }
});

test('mon agenda : lien Outlook seulement, sans accès aux agendas des autres', async () => {
  assert.equal((await call('POST', '/api/agenda/mon-calendrier', c1, { url: 'https://169.254.169.254/latest/calendar.ics' })).status, 400);
  const ok = await call('POST', '/api/agenda/mon-calendrier', c1, { url: 'https://outlook.live.com/owa/calendar/abc/calendar.ics', email: 'c1@test.fr' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).profileId, 'c1');
  assert.equal((await call('GET', '/api/agenda/reglages', c1)).status, 403);
});

test('nouvelle adresse d’API : la clé enregistrée est effacée', async () => {
  await call('PUT', '/api/pennylane/settings', admin, { baseUrl: 'https://a.example.com', token: 'jeton-secret-123' });
  const v = await (await call('PUT', '/api/pennylane/settings', admin, { baseUrl: 'https://autre.example.com' })).json();
  assert.equal(v.tokenLast4, '');
});

test('suppressions : prospect oui, client non (collaborateur) ; ticket par son auteur ; remise à zéro réservée', async () => {
  const avant = await dossiers(admin);
  await ecrire(admin, [...avant, { id: 3, statut: 'PROSPECT', raisonSociale: 'P', collabFixe: 'c1' }]);
  const vus = await dossiers(c1);
  await ecrire(c1, vus.filter((d) => d.id !== 3 && d.id !== 1));
  const apres = (await dossiers(admin)).map((d) => d.id);
  assert.ok(!apres.includes(3), 'prospect supprimé');
  assert.ok(apres.includes(1), 'client conservé');
  const t = await (await call('POST', '/api/tickets', admin, { titre: 'à supprimer', assigneA: 'c1' })).json();
  assert.equal((await call('DELETE', `/api/tickets/${t.id}`, c1)).status, 403, 'seul l’auteur supprime');
  assert.equal((await call('DELETE', `/api/tickets/${t.id}`, admin)).status, 200);
  assert.equal((await call('POST', '/api/admin/remise-a-zero', c1, { confirmation: 'REMISE A ZERO' })).status, 403);
  assert.equal((await call('POST', '/api/admin/remise-a-zero', admin, { confirmation: 'non' })).status, 400);
  assert.equal((await call('POST', '/api/admin/remise-a-zero', admin, { confirmation: 'REMISE A ZERO' })).status, 200);
  assert.equal((await ecrire(c1, vus)).status, 409, 'un onglet resté ouvert ne ressuscite pas les dossiers');
  assert.deepEqual(await dossiers(admin), []);
});
