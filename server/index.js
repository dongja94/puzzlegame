'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { randomSeed } = require('./lib/rng');
const sudoku = require('./lib/sudoku');
const sokoban = require('./lib/sokoban');
const { GAMES } = require('./lib/cards');
const sso = require('./lib/sso');
const store = require('./lib/store');

const PORT = parseInt(process.env.PORT || '8080', 10);
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const WEB_DIR = path.join(__dirname, 'web');
const REDIRECT_URI = `${PUBLIC_URL}/auth/sso/callback`;
// redirect URIs of the native app (registered on the SSO client too); the app sends the code here for exchange
const APP_REDIRECTS = ['com.minipuzzle.app:/oauth/callback'];
const SECURE_COOKIE = PUBLIC_URL.startsWith('https://');
const SESSION_COOKIE = 'mp_session';
const LEVELS = ['easy', 'medium', 'hard'];
const POOL_SIZE = 3;

const db = store.open(process.env.DB_FILE || path.join(DATA_DIR, 'puzzle.db'));
setInterval(() => db.purgeSessions(), 6 * 3600_000).unref();

const generators = {
  sudoku: (level, seed) => sudoku.generate(level, seed),
  sokoban: (level, seed) => sokoban.generate(level, seed),
  ...GAMES,
};
// stage-list games (강 건너기, 천칭 저울): key -> stage list JSON
const stageLists = {};


// ---- small pre-generated pool so requests answer instantly ------------------
const pool = {};
const queue = [];
for (const g of Object.keys(generators)) for (const l of LEVELS) pool[`${g}:${l}`] = [];

/**
 * The web app's puzzle generators are ES modules in web/games: `<key>-gen.js` exports generate(level, seed)
 * (the same code the browser could run) and `<key>-stages.js` exports stageList(). Register them all so
 * the server hands out those puzzles too.
 */
const ready = (async () => {
  const dir = path.join(WEB_DIR, 'games');
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return; }
  for (const f of files.sort()) {
    const m = /^([a-z]+)-(gen|stages)\.js$/.exec(f);
    if (!m) continue;
    try {
      const mod = await import(require('url').pathToFileURL(path.join(dir, f)).href);
      if (m[2] === 'gen' && typeof mod.generate === 'function' && !generators[m[1]]) {
        generators[m[1]] = (level, seed) => mod.generate(level, seed);
        pool[`${m[1]}:easy`] = []; pool[`${m[1]}:medium`] = []; pool[`${m[1]}:hard`] = [];
      }
      if (m[2] === 'stages' && typeof mod.stageList === 'function') stageLists[m[1]] = mod.stageList();
    } catch (e) {
      console.error(`loading ${f} failed:`, e);
    }
  }
})();

function create(game, level, seed) {
  const t = Date.now();
  const puzzle = generators[game](level, seed);
  puzzle.id = `${game}-${level}-${seed}`;
  puzzle.generatedMs = Date.now() - t;
  return puzzle;
}

function scheduleRefill() {
  for (const k of Object.keys(pool)) {
    const queued = queue.filter((q) => q === k).length;
    for (let i = pool[k].length + queued; i < POOL_SIZE; i++) queue.push(k);
  }
}

function pump() {
  const k = queue.shift();
  if (k) {
    const [game, level] = k.split(':');
    try {
      pool[k].push(create(game, level, randomSeed()));
    } catch (e) {
      console.error('pool generation failed', k, e);
    }
  }
  setTimeout(pump, k ? 5 : 500);
}

// ---- HTTP helpers -----------------------------------------------------------
function send(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(json);
}
const sendPublic = (res, status, body) => send(res, status, body, { 'Access-Control-Allow-Origin': '*' });

function redirect(res, location, headers = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...headers });
  res.end();
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name, value, { maxAge, path: p = '/' } = {}) {
  return [`${name}=${encodeURIComponent(value)}`, `Path=${p}`, 'HttpOnly', 'SameSite=Lax',
    ...(SECURE_COOKIE ? ['Secure'] : []), `Max-Age=${maxAge}`].join('; ');
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('요청이 너무 큽니다'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('JSON 형식 오류'), { status: 400 }); }
}

