'use strict';
// Accounts, sessions and clear records in SQLite (node:sqlite, built into Node 22.5+/24).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SESSION_DAYS = 180;
const KEY_RE = /^[a-z0-9_]{1,64}$/;
const MAX_KEYS = 2000;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sso_sub TEXT UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      last_login INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS records (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      count INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, key)
    );
  `);
  const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  const q = {
    userBySub: db.prepare('SELECT * FROM users WHERE sso_sub = ?'),
    insertUser: db.prepare('INSERT INTO users (sso_sub, name, username, email, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)'),
    updateUser: db.prepare('UPDATE users SET name = ?, username = ?, email = ?, last_login = ? WHERE id = ?'),
    updateProfile: db.prepare('UPDATE users SET name = ?, username = ?, email = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'),
    session: db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    purge: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    records: db.prepare('SELECT key, count FROM records WHERE user_id = ?'),
    countKeys: db.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ?'),
    addRecord: db.prepare(`INSERT INTO records (user_id, key, count, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, key) DO UPDATE SET count = count + excluded.count, updated_at = excluded.updated_at`),
  };

  const profile = (c) => [String(c.name || c.preferred_username || '').slice(0, 80), String(c.preferred_username || '').slice(0, 40), String(c.email || '').slice(0, 200)];

  return {
    db,
    /** Finds or creates the local user for verified SSO claims (no local accounts exist to link). */
    upsertSsoUser(claims) {
      const now = Date.now();
      const u = q.userBySub.get(claims.sub);
      if (u) {
        q.updateUser.run(...profile(claims), now, u.id);
        return q.userBySub.get(claims.sub);
      }
      q.insertUser.run(claims.sub, ...profile(claims), now, now);
      return q.userBySub.get(claims.sub);
    },
    userBySub: (sub) => q.userBySub.get(sub) || null,
    updateProfile(sub, data) {
      const u = q.userBySub.get(sub);
      if (u) q.updateProfile.run(...profile({ ...u, preferred_username: u.username, ...data }), u.id);
    },
    deleteUserBySub(sub) {
      const u = q.userBySub.get(sub);
      if (u) q.deleteUser.run(u.id); // sessions and records go with it (ON DELETE CASCADE)
    },
    createSession(userId, kind) {
      const token = 'mp_' + crypto.randomBytes(32).toString('base64url');
      const now = Date.now();
      q.insertSession.run(hash(token), userId, kind, now, now + SESSION_DAYS * 86400_000);
      return token;
    },
    userByToken(token) {
      if (!token) return null;
      return q.session.get(hash(token), Date.now()) || null;
    },
    deleteSession(token) { if (token) q.deleteSession.run(hash(token)); },
    deleteUserSessions(userId) { q.deleteUserSessions.run(userId); },
    purgeSessions() { q.purge.run(Date.now()); },
    records(userId) {
      const out = {};
      for (const r of q.records.all(userId)) out[r.key] = r.count;
      return out;
    },
    /** Adds per-key deltas (validated) to the user's totals; returns all totals. */
    addRecords(userId, add) {
      if (add == null || typeof add !== 'object' || Array.isArray(add)) throw new Error('add 는 객체여야 합니다');
      const entries = Object.entries(add);
      if (entries.length > 500) throw new Error('한 번에 너무 많은 기록');
      for (const [k, n] of entries) {
        if (!KEY_RE.test(k)) throw new Error(`잘못된 기록 이름: ${k}`);
        if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Error(`잘못된 기록 값: ${k}`);
      }
      const now = Date.now();
      db.exec('BEGIN');
      try {
        for (const [k, n] of entries) if (n > 0) q.addRecord.run(userId, k, n, now);
        if (q.countKeys.get(userId).n > MAX_KEYS) throw new Error('기록 종류가 너무 많습니다');
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return this.records(userId);
    },
  };
}

module.exports = { open, KEY_RE };
