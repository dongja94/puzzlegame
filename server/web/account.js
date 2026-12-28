// Begent SSO login for the web: the server runs the OIDC flow (/auth/sso/start → SSO → /auth/sso/callback)
// and sets an HttpOnly session cookie; this module only asks who is logged in and calls the API.
export const ACCOUNT_URL = 'https://sso.begentgroup.com/account';
let me = null;

export function user() { return me; }

export async function init() {
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    me = r.ok ? (await r.json()).user || null : null;
  } catch { me = null; }
}

export function login(returnHash = '#/') {
  location.href = `/auth/sso/start?return=${encodeURIComponent('/' + returnHash)}`;
}

export async function logout() {
  let redirect = '/';
  try {
    const j = await api('/auth/logout', { method: 'POST' });
    redirect = j.redirect || '/';
  } catch { /* the session is gone either way */ }
  me = null;
  const { clearPending } = await import('./records.js');
  clearPending();
  location.href = redirect;
}

/** JSON API call with the session cookie; the custom header is what the server checks against CSRF. */
export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'x-mp-csrf': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) me = null;
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
