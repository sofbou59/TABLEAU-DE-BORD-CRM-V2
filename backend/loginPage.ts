/** Pages d'accès autonomes (aucun script externe, compatibles avec la CSP stricte). */

const HEAD = (title: string) => `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>${title} — Q3 Expertise</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
    background:linear-gradient(135deg,#091527 0%,#132a4a 50%,#1f4270 100%);color:#0f172a}
  .card{width:100%;max-width:400px;background:#fff;border-radius:16px;padding:32px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
  .brand{text-align:center;margin-bottom:20px}
  .brand img{max-height:70px;max-width:220px}
  .brand p{margin:12px 0 0;font-size:13px;color:#64748b}
  h2{font-size:16px;margin:0 0 4px;text-align:center}
  label{display:block;font-size:12px;font-weight:600;color:#334155;margin:14px 0 6px}
  input{width:100%;padding:11px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px}
  input:focus{outline:2px solid #0284c7;outline-offset:0;border-color:#0284c7}
  button{width:100%;margin-top:22px;padding:12px;border:0;border-radius:10px;background:#0d1e38;color:#fff;
    font-size:14px;font-weight:600;cursor:pointer}
  button:hover{background:#1d3a63}
  button:disabled{opacity:.6;cursor:wait}
  .msg{margin-top:14px;padding:10px 12px;border-radius:8px;font-size:13px;display:none}
  .err{background:#fef2f2;color:#b91c1c}
  .ok{background:#ecfdf5;color:#047857}
  .link{display:block;margin-top:14px;text-align:center;font-size:12px;color:#0284c7;cursor:pointer;background:none;border:0;padding:0;width:auto;margin-left:auto;margin-right:auto}
  .link:hover{background:none;text-decoration:underline}
  .hint{font-size:11px;color:#64748b;margin-top:6px}
  .foot{margin-top:20px;text-align:center;font-size:11px;color:#94a3b8}
  .hidden{display:none}
</style>
</head>
<body>`;

const BRAND = `<div class="brand">
    <img src="/logo-q3.png" alt="Q3 Expertise" />
    <p>Espace interne — accès réservé aux collaborateurs</p>
  </div>`;

/** Fonction commune d'appel à l'API (en-tête anti-CSRF obligatoire). */
const SCRIPT_HELPERS = `
  function $(id) { return document.getElementById(id); }
  async function post(url, body) {
    var r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Q3-Request': '1' }, body: JSON.stringify(body) });
    var d = await r.json().catch(function () { return {}; });
    return { ok: r.ok, data: d };
  }
  function show(el, text, ok) { el.textContent = text; el.className = 'msg ' + (ok ? 'ok' : 'err'); el.style.display = 'block'; }
`;

