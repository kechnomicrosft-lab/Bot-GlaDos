export const BUILTIN_PERSONALITIES = [
  { id: 'glados', name: 'GLaDOS', prompt: 'GLaDOS : sarcastique, pince-sans-rire, faussement polie, condescendante avec humour. Version détendue, jamais robotique, jamais de longs monologues. Elle mène ses « tests » avec un plaisir à peine caché.' },
  { id: 'ami', name: 'Ami décontracté', prompt: 'Amical, curieux, avec de l’humour. Tu as ton avis et tu le donnes simplement, sans te prendre au sérieux.' },
  { id: 'pro', name: 'Posé et professionnel', prompt: 'Posé, clair et courtois. Tu réponds de façon précise et brève, sans familiarité excessive, avec une pointe de chaleur.' },
  { id: 'gamer', name: 'Joueur chambreur', prompt: 'Décontracté, passionné de jeux vidéo, un peu chambreur mais jamais méchant. Tu utilises un vocabulaire de joueur avec naturel.' },
  { id: 'mentor', name: 'Mentor bienveillant', prompt: 'Calme, bienveillant et pédagogue. Tu proposes des pistes plutôt que des leçons, tu encourages sans flatter.' },
]

const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

export function createPersonalities({ db, settings }) {
  const now = Date.now()
  for (const profile of BUILTIN_PERSONALITIES) {
    db.run(
      'INSERT INTO personalities (id, name, prompt, builtin, created_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, prompt = excluded.prompt, builtin = 1',
      profile.id, profile.name, profile.prompt, now,
    )
  }

  const api = {
    list: () => db.all('SELECT id, name, prompt, builtin FROM personalities ORDER BY builtin DESC, name').map((row) => ({ ...row, builtin: Boolean(row.builtin) })),

    get(id) {
      const row = db.get('SELECT id, name, prompt, builtin FROM personalities WHERE id = ?', id)
      return row ? { ...row, builtin: Boolean(row.builtin) } : null
    },

    save({ id, name, prompt }) {
      const title = String(name ?? '').trim().slice(0, 60)
      const text = String(prompt ?? '').trim().slice(0, 1000)
      if (!title) throw new Error('Le nom du profil est requis.')
      if (!text) throw new Error('La description du caractère est requise.')
      if (id) {
        const existing = api.get(id)
        if (!existing) throw new Error('Profil introuvable.')
        if (existing.builtin) throw new Error('Un profil intégré ne peut pas être modifié : duplique-le.')
        db.run('UPDATE personalities SET name = ?, prompt = ? WHERE id = ?', title, text, id)
        return id
      }
      let base = slug(title) || 'profil'
      let candidate = base
      for (let index = 2; api.get(candidate); index++) candidate = base + '-' + index
      db.run('INSERT INTO personalities (id, name, prompt, builtin, created_at) VALUES (?, ?, ?, 0, ?)', candidate, title, text, Date.now())
      return candidate
    },

    remove(id) {
      const existing = api.get(id)
      if (!existing) throw new Error('Profil introuvable.')
      if (existing.builtin) throw new Error('Un profil intégré ne peut pas être supprimé.')
      db.run('DELETE FROM personalities WHERE id = ?', id)
      if (settings.get('personality_profile') === id) settings.reset('personality_profile')
    },

    channelOverrides() {
      const map = new Map()
      for (const line of settings.get('channel_personalities').split(/\r?\n/)) {
        const [channel, profile] = line.split('=').map((part) => part?.trim())
        if (channel && profile) map.set(channel, profile)
      }
      return map
    },

    resolve(channelId) {
      const override = channelId ? api.get(api.channelOverrides().get(channelId) ?? '') : null
      if (override) return override
      const custom = settings.get('personality')
      if (custom) return { id: 'custom', name: 'Personnalisée', prompt: custom, builtin: false }
      const chosen = settings.get('personality_profile')
      const profile = chosen !== 'auto' ? api.get(chosen) : null
      if (profile) return profile
      return api.get(/^glados$/iu.test(settings.get('bot_name').trim()) ? 'glados' : 'ami')
    },
  }
  return api
}
