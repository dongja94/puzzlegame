'use strict';
// Begent SSO client helpers (OIDC Authorization Code + PKCE), ported from the SSO integration guide §3.1.
// No dependencies. Configuration comes from the environment (secrets live only in the server's .env, never in the repo).
const crypto = require('node:crypto');

const ISSUER = (process.env.SSO_ISSUER || 'https://sso.begentgroup.com').replace(/\/$/, '');
const CLIENT_ID = process.env.SSO_CLIENT_ID || 'puzzlegame';
const CLIENT_SECRET = process.env.SSO_CLIENT_SECRET || '';
const WEBHOOK_SECRET = process.env.SSO_WEBHOOK_SECRET || '';
const TX_KEY = crypto.createHash('sha256').update('sso-tx:' + (CLIENT_SECRET || CLIENT_ID)).digest();

const b64u = (b) => Buffer.from(b).toString('base64url');
const rand = (n = 32) => b64u(crypto.randomBytes(n));
const hmac = (s) => crypto.createHmac('sha256', TX_KEY).update(s).digest('base64url');

function safePath(p) {
  const s = String(p || '/');
  return s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') ? s : '/';
}

/** { url, txCookie }: set txCookie as sso_tx and redirect to url. */
function startLogin({ redirectUri, returnTo = '/', prompt } = {}) {
  const state = rand(16), nonce = rand(16), verifier = rand(32);
  const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
  const u = new URL(ISSUER + '/authorize');
  u.search = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: redirectUri, response_type: 'code',
    scope: 'openid profile email', state, nonce,
    code_challenge: challenge, code_challenge_method: 'S256',
    ...(prompt ? { prompt } : {}),
  });
  const payload = b64u(JSON.stringify({ state, nonce, verifier, returnTo: safePath(returnTo), exp: Date.now() + 10 * 60_000 }));
  return { url: u.toString(), txCookie: `${payload}.${hmac(payload)}` };
}

/** Callback: verified id_token claims and returnTo. Throws on any failure. */
async function finishLogin({ query, txCookie, redirectUri }) {
  if (query.error) throw new Error(`SSO 오류: ${query.error} ${query.error_description || ''}`.trim());
  const [payload, sig] = String(txCookie || '').split('.');
  if (!payload || !sig || hmac(payload) !== sig) throw new Error('로그인 요청 정보가 없습니다. 다시 시도하세요.');
  const tx = JSON.parse(Buffer.from(payload, 'base64url'));
  if (tx.exp < Date.now()) throw new Error('로그인 시간이 지났습니다. 다시 시도하세요.');
  if (query.state !== tx.state) throw new Error('state 불일치');
  const tokens = await exchangeCode({ code: query.code, redirectUri, codeVerifier: tx.verifier });
  const claims = await verifyIdToken(tokens.id_token, { nonce: tx.nonce });
  return { claims, tokens, returnTo: tx.returnTo };
}

async function exchangeCode({ code, redirectUri, codeVerifier }) {
  const r = await fetch(ISSUER + '/token', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(CLIENT_SECRET ? { authorization: 'Basic ' + Buffer.from(`${encodeURIComponent(CLIENT_ID)}:${encodeURIComponent(CLIENT_SECRET)}`).toString('base64') } : {}),
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: redirectUri, code_verifier: String(codeVerifier || ''), client_id: CLIENT_ID }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`토큰 교환 실패: ${j.error || r.status} ${j.error_description || ''}`.trim());
  return j;
}

let jwksCache = { at: 0, keys: [] };
async function getKey(kid) {
  const find = () => jwksCache.keys.find((k) => k.kid === kid);
  if (!find() || Date.now() - jwksCache.at > 3600_000) {
    const r = await fetch(ISSUER + '/jwks.json');
    jwksCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  const jwk = find();
  if (!jwk) throw new Error('알 수 없는 서명 키');
  return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}

async function verifyIdToken(token, { nonce } = {}) {
  const [h, p, s] = String(token).split('.');
  if (!h || !p || !s) throw new Error('id_token 형식 오류');
  const head = JSON.parse(Buffer.from(h, 'base64url'));
  if (head.alg !== 'RS256') throw new Error('지원하지 않는 alg');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), await getKey(head.kid), Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('id_token 서명 오류');
  const c = JSON.parse(Buffer.from(p, 'base64url'));
  const now = Date.now() / 1000;
  if (c.iss !== ISSUER) throw new Error('iss 불일치');
  if (c.aud !== CLIENT_ID) throw new Error('aud 불일치');
  if (c.exp < now - 60) throw new Error('토큰 만료');
  if (nonce !== undefined && c.nonce !== nonce) throw new Error('nonce 불일치');
  return c;
}

function logoutUrl(postLogoutRedirectUri) {
  const u = new URL(ISSUER + '/logout');
  u.searchParams.set('client_id', CLIENT_ID);
  if (postLogoutRedirectUri) u.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri);
  return u.toString();
}

function verifyWebhook(rawBody, signatureHeader) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(signatureHeader || ''));
  if (!m || !WEBHOOK_SECRET) throw new Error('서명 없음');
  if (Math.abs(Date.now() / 1000 - Number(m[1])) > 600) throw new Error('오래된 웹훅');
  const want = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${m[1]}.${rawBody}`).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[2]))) throw new Error('서명 불일치');
  return JSON.parse(rawBody);
}

module.exports = { ISSUER, CLIENT_ID, startLogin, finishLogin, exchangeCode, verifyIdToken, logoutUrl, verifyWebhook, safePath };
