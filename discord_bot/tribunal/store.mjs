export function createTrialStore(db, now = Date.now, botId = 'main') {
  return {
    add(trial) {
      const result = db.run(
        `INSERT INTO trials (guild_id, origin_channel_id, origin_message_id, channel_id, accuser_id, accuser_name, accused_id, accused_name, reason, status, opened_at, closes_at, bot_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
        trial.guildId, trial.originChannelId ?? null, trial.originMessageId ?? null, trial.channelId ?? null, trial.accuserId, trial.accuserName ?? null,
        trial.accusedId, trial.accusedName ?? null, trial.reason ?? null, trial.openedAt ?? now(), trial.closesAt ?? null, botId,
      )
      return Number(result.lastInsertRowid)
    },

    get: (id) => db.get('SELECT * FROM trials WHERE id = ? AND bot_id = ?', id, botId) ?? null,

    update(id, fields) {
      const keys = Object.keys(fields)
      if (!keys.length) return
      db.run('UPDATE trials SET ' + keys.map((key) => key + ' = ?').join(', ') + ' WHERE id = ? AND bot_id = ?', ...keys.map((key) => fields[key]), id, botId)
    },

    list: (limit = 50) => db.all('SELECT * FROM trials WHERE bot_id = ? ORDER BY id DESC LIMIT ?', botId, limit),
    open: () => db.all(`SELECT * FROM trials WHERE bot_id = ? AND status = 'open'`, botId),
    dueForDeletion: (t = now()) => db.all(`SELECT * FROM trials WHERE bot_id = ? AND delete_at IS NOT NULL AND delete_at <= ? AND status != 'deleted'`, botId, t),

    recentForAccused: (guildId, accusedId, sinceMs) => db.get(
      'SELECT COUNT(*) AS n FROM trials WHERE bot_id = ? AND guild_id = ? AND accused_id = ? AND opened_at >= ?', botId, guildId, accusedId, now() - sinceMs,
    ).n,
  }
}