/**
 * Who is calling: Bearer token (Android app) or the session cookie (web).
 * Cookie-authenticated writes must carry the x-mp-csrf header, which a cross-site page cannot add
 * without a CORS preflight that this server never approves.
 */
function auth(req, { write = false } = {}) {
  const h = String(req.headers.authorization || '');
  if (h.startsWith('Bearer ')) {
    const token = h.slice(7).trim();
    return { user: db.userByToken(token), token };
  }
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return { user: null };
  if (write && req.headers['x-mp-csrf'] !== '1') return { user: null, csrf: true };
  return { user: db.userByToken(token), token, cookie: true };
}

const publicUser = (u) => ({ name: u.name || u.username, username: u.username });

// ---- static web app ----------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
};

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  if (rel.endsWith('.md')) return false;
  const file = path.resolve(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR + path.sep)) return false;
  let stat;
  try { stat = fs.statSync(file); } catch { return false; }
  if (!stat.isFile()) return false;
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return false;
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    // revalidate every time so a deploy shows up at once (files are small)
    'Cache-Control': 'no-cache',
    'Last-Modified': stat.mtime.toUTCString(),
    ...SECURITY_HEADERS,
  });
  if (req.method === 'HEAD') return res.end(), true;
  fs.createReadStream(file).pipe(res);
  return true;
}

