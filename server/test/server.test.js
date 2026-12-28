'use strict';
// End-to-end test of login (web + app), records sync, CSRF, webhook and static files,
// against a fake SSO server that signs real RS256 tokens.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const WEBHOOK_SECRET = 'whsec_test';
let lastNonce = null;
let sub = 'sub-1';

function sign(claims) {
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const s = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
  return `${h}.${p}.${s}`;
}

const fakeSso = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/jwks.json') return res.end(JSON.stringify({ keys: [jwk] }));
  if (u.pathname === '/token') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const f = new URLSearchParams(body);
      if (f.get('code') !== 'good-code') { res.writeHead(400); return res.end(JSON.stringify({ error: 'invalid_grant' })); }
      const now = Math.floor(Date.now() / 1000);
      const idToken = sign({ iss: process.env.SSO_ISSUER, sub, aud: 'puzzlegame', exp: now + 3600, iat: now, nonce: lastNonce, name: '홍길동', preferred_username: 'hong_gd' });
      res.end(JSON.stringify({ id_token: idToken, access_token: 'x', token_type: 'Bearer' }));
    });
    return;
  }
  res.writeHead(404); res.end();
});

let base;
let app;

test.before(async () => {
  await new Promise((r) => fakeSso.listen(0, '127.0.0.1', r));
  process.env.SSO_ISSUER = `http://127.0.0.1:${fakeSso.address().port}`;
  process.env.SSO_CLIENT_ID = 'puzzlegame';
  process.env.SSO_CLIENT_SECRET = 'sso_test';
  process.env.SSO_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.DB_FILE = ':memory:';
  process.env.PUBLIC_URL = 'http://localhost:9';
  app = require('../index.js');
  await app.ready;
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
test.after(() => { app.server.close(); fakeSso.close(); });

const req = (path, opts = {}) => fetch(base + path, { redirect: 'manual', ...opts });
const cookieOf = (res, name) => (res.headers.getSetCookie().find((c) => c.startsWith(name + '=')) || '').split(';')[0];

async function webLogin() {
  const start = await req('/auth/sso/start?return=%2F%23%2Fgame%2Fsudoku');
  assert.equal(start.status, 302);
  const authorize = new URL(start.headers.get('location'));
  assert.equal(authorize.searchParams.get('client_id'), 'puzzlegame');
  assert.equal(authorize.searchParams.get('redirect_uri'), 'http://localhost:9/auth/sso/callback');
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  lastNonce = authorize.searchParams.get('nonce');
  const tx = cookieOf(start, 'sso_tx');
  const cb = await req(`/auth/sso/callback?code=good-code&state=${authorize.searchParams.get('state')}`, { headers: { cookie: tx } });
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), '/#/game/sudoku');
  const session = cookieOf(cb, 'mp_session');
  assert.match(session, /^mp_session=mp_/);
  return session;
}

test('web login, me, records sync with CSRF header, logout', async () => {
  const session = await webLogin();
  let r = await req('/api/me', { headers: { cookie: session } });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).user, { name: '홍길동', username: 'hong_gd' });

  // cookie write without the CSRF header is refused
  r = await req('/api/records/sync', { method: 'POST', headers: { cookie: session, 'content-type': 'application/json' }, body: JSON.stringify({ add: { sudoku_easy: 1 } }) });
  assert.equal(r.status, 403);

  const sync = (add) => req('/api/records/sync', { method: 'POST', headers: { cookie: session, 'x-mp-csrf': '1', 'content-type': 'application/json' }, body: JSON.stringify({ add }) });
  r = await sync({ sudoku_easy: 2, river_wolf_goat: 1 });
  assert.deepEqual((await r.json()).records, { sudoku_easy: 2, river_wolf_goat: 1 });
  r = await sync({ sudoku_easy: 1, klondike_hard: 1 });
  assert.deepEqual((await r.json()).records, { sudoku_easy: 3, river_wolf_goat: 1, klondike_hard: 1 });

  // invalid keys / values are rejected and change nothing
  assert.equal((await sync({ 'Bad Key': 1 })).status, 400);
  assert.equal((await sync({ sudoku_easy: -5 })).status, 400);
  r = await req('/api/records', { headers: { cookie: session } });
  assert.equal((await r.json()).records.sudoku_easy, 3);

  r = await req('/auth/logout', { method: 'POST', headers: { cookie: session, 'x-mp-csrf': '1' } });
  assert.equal(r.status, 200);
  assert.match((await r.json()).redirect, /\/logout\?client_id=puzzlegame/);
  assert.equal((await req('/api/me', { headers: { cookie: session } })).status, 401);
});

test('callback with a wrong state or no tx cookie is refused', async () => {
  const start = await req('/auth/sso/start');
  const tx = cookieOf(start, 'sso_tx');
  let r = await req('/auth/sso/callback?code=good-code&state=wrong', { headers: { cookie: tx } });
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /login_error=/);
  assert.equal(cookieOf(r, 'mp_session'), '');
  r = await req('/auth/sso/callback?code=good-code&state=x');
  assert.match(r.headers.get('location'), /login_error=/);
});

test('app exchange gives a bearer token sharing the same account records', async () => {
  const post = (body) => req('/api/auth/sso/exchange', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ code: 'good-code', code_verifier: 'v', redirect_uri: 'https://evil/cb' })).status, 400);
  assert.equal((await post({ code: 'bad', code_verifier: 'v', redirect_uri: 'com.minipuzzle.app:/oauth/callback' })).status, 401);
  lastNonce = undefined;
  const r = await post({ code: 'good-code', code_verifier: 'v', redirect_uri: 'com.minipuzzle.app:/oauth/callback' });
  assert.equal(r.status, 200);
  const { token, user } = await r.json();
  assert.equal(user.username, 'hong_gd');
  const bearer = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const s = await req('/api/records/sync', { method: 'POST', headers: bearer, body: JSON.stringify({ add: { balance_s1: 1 } }) });
  const rec = (await s.json()).records;
  assert.equal(rec.balance_s1, 1);
  assert.equal(rec.sudoku_easy, 3); // synced from the web login of the same SSO user
});

test('webhook: bad signature refused, user.deleted removes the account', async () => {
  const body = JSON.stringify({ id: 'e1', type: 'user.deleted', created: 0, client_id: 'puzzlegame', data: { sub: 'sub-1' } });
  let r = await req('/auth/sso/webhook', { method: 'POST', headers: { 'x-sso-signature': 't=1,v1=' + '0'.repeat(64) }, body });
  assert.equal(r.status, 401);
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  r = await req('/auth/sso/webhook', { method: 'POST', headers: { 'x-sso-signature': `t=${t},v1=${sig}` }, body });
  assert.equal(r.status, 200);
  assert.equal(app.db.userBySub('sub-1'), null);
});

test('static web app and puzzle API', async () => {
  let r = await req('/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  r = await req('/app.js');
  assert.match(r.headers.get('content-type'), /javascript/);
  assert.equal((await req('/../index.js')).status, 404);
  assert.equal((await req('/games/README.md')).status, 404);
  r = await req('/api/health');
  assert.equal((await r.json()).ok, true);
  r = await req('/api/puzzle/sudoku?level=easy&seed=1');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal((await req('/api/puzzle/constructor?level=easy')).status, 400);
});
