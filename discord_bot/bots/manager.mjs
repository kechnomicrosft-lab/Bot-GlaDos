import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { createAssist } from '../assist.mjs'
import { commandNameFor, createDiscordBot } from '../discord-bot.mjs'
import { createMemory } from '../memory/engine.mjs'
import { createModeration } from '../moderation/engine.mjs'
import { createPersonalities } from '../personality.mjs'
import { createProviders } from '../providers/index.mjs'
import { createScriptHost } from '../sandbox/host.mjs'
import { deleteBotData, forBot } from '../storage/db.mjs'
import { MAIN_BOT } from '../storage/settings.mjs'
import { createTribunal } from '../tribunal/engine.mjs'

const RESERVED_IDS = new Set([MAIN_BOT, 'new', 'bots', 'shared'])
const MAX_BOTS = 10
const SIBLING_WINDOW_MS = 20_000

export class BotError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)

export function createBotManager({
  db, core, supervisorToken, dataDir, appDir, clientFactory, fetchImpl, now = Date.now,
  log = (kind, level, message) => console.log('[' + kind + '] ' + message),
}) {
  const instances = new Map()
  const activity = new Map()
  const starting = new Map()

  const coordinationFor = (id) => ({
    siblingRecent(channelId) {
      const last = activity.get(channelId)
      return Boolean(last && last.botId !== id && now() - last.at < SIBLING_WINDOW_MS)
    },
    spoke(channelId) {
      activity.set(channelId, { botId: id, at: now() })
      if (activity.size > 500) activity.delete(activity.keys().next().value)
    },
  })

  function build(id) {
    const settings = core.scope(id)
    const botDb = forBot(db, id)
    const botLog = (kind, level, message) => { log(kind, level, message); botDb.log(kind, level, message) }
    const personalities = createPersonalities({ db, settings })
    const providers = createProviders({ settings, supervisorToken, fetchImpl })
    const assist = createAssist({ settings, personalities, providers, fetchImpl })
    const memory = createMemory({ settings, assist, db: botDb, log: botLog })
    const bot = createDiscordBot({ settings, assist, db: botDb, memory, coordination: coordinationFor(id), botId: id, clientFactory })
    const moderation = createModeration({ settings, assist, personalities, db: botDb, log: botLog })
    const tribunal = createTribunal({ settings, assist, personalities, db: botDb, moderation, log: botLog })
    const scripts = createScriptHost({
      settings, db: botDb, assist,
      scriptsDir: id === MAIN_BOT ? join(dataDir, 'scripts') : join(dataDir, 'bots', id, 'scripts'),
      appDir, runnerPath: join(appDir, 'sandbox', 'runner.mjs'),
      reserved: () => ['ping', 'voc', 'appel', 'deban', 'memoire', commandNameFor(settings.get('bot_name'))],
      onCommandsChanged: () => void bot.registerCommands(),
    })
    bot.use(moderation.hook)
    bot.use(tribunal.hook)
    bot.use(memory.hook)
    bot.use(scripts.hook)

    let instance = null
    settings.onChange((key) => {
      if (key !== 'discord_token' || !settings.get('discord_token')) return
      setTimeout(() => {
        if (instances.get(id) === instance && settings.get('discord_token') && ['needs-token', 'error', 'idle'].includes(bot.state.state)) void manager.start(id).catch(() => {})
      }, 300).unref?.()
    })
    instance = { id, settings, db: botDb, personalities, providers, assist, memory, bot, moderation, tribunal, scripts }
    return instance
  }

  function summary(instance) {
    const { bot, settings } = instance
    return {
      id: instance.id,
      name: settings.get('bot_name'),
      state: bot.state.state,
      tag: bot.state.tag,
      hasToken: Boolean(settings.get('discord_token')),
      restartRequired: bot.state.restartRequired,
      guilds: bot.describeGuilds().length,
      moderation: settings.get('moderation_mode') !== 'off',
      humanMode: settings.get('human_mode'),
    }
  }

  const manager = {
    load() {
      for (const row of db.all('SELECT id FROM bots ORDER BY created_at, id')) {
        if (!instances.has(row.id)) instances.set(row.id, build(row.id))
      }
      if (!instances.has(MAIN_BOT)) {
        db.run('INSERT OR IGNORE INTO bots (id, name, created_at) VALUES (?, ?, ?)', MAIN_BOT, 'Bot', now())
        instances.set(MAIN_BOT, build(MAIN_BOT))
      }
      return manager
    },

    list: () => [...instances.values()].map(summary),
    get: (id) => instances.get(id ?? MAIN_BOT) ?? null,
    require(id) {
      const instance = instances.get(id ?? MAIN_BOT)
      if (!instance) throw new BotError(404, 'Bot introuvable.')
      return instance
    },
    all: () => [...instances.values()],

    tokenInUse(botId, token) {
      return Boolean(token) && [...instances.values()].some((other) => other.id !== botId && other.settings.get('discord_token') === token)
    },

    create({ name, copyFrom } = {}) {
      const title = String(name ?? '').trim().slice(0, 32)
      if (!title) throw new BotError(400, 'Le nom du bot est requis.')
      if (instances.size >= MAX_BOTS) throw new BotError(400, 'Nombre maximal de bots atteint (' + MAX_BOTS + ').')
      if (copyFrom && !instances.has(copyFrom)) throw new BotError(400, 'Bot à copier introuvable.')
      const base = slug(title) || 'bot'
      let id = base
      for (let index = 2; instances.has(id) || RESERVED_IDS.has(id); index++) id = base + '-' + index
      db.run('INSERT INTO bots (id, name, created_at) VALUES (?, ?, ?)', id, title, now())
      if (copyFrom) core.copy(copyFrom, id)
      core.scope(id).set('bot_name', title)
      instances.set(id, build(id))
      db.log('bots', 'info', 'Bot « ' + title + ' » créé.', undefined, MAIN_BOT)
      return id
    },

    async remove(id) {
      if (id === MAIN_BOT) throw new BotError(400, 'Le bot principal ne peut pas être supprimé.')
      const instance = manager.require(id)
      await manager.stop(id)
      instance.moderation.stop()
      instance.tribunal.stop()
      instance.memory.stop()
      instance.scripts.stopAll()
      instances.delete(id)
      core.forget(id)
      deleteBotData(db, id)
      rmSync(join(dataDir, 'bots', id), { recursive: true, force: true })
      db.log('bots', 'info', 'Bot « ' + id + ' » supprimé.', undefined, MAIN_BOT)
    },

    async start(id) {
      const instance = manager.require(id)
      if (starting.has(id)) return starting.get(id)
      if (['online', 'connecting'].includes(instance.bot.state.state)) return true
      const task = Promise.resolve(instance.bot.start()).finally(() => starting.delete(id))
      starting.set(id, task)
      return task
    },

    async stop(id) {
      const instance = manager.require(id)
      instance.scripts.stopAll()
      instance.bot.stop()
    },

    async restart(id) {
      await manager.stop(id)
      return manager.start(id)
    },

    async startAll() {
      for (const instance of instances.values()) await manager.start(instance.id).catch(() => log('bots', 'error', 'Démarrage du bot « ' + instance.id + ' » impossible.'))
    },

    stopAll() {
      for (const instance of instances.values()) {
        instance.moderation.stop()
        instance.tribunal.stop()
        instance.memory.stop()
        instance.scripts.stopAll()
        instance.bot.stop()
      }
    },
  }
  return manager
}
