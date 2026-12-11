export const HARD_FLAGS = new Set(['flood', 'mass-mention', 'repeat'])

const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/iu
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function createFilters({ now = Date.now } = {}) {
  const users = new Map()

  function trim(entry, t) {
    entry.times = entry.times.filter((at) => t - at <= 8_000)
    entry.texts = entry.texts.filter((item) => t - item.at <= 30_000)
  }

  return {
    analyze({ guildId, authorId, content, mentionCount = 0, mentionsEveryone = false }, { keywords = [] } = {}) {
      const t = now()
      const key = guildId + ':' + authorId
      const entry = users.get(key) ?? { times: [], texts: [] }
      users.set(key, entry)
      if (users.size > 5000) users.delete(users.keys().next().value)
      trim(entry, t)
      entry.times.push(t)
      const normalized = content.trim().toLowerCase().replace(/\s+/g, ' ')
      if (normalized.length >= 4) entry.texts.push({ text: normalized, at: t })

      const flags = []
      if (INVITE.test(content)) flags.push('invite')
      if (mentionCount >= 5 || mentionsEveryone) flags.push('mass-mention')
      if (entry.times.length >= 6) flags.push('flood')
      if (normalized.length >= 4 && entry.texts.filter((item) => item.text === normalized).length >= 3) flags.push('repeat')
      const letters = content.replace(/[^\p{L}]/gu, '')
      if (letters.length >= 20 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length >= 0.7) flags.push('caps')
      for (const word of keywords) {
        if (new RegExp('(?<![\\p{L}\\p{N}_])' + escape(word) + '(?![\\p{L}\\p{N}_])', 'iu').test(content)) {
          flags.push('keyword')
          break
        }
      }
      return flags
    },

    parseKeywords: (text) => text.split(/[\r\n,]+/).map((word) => word.trim()).filter(Boolean).slice(0, 200),
  }
}

export const FLAG_LABELS = {
  invite: 'lien d’invitation', 'mass-mention': 'mentions de masse', flood: 'flood', repeat: 'message répété', caps: 'majuscules', keyword: 'mot surveillé',
}
