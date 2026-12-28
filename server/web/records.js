// Clear records: counts per key ("sudoku_easy" → 3), kept in localStorage.
// Wins made while logged out (or before a sync succeeds) are kept as pending deltas; a sync adds
// them to the account on the server and takes the account's totals back, so the web, the Android app
// and other devices all end up with the same numbers.
import * as account from './account.js';

const REC = 'mp_records';
const PEND = 'mp_pending';
const STAT = 'mp_sync';
const listeners = new Set();

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export function wins(key) { return read(REC)[key] || 0; }
export function all() { return read(REC); }
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function syncStatus() { return read(STAT); }

export function addWin(key) {
  const rec = read(REC); rec[key] = (rec[key] || 0) + 1; write(REC, rec);
  const p = read(PEND); p[key] = (p[key] || 0) + 1; write(PEND, p);
  if (account.user()) sync();
}

/** Forget what is pending (after logout those wins already belong to the account). */
export function clearPending() { write(PEND, {}); }

let running = null;
export function sync() {
  if (!account.user()) return Promise.resolve(false);
  if (running) return running.then(() => sync());
  running = (async () => {
    const sent = read(PEND);
    try {
      const r = await account.api('/api/records/sync', { method: 'POST', body: { add: sent } });
      // subtract only what was sent: a win made during the request stays pending
      const p = read(PEND);
      for (const [k, n] of Object.entries(sent)) {
        const left = (p[k] || 0) - n;
        if (left > 0) p[k] = left; else delete p[k];
      }
      write(PEND, p);
      const rec = { ...r.records };
      for (const [k, n] of Object.entries(p)) rec[k] = (rec[k] || 0) + n;
      write(REC, rec);
      write(STAT, { at: Date.now() });
      listeners.forEach((f) => f());
      return true;
    } catch (e) {
      write(STAT, { ...read(STAT), error: e.message });
      return false;
    }
  })();
  const done = running;
  done.finally(() => { if (running === done) running = null; });
  return done;
}
