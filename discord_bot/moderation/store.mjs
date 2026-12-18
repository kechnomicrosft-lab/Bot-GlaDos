const DAY = 86_400_000
const SANCTIONS = "('warn','timeout','kick')"

export function createModerationStore(db, now = Date.now, botId = 'main') {
  const parse = (row) => (row ? { ...row, flags: row.flags ? JSON.parse(row.flags) : [] } : null)

  return {
    add(record) {
      const result = db.run(
        `INSERT INTO mod_actions (at, guild_id, channel_id, message_id, user_id, user_name, action, status, source, severity, rule, reason, verdict, excerpt, flags, duration_minutes, related_id, bot_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        record.at ?? now(), record.guildId, record.channelId ?? null, record.messageId ?? null, record.userId, record.userName ?? null,
        record.action, record.status, record.source, record.severity ?? null, record.rule ?? null, record.reason ?? null,
        record.verdict ?? null, record.excerpt ?? null, JSON.stringify(record.flags ?? []), record.durationMinutes ?? null, record.relatedId ?? null, botId,
      )
      return Number(result.lastInsertRowid)
    },

    get: (id) => parse(db.get('SELECT * FROM mod_actions WHERE id = ? AND bot_id = ?', id, botId)),

    list({ status, limit = 100, offset = 0 } = {}) {
      const rows = status
        ? db.all('SELECT * FROM mod_actions WHERE bot_id = ? AND status = ? ORDER BY id DESC LIMIT ? OFFSET ?', botId, status, limit, offset)
        : db.all('SELECT * FROM mod_actions WHERE bot_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', botId, limit, offset)
      return rows.map(parse)
    },

    setStatus(id, { status, resolvedBy, error }) {
      db.run('UPDATE mod_actions SET status = ?, resolved_by = ?, resolved_at = ?, error = ? WHERE id = ? AND bot_id = ?',
        status, resolvedBy ?? null, now(), error ?? null, id, botId)
    },

    // Les antécédents d'une personne valent pour tout le serveur, quel que soit le bot qui a sanctionné.
    strikes(guildId, userId, days = 30) {
      return db.get(`SELECT COUNT(*) AS n FROM mod_actions WHERE guild_id = ? AND user_id = ? AND status = 'applied' AND action IN ${SANCTIONS} AND at >= ?`,
        guildId, userId, now() - days * DAY).n
    },

    history(guildId, userId, limit = 5) {
      return db.all(`SELECT action, rule, status, at FROM mod_actions WHERE guild_id = ? AND user_id = ? AND status IN ('applied','reverted') ORDER BY id DESC LIMIT ?`,
        guildId, userId, limit).map((row) => ({ action: row.action, rule: row.rule, reverted: row.status === 'reverted', daysAgo: Math.floor((now() - row.at) / DAY) }))
    },

    lastSanction(guildId, userId, days = 14) {
      return parse(db.get(`SELECT * FROM mod_actions WHERE bot_id = ? AND guild_id = ? AND user_id = ? AND status = 'applied' AND action IN ('warn','timeout','kick','ban') AND at >= ? ORDER BY id DESC LIMIT 1`,
        botId, guildId, userId, now() - days * DAY))
    },

    hasAppeal: (relatedId) => Boolean(db.get(`SELECT 1 AS x FROM mod_actions WHERE related_id = ? AND source = 'appeal'`, relatedId)),

    bansToReview(olderThanDays) {
      return db.all(`SELECT * FROM mod_actions WHERE bot_id = ? AND action = 'ban' AND status = 'applied' AND reviewed_at IS NULL AND at <= ? ORDER BY id LIMIT 20`,
        botId, now() - olderThanDays * DAY).map(parse)
    },

    markReviewed: (id) => db.run('UPDATE mod_actions SET reviewed_at = ? WHERE id = ? AND bot_id = ?', now(), id, botId),

    purgeExcerpts: (days = 30) => db.run('UPDATE mod_actions SET excerpt = NULL WHERE bot_id = ? AND excerpt IS NOT NULL AND at < ?', botId, now() - days * DAY),

    counts() {
      const rows = db.all('SELECT status, COUNT(*) AS n FROM mod_actions WHERE bot_id = ? GROUP BY status', botId)
      return Object.fromEntries(rows.map((row) => [row.status, row.n]))
    },
  }
}
