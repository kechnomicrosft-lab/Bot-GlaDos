export function createTrialStore(db, now = Date.now) {
  return {
    add(trial) {
      const result = db.run(
        `INSERT INTO trials (guild_id, origin_channel_id, origin_message_id, channel_id, accuser_id, accuser_name, accused_id, accused_name, reason, status, opened_at, closes_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
        trial.guildId, trial.originChannelId, trial.originMessageId, trial.channelId, trial.accuserId, trial.accuserName,
        trial.accusedId, trial.accusedName, trial.reason ?? null, trial.openedAt ?? now(), trial.closesAt,
      )
      return Number(result.lastInsertRowid)
    },

    get: (id) => db.get('SELECT * FROM trials WHERE id = ?', id) ?? null,

    update(id, fields) {
      const keys = Object.keys(fields)
      if (!keys.length) return
      db.run('UPDATE trials SET ' + keys.map((key) => key + ' = ?').join(', ') + ' WHERE id = ?', ...keys.map((key) => fields[key]), id)
    },

    list: (limit = 50) => db.all('SELECT * FROM trials ORDER BY id DESC LIMIT ?', limit),
    open: () => db.all(`SELECT * FROM trials WHERE status = 'open'`),
    dueForDeletion: (t = now()) => db.all(`SELECT * FROM trials WHERE delete_at IS NOT NULL AND delete_at <= ? AND status != 'deleted'`, t),

    recentForAccused: (guildId, accusedId, sinceMs) => db.get(
      'SELECT COUNT(*) AS n FROM trials WHERE guild_id = ? AND accused_id = ? AND opened_at >= ?', guildId, accusedId, now() - sinceMs,
    ).n,
  }
}
