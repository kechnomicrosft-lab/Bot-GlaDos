const DAY = 86_400_000

export function createMemoryStore(db, now = Date.now, botId = 'main') {
  return {
    consent: (guildId, userId) => db.get('SELECT * FROM memory_consent WHERE bot_id = ? AND guild_id = ? AND user_id = ?', botId, guildId, userId) ?? null,

    setConsent(guildId, userId, userName, status) {
      db.run(
        `INSERT INTO memory_consent (bot_id, guild_id, user_id, user_name, status, notified, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT (bot_id, guild_id, user_id) DO UPDATE SET status = excluded.status, user_name = COALESCE(excluded.user_name, user_name), updated_at = excluded.updated_at`,
        botId, guildId, userId, userName ?? null, status, now(),
      )
    },

    touch(guildId, userId, userName) {
      db.run(
        `INSERT INTO memory_consent (bot_id, guild_id, user_id, user_name, status, notified, updated_at) VALUES (?, ?, ?, ?, 'default', 0, ?)
         ON CONFLICT (bot_id, guild_id, user_id) DO UPDATE SET user_name = COALESCE(excluded.user_name, user_name)`,
        botId, guildId, userId, userName ?? null, now(),
      )
    },

    markNotified: (guildId, userId) => db.run('UPDATE memory_consent SET notified = 1 WHERE bot_id = ? AND guild_id = ? AND user_id = ?', botId, guildId, userId),

    facts: (guildId, userId) => db.all('SELECT id, fact, updated_at FROM member_memories WHERE bot_id = ? AND guild_id = ? AND user_id = ? ORDER BY id', botId, guildId, userId),

    replaceFacts(guildId, userId, list) {
      db.transaction(() => {
        const existing = db.all('SELECT id, fact FROM member_memories WHERE bot_id = ? AND guild_id = ? AND user_id = ?', botId, guildId, userId)
        const keep = new Set(list.map((fact) => fact.toLowerCase()))
        for (const row of existing) if (!keep.has(row.fact.toLowerCase())) db.run('DELETE FROM member_memories WHERE id = ?', row.id)
        const known = new Map(existing.map((row) => [row.fact.toLowerCase(), row.id]))
        for (const fact of list) {
          const id = known.get(fact.toLowerCase())
          if (id) db.run('UPDATE member_memories SET updated_at = ? WHERE id = ?', now(), id)
          else db.run('INSERT INTO member_memories (guild_id, user_id, fact, created_at, updated_at, bot_id) VALUES (?, ?, ?, ?, ?, ?)', guildId, userId, fact, now(), now(), botId)
        }
      })
    },

    removeFact: (guildId, userId, id) => db.run('DELETE FROM member_memories WHERE id = ? AND bot_id = ? AND guild_id = ? AND user_id = ?', id, botId, guildId, userId).changes > 0,

    clear: (guildId, userId) => db.run('DELETE FROM member_memories WHERE bot_id = ? AND guild_id = ? AND user_id = ?', botId, guildId, userId).changes,

    members: () => db.all(
      `SELECT m.guild_id, m.user_id, COALESCE(c.user_name, m.user_id) AS user_name, COUNT(*) AS count, MAX(m.updated_at) AS updated_at
       FROM member_memories m LEFT JOIN memory_consent c ON c.bot_id = m.bot_id AND c.guild_id = m.guild_id AND c.user_id = m.user_id
       WHERE m.bot_id = ? GROUP BY m.guild_id, m.user_id ORDER BY updated_at DESC`, botId,
    ),

    totals: () => db.get(`SELECT COUNT(DISTINCT guild_id || ':' || user_id) AS members, COUNT(*) AS facts FROM member_memories WHERE bot_id = ?`, botId),

    consents: () => db.get(`SELECT SUM(status = 'on') AS on_count, SUM(status = 'off') AS off_count FROM memory_consent WHERE bot_id = ?`, botId),

    purgeOlderThan: (days) => db.run('DELETE FROM member_memories WHERE bot_id = ? AND updated_at < ?', botId, now() - days * DAY).changes,
  }
}