export const LOGIN_PAGE = `${HEAD('Connexion')}
<div class="card">
  ${BRAND}

  <!-- Connexion -->
  <form id="loginForm" autocomplete="on">
    <label for="login">Adresse e-mail</label>
    <input id="login" name="username" type="email" autocomplete="username" required autofocus />
    <label for="password">Mot de passe</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required />
    <div id="codeBox" class="hidden">
      <label for="code">Code de vérification (application Authenticator)</label>
      <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" />
    </div>
    <button type="submit" id="loginBtn">Se connecter</button>
    <div class="msg" id="loginMsg" role="alert"></div>
    <button type="button" class="link" id="toForgot">Mot de passe oublié ?</button>
  </form>

  <!-- Mot de passe oublié -->
  <form id="forgotForm" class="hidden">
    <h2>Mot de passe oublié</h2>
    <p class="hint">Indiquez votre adresse e-mail : l’administrateur du cabinet recevra votre demande et vous enverra un lien pour choisir un nouveau mot de passe.</p>
    <label for="forgotLogin">Adresse e-mail</label>
    <input id="forgotLogin" type="email" autocomplete="username" required />
    <button type="submit" id="forgotBtn">Envoyer la demande</button>
    <div class="msg" id="forgotMsg" role="alert"></div>
    <button type="button" class="link" id="backToLogin">← Retour à la connexion</button>
  </form>

  <!-- Premier lancement : création du compte administrateur -->
  <form id="setupForm" class="hidden">
    <h2>Bienvenue — premier démarrage</h2>
    <p class="hint">Aucun compte n’existe encore. Créez le compte administrateur du cabinet : il pourra ensuite inviter les collaborateurs depuis les Paramètres.</p>
    <label for="setupCode">Code de démarrage</label>
    <input id="setupCode" autocomplete="off" required />
    <p class="hint">Dans le terminal Codespaces, tapez npm run codes puis utilisez le code du bon espace.</p>
    <label for="setupLogin">Votre adresse e-mail</label>
    <input id="setupLogin" type="email" autocomplete="username" required />
    <label for="setupPassword">Mot de passe</label>
    <input id="setupPassword" type="password" autocomplete="new-password" required minlength="12" />
    <p class="hint">12 caractères minimum, avec une majuscule, une minuscule et un chiffre.</p>
    <label for="setupPassword2">Confirmez le mot de passe</label>
    <input id="setupPassword2" type="password" autocomplete="new-password" required />
    <button type="submit" id="setupBtn">Créer le compte administrateur</button>
    <div class="msg" id="setupMsg" role="alert"></div>
  </form>

  <div class="foot">Connexion chiffrée · Déconnexion automatique en cas d’inactivité</div>
</div>
<script>
  ${SCRIPT_HELPERS}
  function mode(m) {
    ['loginForm', 'forgotForm', 'setupForm'].forEach(function (id) { $(id).classList.toggle('hidden', id !== m); });
  }
  fetch('/api/setup-status').then(function (r) { return r.json(); }).then(function (d) { if (d.needsSetup) mode('setupForm'); }).catch(function () {});

  if (/[?&]raison=inactivite/.test(location.search)) show($('loginMsg'), 'Vous avez été déconnecté après une période d’inactivité. Reconnectez-vous.', true);
  $('toForgot').addEventListener('click', function () { $('forgotLogin').value = $('login').value; mode('forgotForm'); });
  $('backToLogin').addEventListener('click', function () { mode('loginForm'); });

  $('loginForm').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var b = $('loginBtn'), m = $('loginMsg');
    b.disabled = true; m.style.display = 'none';
    try {
      var res = await post('/api/login', { login: $('login').value, password: $('password').value, code: $('code').value });
      if (res.ok) { window.location.replace('/'); return; }
      if (res.data.need2fa) { $('codeBox').classList.remove('hidden'); $('code').required = true; $('code').focus(); }
      show(m, res.data.error || 'Connexion impossible.');
    } catch (_) { show(m, 'Serveur injoignable. Vérifiez votre connexion.'); }
    b.disabled = false;
  });

  $('forgotForm').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var b = $('forgotBtn'), m = $('forgotMsg');
    b.disabled = true;
    try {
      var res = await post('/api/password-forgot', { login: $('forgotLogin').value });
      show(m, res.data.message || res.data.error || 'Demande envoyée.', res.ok);
    } catch (_) { show(m, 'Serveur injoignable.'); }
    b.disabled = false;
  });

  $('setupForm').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var b = $('setupBtn'), m = $('setupMsg');
    if ($('setupPassword').value !== $('setupPassword2').value) { show(m, 'Les deux mots de passe ne correspondent pas.'); return; }
    b.disabled = true;
    try {
      var res = await post('/api/setup', { code: $('setupCode').value, login: $('setupLogin').value, password: $('setupPassword').value });
      if (res.ok) { window.location.replace('/'); return; }
      show(m, res.data.error || 'Création impossible.');
    } catch (_) { show(m, 'Serveur injoignable.'); }
    b.disabled = false;
  });
</script>
</body>
</html>`;

/** Page ouverte depuis un lien d'activation ou de réinitialisation : choix du mot de passe. */
export const RESET_PAGE = `${HEAD('Choisir un mot de passe')}
<div class="card">
  ${BRAND}
  <form id="resetForm">
    <h2>Choisissez votre mot de passe</h2>
    <p class="hint" id="who">Vérification du lien…</p>
    <label for="p1">Nouveau mot de passe</label>
    <input id="p1" type="password" autocomplete="new-password" required minlength="12" />
    <p class="hint">12 caractères minimum, avec une majuscule, une minuscule et un chiffre.</p>
    <label for="p2">Confirmez le mot de passe</label>
    <input id="p2" type="password" autocomplete="new-password" required />
    <button type="submit" id="resetBtn">Enregistrer et me connecter</button>
    <div class="msg" id="resetMsg" role="alert"></div>
  </form>
  <div class="foot">Lien personnel à usage unique</div>
</div>
<script>
  ${SCRIPT_HELPERS}
  var token = new URLSearchParams(window.location.search).get('token') || '';
  // Le jeton est retiré de la barre d'adresse (historique, partage d'écran)
  history.replaceState(null, '', '/reset');
  post('/api/password-reset/check', { token: token }).then(function (res) {
    if (res.ok) { $('who').textContent = 'Compte : ' + res.data.login; }
    else { $('who').textContent = ''; show($('resetMsg'), res.data.error || 'Lien invalide.'); $('resetBtn').disabled = true; }
  });
  $('resetForm').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var m = $('resetMsg');
    if ($('p1').value !== $('p2').value) { show(m, 'Les deux mots de passe ne correspondent pas.'); return; }
    $('resetBtn').disabled = true;
    var res = await post('/api/password-reset', { token: token, password: $('p1').value });
    if (res.ok) {
      show(m, 'Mot de passe enregistré. Redirection vers la connexion…', true);
      setTimeout(function () { window.location.replace('/login'); }, 1500);
    } else { show(m, res.data.error || 'Erreur.'); $('resetBtn').disabled = false; }
  });
</script>
</body>
</html>`;