// ---- routes -------------------------------------------------------------------
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  if (p.startsWith('/api/stages/') && method === 'GET') {
    const key = p.slice('/api/stages/'.length);
    if (!Object.hasOwn(stageLists, key)) return sendPublic(res, 404, { error: `unknown stage game '${key}'`, games: Object.keys(stageLists) });
    return sendPublic(res, 200, stageLists[key]);
  }

  if (p === '/api/health') {
    return sendPublic(res, 200, { ok: true, games: Object.keys(generators), stages: Object.keys(stageLists), levels: LEVELS });
  }

  // puzzles (public, used by the app and the web)
  if (p.startsWith('/api/puzzle/')) {
    const parts = p.split('/').filter(Boolean);
    if (parts.length !== 3) return sendPublic(res, 404, { error: 'not found. use /api/puzzle/{game}?level=easy|medium|hard' });
    const game = parts[2];
    const level = url.searchParams.get('level') || 'easy';
    if (!Object.hasOwn(generators, game)) return sendPublic(res, 400, { error: `unknown game '${game}'`, games: Object.keys(generators) });
    if (!LEVELS.includes(level)) return sendPublic(res, 400, { error: `unknown level '${level}'`, levels: LEVELS });
    try {
      const seedParam = url.searchParams.get('seed');
      let puzzle;
      if (seedParam !== null) {
        puzzle = create(game, level, parseInt(seedParam, 10) >>> 0);
      } else {
        puzzle = pool[`${game}:${level}`].shift() || create(game, level, randomSeed());
        scheduleRefill();
      }
      console.log(`${new Date().toISOString()} ${game}/${level} -> ${puzzle.id} (${puzzle.generatedMs}ms)`);
      return sendPublic(res, 200, puzzle);
    } catch (e) {
      console.error(e);
      return sendPublic(res, 500, { error: 'generation failed' });
    }
  }

  // ---- Begent SSO: web flow
  if (p === '/auth/sso/start' && method === 'GET') {
    const { url: to, txCookie } = sso.startLogin({ redirectUri: REDIRECT_URI, returnTo: url.searchParams.get('return') || '/' });
    return redirect(res, to, { 'Set-Cookie': cookie('sso_tx', txCookie, { maxAge: 600, path: '/auth/sso' }) });
  }
  if (p === '/auth/sso/callback' && method === 'GET') {
    const clearTx = cookie('sso_tx', '', { maxAge: 0, path: '/auth/sso' });
    try {
      const { claims, returnTo } = await sso.finishLogin({
        query: Object.fromEntries(url.searchParams),
        txCookie: parseCookies(req).sso_tx,
        redirectUri: REDIRECT_URI,
      });
      const user = db.upsertSsoUser(claims);
      const token = db.createSession(user.id, 'web');
      return redirect(res, returnTo, { 'Set-Cookie': [clearTx, cookie(SESSION_COOKIE, token, { maxAge: 180 * 86400 })] });
    } catch (e) {
      console.warn('sso callback failed:', e.message);
      return redirect(res, `/?login_error=${encodeURIComponent(e.message)}#/`, { 'Set-Cookie': clearTx });
    }
  }

  // ---- Begent SSO: native app (Custom Tabs → app → here with code + PKCE verifier)
  if (p === '/api/auth/sso/exchange' && method === 'POST') {
    const { code, code_verifier: codeVerifier, redirect_uri: redirectUri } = await readJson(req);
    if (!APP_REDIRECTS.includes(redirectUri)) return send(res, 400, { error: 'bad redirect_uri' });
    if (!code || !codeVerifier) return send(res, 400, { error: 'code 와 code_verifier 가 필요합니다' });
    try {
      const tokens = await sso.exchangeCode({ code, redirectUri, codeVerifier });
      const claims = await sso.verifyIdToken(tokens.id_token);
      const user = db.upsertSsoUser(claims);
      return send(res, 200, { token: db.createSession(user.id, 'app'), user: publicUser(user) });
    } catch (e) {
      console.warn('sso exchange failed:', e.message);
      return send(res, 401, { error: e.message });
    }
  }

  if (p === '/auth/logout' && method === 'POST') {
    const a = auth(req, { write: true });
    if (a.token) db.deleteSession(a.token);
    return send(res, 200, { ok: true, redirect: sso.logoutUrl(`${PUBLIC_URL}/`) },
      a.cookie || parseCookies(req)[SESSION_COOKIE] ? { 'Set-Cookie': cookie(SESSION_COOKIE, '', { maxAge: 0 }) } : {});
  }

  if (p === '/auth/sso/webhook' && method === 'POST') {
    let ev;
    try {
      ev = sso.verifyWebhook(await readBody(req), req.headers['x-sso-signature']);
    } catch {
      return send(res, 401, { error: 'bad signature' });
    }
    const sub = ev && ev.data && ev.data.sub;
    const user = sub && db.userBySub(sub);
    if (user) {
      if (ev.type === 'user.deleted') db.deleteUserBySub(sub); // sessions and records are deleted with the user
      else if (ev.type === 'user.updated') db.updateProfile(sub, ev.data);
      else if (ev.type === 'user.logout') db.deleteUserSessions(user.id);
    }
    return send(res, 200, { ok: true });
  }

  // ---- account & records
  if (p === '/api/me' && method === 'GET') {
    const a = auth(req);
    if (a.user) return send(res, 200, { user: publicUser(a.user) });
    // no credentials at all is the normal logged-out state of the web app, not an error
    return a.token ? send(res, 401, { error: '로그인이 필요합니다' }) : send(res, 200, { user: null });
  }
  if (p === '/api/records' && method === 'GET') {
    const { user } = auth(req);
    if (!user) return send(res, 401, { error: '로그인이 필요합니다' });
    return send(res, 200, { records: db.records(user.id) });
  }
  if (p === '/api/records/sync' && method === 'POST') {
    const a = auth(req, { write: true });
    if (!a.user) return send(res, a.csrf ? 403 : 401, { error: a.csrf ? 'CSRF 헤더가 없습니다' : '로그인이 필요합니다' });
    const body = await readJson(req);
    try {
      return send(res, 200, { records: db.addRecords(a.user.id, body.add || {}) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (p.startsWith('/api/') || p.startsWith('/auth/')) return send(res, 404, { error: 'not found' });

  if ((method === 'GET' || method === 'HEAD') && serveStatic(req, res, p)) return;
  return send(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'server error' });
    else res.end();
  });
});

if (require.main === module) {
  ready.then(() => server.listen(PORT, '0.0.0.0', () => {
    console.log(`Puzzle server listening on http://0.0.0.0:${PORT} (public ${PUBLIC_URL})`);
    console.log(`  GET /api/puzzle/{${Object.keys(generators).join('|')}}?level=easy|medium|hard[&seed=N]`);
    console.log(`  GET /api/stages/{${Object.keys(stageLists).join('|')}}`);
    scheduleRefill();
    pump();
  }));
}

module.exports = { server, db, ready };
