import { SCHEMA, SCHEMA_BY_KEY, coerce } from './settings-schema.mjs'

export const SECRET_MASK = '••••••••'

const envName = (key) => (key === 'discord_token' ? 'DISCORD_TOKEN' : 'BOT_' + key.toUpperCase())

export function createSettings({ db, options = {}, env = {} } = {}) {
  const overrides = new Map()
  const listeners = new Set()

  if (db) {
    for (const row of db.all('SELECT key, value FROM settings')) {
      const definition = SCHEMA_BY_KEY.get(row.key)
      if (!definition) continue
      try { overrides.set(row.key, coerce(definition, JSON.parse(row.value))) } catch { /* valeur invalide ignorée */ }
    }
  }

  function lookup(definition) {
    const { key } = definition
    if (overrides.has(key)) return { value: overrides.get(key), source: 'ui' }
    for (const [source, raw] of [['env', env[envName(key)]], ['options', options[key]]]) {
      if (raw === undefined || raw === null) continue
      try { return { value: coerce(definition, raw), source } } catch { /* valeur invalide ignorée */ }
    }
    return { value: definition.default ?? '', source: 'default' }
  }

  const settings = {
    get(key) {
      const definition = SCHEMA_BY_KEY.get(key)
      if (!definition) throw new Error('Réglage inconnu : ' + key)
      return lookup(definition).value
    },

    source(key) {
      const definition = SCHEMA_BY_KEY.get(key)
      if (!definition) throw new Error('Réglage inconnu : ' + key)
      return lookup(definition).source
    },

    set(key, raw) {
      const definition = SCHEMA_BY_KEY.get(key)
      if (!definition) throw new Error('Réglage inconnu : ' + key)
      const value = coerce(definition, raw)
      overrides.set(key, value)
      db?.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
        key, JSON.stringify(value), Date.now())
      for (const listener of listeners) listener(key, definition.type === 'secret' ? undefined : value)
      return value
    },

    update(values) {
      const errors = {}
      const parsed = {}
      for (const [key, raw] of Object.entries(values)) {
        const definition = SCHEMA_BY_KEY.get(key)
        if (!definition) { errors[key] = 'Réglage inconnu.'; continue }
        if (definition.type === 'secret' && raw === SECRET_MASK) continue
        try { parsed[key] = coerce(definition, raw) } catch (error) { errors[key] = error.message }
      }
      if (Object.keys(errors).length) return { ok: false, errors }
      for (const [key, value] of Object.entries(parsed)) settings.set(key, value)
      return { ok: true, changed: Object.keys(parsed) }
    },

    reset(key) {
      const definition = SCHEMA_BY_KEY.get(key)
      if (!definition) throw new Error('Réglage inconnu : ' + key)
      overrides.delete(key)
      db?.run('DELETE FROM settings WHERE key = ?', key)
      for (const listener of listeners) listener(key, definition.type === 'secret' ? undefined : lookup(definition).value)
    },

    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    describe() {
      return SCHEMA.map((definition) => {
        const { value, source } = lookup(definition)
        const { default: fallback, ...rest } = definition
        const secret = definition.type === 'secret'
        return { ...rest, default: secret ? undefined : fallback, value: secret ? (value ? SECRET_MASK : '') : value, hasValue: secret ? Boolean(value) : undefined, source }
      })
    },
  }

  settings.view = new Proxy({}, {
    get: (_, property) => (typeof property === 'string' && SCHEMA_BY_KEY.has(property) ? settings.get(property) : undefined),
    has: (_, property) => typeof property === 'string' && SCHEMA_BY_KEY.has(property),
  })

  return settings
}
