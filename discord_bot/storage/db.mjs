import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA } from './settings-schema.mjs'

export const migrations = [
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE personalities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    builtin INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE kv (
    scope TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (scope, key)
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    kind TEXT NOT NULL,
    level TEXT NOT NULL,
    message TEXT NOT NULL,
    data TEXT
  );
  CREATE INDEX events_at ON events (at);
  `,
  `
  CREATE TABLE mod_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    guild_id TEXT NOT NULL,
    channel_id TEXT,
    message_id TEXT,
    user_id TEXT NOT NULL,
    user_name TEXT,
    action TEXT NOT NULL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    severity TEXT,
    rule TEXT,
    reason TEXT,
    verdict TEXT,
    excerpt TEXT,
    flags TEXT,
    duration_minutes INTEGER,
    related_id INTEGER,
    resolved_by TEXT,
    resolved_at INTEGER,
    reviewed_at INTEGER,
    error TEXT
  );
  CREATE INDEX mod_user ON mod_actions (guild_id, user_id, at);
  CREATE INDEX mod_status ON mod_actions (status, at);
  `,
  `
  CREATE TABLE trials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    origin_channel_id TEXT,
    origin_message_id TEXT,
    channel_id TEXT,
    accuser_id TEXT NOT NULL,
    accuser_name TEXT,
    accused_id TEXT NOT NULL,
    accused_name TEXT,
    reason TEXT,
    status TEXT NOT NULL,
    opened_at INTEGER NOT NULL,
    closes_at INTEGER,
    closed_at INTEGER,
    delete_at INTEGER,
    outcome TEXT,
    action_id INTEGER
  );
  CREATE INDEX trials_status ON trials (status);
  CREATE TABLE member_memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    fact TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX memories_user ON member_memories (guild_id, user_id);
  CREATE TABLE memory_consent (
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT,
    status TEXT NOT NULL,
    notified INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );
  `,
  (db) => {
    db.exec(`
    CREATE TABLE bots (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE settings_v2 (
      bot_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (bot_id, key)
    );
    INSERT INTO settings_v2 (bot_id, key, value, updated_at) SELECT 'main', key, value, updated_at FROM settings;
    DROP TABLE settings;
    ALTER TABLE settings_v2 RENAME TO settings;
    ALTER TABLE events ADD COLUMN bot_id TEXT NOT NULL DEFAULT 'main';
    ALTER TABLE mod_actions ADD COLUMN bot_id TEXT NOT NULL DEFAULT 'main';
    ALTER TABLE trials ADD COLUMN bot_id TEXT NOT NULL DEFAULT 'main';
    ALTER TABLE member_memories ADD COLUMN bot_id TEXT NOT NULL DEFAULT 'main';
    CREATE TABLE memory_consent_v2 (
      bot_id TEXT NOT NULL, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, user_name TEXT, status TEXT NOT NULL,
      notified INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (bot_id, guild_id, user_id)
    );
    INSERT INTO memory_consent_v2 (bot_id, guild_id, user_id, user_name, status, notified, updated_at)
      SELECT 'main', guild_id, user_id, user_name, status, notified, updated_at FROM memory_consent;
    DROP TABLE memory_consent;
    ALTER TABLE memory_consent_v2 RENAME TO memory_consent;
    CREATE INDEX events_bot ON events (bot_id, id);
    CREATE INDEX mod_bot ON mod_actions (bot_id, status);
    `)
    db.prepare('INSERT INTO bots (id, name, created_at) VALUES (?, ?, ?)').run('main', 'Bot', Date.now())
    const shared = SCHEMA.filter((entry) => entry.shared).map((entry) => entry.key)
    db.prepare("UPDATE settings SET bot_id = '*' WHERE bot_id = 'main' AND key IN (" + shared.map(() => '?').join(',') + ')').run(...shared)
  },
]

const EVENT_LIMIT = 2000

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)')
  let version = db.prepare('SELECT MAX(version) AS version FROM schema_version').get().version ?? 0
  for (; version < migrations.length; version++) {
    db.exec('BEGIN')
    try {
      if (typeof migrations[version] === 'function') migrations[version](db)
      else db.exec(migrations[version])
      db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(version + 1)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return wrap(db)
}

function wrap(db) {
  const insertEvent = db.prepare('INSERT INTO events (at, kind, level, message, data, bot_id) VALUES (?, ?, ?, ?, ?, ?)')
  let sinceTrim = 0
  return {
    raw: db,
    exec: (sql) => db.exec(sql),
    run: (sql, ...params) => db.prepare(sql).run(...params),
    get: (sql, ...params) => db.prepare(sql).get(...params),
    all: (sql, ...params) => db.prepare(sql).all(...params),
    transaction(callback) {
      db.exec('BEGIN')
      try {
        const result = callback()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    kv: {
      get(scope, key, fallback = null) {
        const row = db.prepare('SELECT value FROM kv WHERE scope = ? AND key = ?').get(scope, key)
        if (!row) return fallback
        try { return JSON.parse(row.value) } catch { return fallback }
      },
      set(scope, key, value) {
        db.prepare('INSERT INTO kv (scope, key, value) VALUES (?, ?, ?) ON CONFLICT (scope, key) DO UPDATE SET value = excluded.value')
          .run(scope, key, JSON.stringify(value))
      },
      delete(scope, key) {
        db.prepare('DELETE FROM kv WHERE scope = ? AND key = ?').run(scope, key)
      },
      list(scope) {
        return db.prepare('SELECT key, value FROM kv WHERE scope = ? ORDER BY key').all(scope)
          .map((row) => ({ key: row.key, value: JSON.parse(row.value) }))
      },
    },
    log(kind, level, message, data, botId = 'main') {
      insertEvent.run(Date.now(), kind, level, String(message).slice(0, 500), data === undefined ? null : JSON.stringify(data), botId)
      if (++sinceTrim >= 200) {
        sinceTrim = 0
        db.prepare('DELETE FROM events WHERE id <= (SELECT MAX(id) FROM events) - ?').run(EVENT_LIMIT)
      }
    },
    events(limit = 100, { kind, level, botId } = {}) {
      const where = []
      const params = []
      if (botId) { where.push('bot_id = ?'); params.push(botId) }
      if (kind) { where.push('kind = ?'); params.push(kind) }
      if (level) { where.push('level = ?'); params.push(level) }
      const sql = 'SELECT id, at, kind, level, message, data FROM events' +
        (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ?'
      return db.prepare(sql).all(...params, limit).map((row) => ({ ...row, data: row.data ? JSON.parse(row.data) : null }))
    },
    close: () => db.close(),
  }
}

export function forBot(db, botId) {
  const prefix = (scope) => (botId === 'main' ? scope : botId + '/' + scope)
  return {
    ...db,
    botId,
    log: (kind, level, message, data) => db.log(kind, level, message, data, botId),
    events: (limit, filters = {}) => db.events(limit, { ...filters, botId }),
    kv: {
      get: (scope, key, fallback) => db.kv.get(prefix(scope), key, fallback),
      set: (scope, key, value) => db.kv.set(prefix(scope), key, value),
      delete: (scope, key) => db.kv.delete(prefix(scope), key),
      list: (scope) => db.kv.list(prefix(scope)),
    },
  }
}

export function deleteBotData(db, botId) {
  db.transaction(() => {
    for (const table of ['settings', 'events', 'mod_actions', 'trials', 'member_memories', 'memory_consent']) {
      db.run('DELETE FROM ' + table + ' WHERE bot_id = ?', botId)
    }
    db.run("DELETE FROM kv WHERE scope LIKE ? ESCAPE '\\'", botId.replace(/[%_\\]/g, '\\$&') + '/%')
    db.run('DELETE FROM bots WHERE id = ?', botId)
  })
}
