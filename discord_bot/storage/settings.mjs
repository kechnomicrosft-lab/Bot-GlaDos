import { SCHEMA, SCHEMA_BY_KEY, coerce } from './settings-schema.mjs'

export const SECRET_MASK = '••••••••'
export const SHARED_SCOPE = '*'
export const MAIN_BOT = 'main'

const envName = (key) => (key === 'discord_token' ? 'DISCORD_TOKEN' : 'BOT_' + key.toUpperCase())

export function createSettingsCore({ db, options = {}, env = {} } = {}) {
  const overrides = new Map()
  const listeners = new Set()
  const scopes = new Map()

  const bucket = (scope) => {
    if (!overrides.has(scope)) overrides.set(scope, new Map())
    return overrides.get(scope)
  }

  if (db) {
    for (const row of db.all('SELECT bot_id, key, value FROM settings')) {
      const definition = SCHEMA_BY_KEY.get(row.key)
      if (!definition) continue
      try { bucket(row.bot_id).set(row.key, coerce(definition, JSON.parse(row.value))) } catch { /* valeur invalide ignorée */ }
    }
  }

  const ownerOf = (definition, botId) => (definition.shared ? SHARED_SCOPE : botId)

  function notify(owner, key, definition, value) {
    for (const listener of listeners) {
      if (owner === SHARED_SCOPE || listener.botId === owner) listener.fn(key, definition.type === 'secret' ? undefined : value)
    }
  }

  function createScope(botId) {
    function lookup(definition) {
      const { key } = definition
      const owner = ownerOf(definition, botId)
      const own = overrides.get(owner)
      if (own?.has(key)) return { value: own.get(key), source: 'ui' }
      if (definition.shared || botId === MAIN_BOT) {
        for (const [source, raw] of [['env', env[envName(key)]], ['options', options[key]]]) {
          if (raw === undefined || raw === null) continue
          try { return { value: coerce(definition, raw), source } } catch { /* valeur invalide ignorée */ }
        }
      }
      return { value: definition.default ?? '', source: 'default' }
    }

    const settings = {
      botId,

      get(key) {
        const definition = SCHEMA_BY_KEY.get(key)
        if (!definition) throw new Error('Réglage inconnu : ' + key)
        return lookup(definition).value
      },

      set(key, raw) {
        const definition = SCHEMA_BY_KEY.get(key)
        if (!definition) throw new Error('Réglage inconnu : ' + key)
        const value = coerce(definition, raw)
        const owner = ownerOf(definition, botId)
        bucket(owner).set(key, value)
        db?.run(
          'INSERT INTO settings (bot_id, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (bot_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          owner, key, JSON.stringify(value), Date.now(),
        )
        notify(owner, key, definition, value)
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
        const owner = ownerOf(definition, botId)
        overrides.get(owner)?.delete(key)
        db?.run('DELETE FROM settings WHERE bot_id = ? AND key = ?', owner, key)
        notify(owner, key, definition, lookup(definition).value)
      },

      onChange(fn) {
        const listener = { botId, fn }
        listeners.add(listener)
        return () => listeners.delete(listener)
      },

      describe() {
        return SCHEMA.map((definition) => {
          const { value, source } = lookup(definition)
          const { default: fallback, ...rest } = definition
          const secret = definition.type === 'secret'
          return {
            ...rest, shared: Boolean(definition.shared), default: secret ? undefined : fallback,
            value: secret ? (value ? SECRET_MASK : '') : value, hasValue: secret ? Boolean(value) : undefined, source,
          }
        })
      },
    }

    settings.view = new Proxy({}, {
      get: (_, property) => (typeof property === 'string' && SCHEMA_BY_KEY.has(property) ? settings.get(property) : undefined),
      has: (_, property) => typeof property === 'string' && SCHEMA_BY_KEY.has(property),
    })
    return settings
  }

  const core = {
    scope(botId = MAIN_BOT) {
      if (!scopes.has(botId)) scopes.set(botId, createScope(botId))
      return scopes.get(botId)
    },

    forget(botId) {
      overrides.delete(botId)
      scopes.delete(botId)
      for (const listener of [...listeners]) if (listener.botId === botId) listeners.delete(listener)
    },

    copy(fromBotId, toBotId) {
      const source = core.scope(fromBotId)
      const target = core.scope(toBotId)
      for (const definition of SCHEMA) {
        if (definition.shared || definition.type === 'secret' || definition.key === 'bot_name') continue
        if (overrides.get(fromBotId)?.has(definition.key)) target.set(definition.key, source.get(definition.key))
      }
    },
  }
  return core
}

export function createSettings({ botId = MAIN_BOT, ...options } = {}) {
  const core = createSettingsCore(options)
  const settings = core.scope(botId)
  settings.core = core
  return settings
}
