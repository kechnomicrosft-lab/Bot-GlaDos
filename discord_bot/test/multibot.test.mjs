import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { Events } from 'discord.js'
import { createBotManager } from '../bots/manager.mjs'
import { createHumanChat } from '../human-chat.mjs'
import { createMemoryStore } from '../memory/store.mjs'
import { createModerationStore } from '../moderation/store.mjs'
import { createPresence } from '../presence.mjs'
import { forBot, migrations, openDatabase } from '../storage/db.mjs'
import { createSettingsCore } from '../storage/settings.mjs'
import { createTrialStore } from '../tribunal/store.mjs'
import { createApiRoutes } from '../web/api.mjs'
import { createBotsRoutes } from '../web/bots-api.mjs'
import { createWebServer, HttpError } from '../web/server.mjs'

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..')

class FakeClient extends EventEmitter {
  constructor(intents, registry) {
    super()
    this.intents = intents
    this.user = { id: 'app' + registry.length, tag: 'Bot#000' + registry.length }
    this.rest = { put: async () => {} }
    this.guilds = { cache: new Map() }
    this.ready = false
    registry.push(this)
  }

  async login(token) {
    this.token = token
    this.ready = true
    queueMicrotask(() => this.emit(Events.ClientReady, this))
  }

  isReady() { return this.ready }
  destroy() { this.destroyed = true; this.ready = false }
}

function makeManager(t) {
  const dataDir = mkdtempSync(join(tmpdir(), 'multibot-'))
  const clients = []
  const db = openDatabase(':memory:')
  const core = createSettingsCore({ db })
  const manager = createBotManager({ db, core, dataDir, appDir, clientFactory: (intents) => new FakeClient(intents, clients), log: () => {} }).load()
  t.after(() => { manager.stopAll(); rmSync(dataDir, { recursive: true, force: true }) })
  return { manager, db, core, clients, dataDir }
}

const until = async (predicate) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('délai dépassé')
}

test('réglages : chaque bot a les siens, ceux de l’IA et de la voix (moteurs, clés) sont partagés', () => {
  const core = createSettingsCore({ db: openDatabase(':memory:') })
  const glados = core.scope('main')
  const wheatley = core.scope('wheatley')
  glados.set('bot_name', 'Premier')
  wheatley.set('bot_name', 'Second')
  wheatley.set('presence_level', 5)
  wheatley.set('tts_voice', 'voix-du-second')
  assert.equal(glados.get('bot_name'), 'Premier')
  assert.equal(wheatley.get('bot_name'), 'Second')
  assert.equal(glados.get('presence_level'), 3)
  assert.equal(glados.get('tts_voice'), '', 'la voix est propre à chaque bot')

  glados.set('openai_api_key', 'sk-partage')
  glados.set('ai_provider', 'openai')
  assert.equal(wheatley.get('openai_api_key'), 'sk-partage')
  assert.equal(wheatley.get('ai_provider'), 'openai')
  assert.equal(wheatley.describe().find((entry) => entry.key === 'ai_provider').shared, true)
  assert.equal(wheatley.describe().find((entry) => entry.key === 'presence_level').shared, false)
})

test('réglages : les écouteurs ne reçoivent que leurs changements et ceux des réglages partagés', () => {
  const core = createSettingsCore({ db: openDatabase(':memory:') })
  const a = core.scope('main')
  const b = core.scope('autre')
  const seenA = []
  const seenB = []
  a.onChange((key) => seenA.push(key))
  b.onChange((key) => seenB.push(key))
  b.set('presence_level', 4)
  a.set('human_mode', true)
  a.set('ai_provider', 'anthropic')
  assert.deepEqual(seenA, ['human_mode', 'ai_provider'])
  assert.deepEqual(seenB, ['presence_level', 'ai_provider'])
})

test('réglages : la configuration Home Assistant vaut pour le bot principal et pour les réglages partagés', () => {
  const core = createSettingsCore({ db: openDatabase(':memory:'), options: { bot_name: 'Historique', presence_level: 5, openai_api_key: 'sk-ha', discord_token: 'token-historique' } })
  const second = core.scope('second')
  assert.equal(core.scope('main').get('bot_name'), 'Historique')
  assert.equal(core.scope('main').get('discord_token'), 'token-historique')
  assert.equal(second.get('bot_name'), 'Bot')
  assert.equal(second.get('discord_token'), '', 'un autre bot n’hérite jamais du jeton')
  assert.equal(second.get('presence_level'), 3)
  assert.equal(second.get('openai_api_key'), 'sk-ha')
})

test('réglages : copier un bot reprend ses choix mais jamais le jeton, le nom ni les clés partagées', () => {
  const core = createSettingsCore({ db: openDatabase(':memory:') })
  const source = core.scope('main')
  source.set('discord_token', 'secret')
  source.set('bot_name', 'Source')
  source.set('human_mode', true)
  source.set('presence_level', 4)
  core.copy('main', 'copie')
  const copy = core.scope('copie')
  assert.equal(copy.get('human_mode'), true)
  assert.equal(copy.get('presence_level'), 4)
  assert.equal(copy.get('discord_token'), '')
  assert.equal(copy.get('bot_name'), 'Bot')
})

test('migration : les données existantes passent au bot principal et les réglages partagés deviennent communs', () => {
  const raw = new DatabaseSync(':memory:')
  for (const step of migrations.slice(0, 3)) raw.exec(step)
  raw.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 1)').run('bot_name', '"Historique"')
  raw.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 1)').run('openai_api_key', '"sk-ancien"')
  raw.prepare("INSERT INTO events (at, kind, level, message) VALUES (1, 'discord', 'info', 'avant')").run()
  raw.prepare("INSERT INTO member_memories (guild_id, user_id, fact, created_at, updated_at) VALUES ('g', 'u', 'aime le thé', 1, 1)").run()
  raw.prepare("INSERT INTO memory_consent (guild_id, user_id, user_name, status, notified, updated_at) VALUES ('g', 'u', 'Anna', 'on', 0, 1)").run()
  migrations[3](raw)
  const rows = raw.prepare('SELECT bot_id, key FROM settings ORDER BY key').all().map((row) => ({ ...row }))
  assert.deepEqual(rows, [{ bot_id: 'main', key: 'bot_name' }, { bot_id: '*', key: 'openai_api_key' }])
  assert.equal(raw.prepare('SELECT bot_id FROM events').get().bot_id, 'main')
  assert.equal(raw.prepare('SELECT bot_id FROM member_memories').get().bot_id, 'main')
  assert.equal(raw.prepare('SELECT bot_id, status FROM memory_consent').get().status, 'on')
  assert.equal(raw.prepare('SELECT id FROM bots').get().id, 'main')
})

test('les données d’un bot ne sont jamais visibles par un autre (modération, procès, mémoire, journal)', () => {
  const db = openDatabase(':memory:')
  const modA = createModerationStore(db, Date.now, 'a')
  const modB = createModerationStore(db, Date.now, 'b')
  const id = modA.add({ guildId: 'g', userId: 'u', action: 'warn', status: 'applied', source: 'ai' })
  assert.equal(modB.get(id), null, 'impossible d’appliquer ou d’annuler la décision d’un autre bot')
  assert.equal(modB.list().length, 0)
  assert.equal(modA.list().length, 1)
  assert.equal(modB.strikes('g', 'u'), 1, 'les antécédents d’une personne valent pour tout le serveur')

  const trialsA = createTrialStore(db, Date.now, 'a')
  const trialsB = createTrialStore(db, Date.now, 'b')
  const trial = trialsA.add({ guildId: 'g', originChannelId: 'c', originMessageId: 'm', channelId: 't', accuserId: '1', accusedId: '2', closesAt: Date.now() + 1000 })
  assert.equal(trialsB.get(trial), null)
  assert.equal(trialsB.open().length, 0)
  assert.equal(trialsA.open().length, 1)

  const memA = createMemoryStore(db, Date.now, 'a')
  const memB = createMemoryStore(db, Date.now, 'b')
  memA.setConsent('g', 'u', 'Anna', 'on')
  memA.replaceFacts('g', 'u', ['aime le thé'])
  assert.equal(memB.consent('g', 'u'), null)
  assert.deepEqual(memB.facts('g', 'u'), [])
  assert.equal(memB.members().length, 0)

  forBot(db, 'a').log('discord', 'info', 'message de a')
  forBot(db, 'b').log('discord', 'info', 'message de b')
  assert.deepEqual(forBot(db, 'a').events(10).map((event) => event.message), ['message de a'])
  assert.deepEqual(forBot(db, 'b').events(10).map((event) => event.message), ['message de b'])

  const kvA = forBot(db, 'a').kv
  const kvMain = forBot(db, 'main').kv
  kvA.set('scripts', 'x', 1)
  assert.equal(kvMain.get('scripts', 'x'), null)
  assert.equal(kvA.get('scripts', 'x'), 1)
})

test('gestionnaire : création, démarrage indépendant, copie et suppression d’un second bot', async (t) => {
  const { manager, db, core, clients, dataDir } = makeManager(t)
  assert.deepEqual(manager.list().map((bot) => bot.id), ['main'])
  core.scope('main').set('discord_token', 'token-1')
  core.scope('main').set('human_mode', true)

  const id = manager.create({ name: 'Second Bot', copyFrom: 'main' })
  assert.equal(id, 'second-bot')
  assert.equal(manager.create({ name: 'Second Bot' }), 'second-bot-2', 'identifiants uniques')
  assert.equal(manager.require(id).settings.get('bot_name'), 'Second Bot')
  assert.equal(manager.require(id).settings.get('human_mode'), true, 'réglages copiés')
  assert.equal(manager.require(id).settings.get('discord_token'), '', 'jamais le jeton')
  assert.throws(() => manager.require('inconnu'), /introuvable/)

  await manager.startAll()
  assert.equal(manager.require('main').bot.state.state, 'online')
  assert.equal(manager.require(id).bot.state.state, 'needs-token', 'sans jeton, ce bot attend sans gêner l’autre')
  assert.equal(clients.length, 1)

  assert.equal(manager.tokenInUse(id, 'token-1'), true)
  assert.equal(manager.tokenInUse('main', 'token-1'), false)

  core.scope(id).set('discord_token', 'token-2')
  await until(() => manager.require(id).bot.state.state === 'online')
  assert.equal(clients.length, 2, 'le bot démarre tout seul dès que son jeton est renseigné')
  assert.equal(clients.find((client) => client.token === 'token-2') !== undefined, true)

  await manager.restart(id)
  assert.equal(clients.length, 3)
  assert.equal(clients[1].destroyed, true)
  assert.equal(manager.require('main').bot.state.state, 'online', 'l’autre bot n’est pas touché')

  core.scope(id).set('discord_token', 'token-3')
  assert.equal(manager.require(id).bot.state.restartRequired, true, 'changer le jeton d’un bot en ligne demande un redémarrage')

  await assert.rejects(manager.remove('main'), /principal/)
  manager.require(id).db.log('discord', 'info', 'trace')
  await manager.remove(id)
  assert.equal(manager.get(id), null)
  assert.equal(db.get('SELECT COUNT(*) AS n FROM events WHERE bot_id = ?', id).n, 0)
  assert.equal(db.get('SELECT COUNT(*) AS n FROM settings WHERE bot_id = ?', id).n, 0)
  assert.equal(db.get('SELECT COUNT(*) AS n FROM bots WHERE id = ?', id).n, 0)
  assert.equal(existsSync(join(dataDir, 'bots', id)), false)
})

test('gestionnaire : le nombre de bots est limité et les noms sont validés', (t) => {
  const { manager } = makeManager(t)
  assert.throws(() => manager.create({ name: '   ' }), /requis/)
  for (let i = 0; i < 9; i++) manager.create({ name: 'Bot numéro ' + i })
  assert.throws(() => manager.create({ name: 'Un de trop' }), /maximal/)
})

function fakeChatMessage(content, { mention = false, channelId = 'c1' } = {}) {
  const sent = []
  const withFilter = (map) => Object.assign(map, { filter: (fn) => withFilter(new Map([...map].filter(([key, value]) => fn(value, key)))) })
  const users = withFilter(new Map(mention ? [['bot', { id: 'bot' }]] : []))
  const channel = {
    sendTyping: async () => {},
    send: async (text) => { sent.push(text); return { id: 's' + sent.length, channelId, author: { id: 'bot', bot: true, displayName: 'Bot' }, cleanContent: text, content: text, createdTimestamp: Date.now(), attachments: { size: 0 }, mentions: { users: withFilter(new Map()), repliedUser: null }, member: null } },
  }
  return {
    sent,
    message: {
      id: 'm' + Math.random(), channelId, system: false, channel, content, cleanContent: content, createdTimestamp: Date.now(),
      author: { id: 'u1', bot: false, displayName: 'Anna' }, member: { displayName: 'Anna' },
      mentions: { users, repliedUser: null }, attachments: { size: 0 }, react: async () => {}, reply: async (text) => { sent.push(text) },
    },
  }
}

test('coordination : une intervention spontanée est évitée juste après un autre bot, pas une sollicitation directe', async () => {
  let siblingActive = true
  const spoke = []
  const coordination = { siblingRecent: () => siblingActive, spoke: (channelId) => spoke.push(channelId) }
  const calls = []
  const build = () => createHumanChat({
    client: { user: { id: 'bot' } }, options: { human_delays: false, show_typing: false }, botName: 'Marcel',
    assist: { converse: async (payload) => { calls.push(payload.mode); return { action: 'reply', messages: ['ok'] } } },
    presence: createPresence({ level: 5, names: ['Marcel'], random: () => 0 }),
    withImages: (attachments, callback) => callback([]), random: () => 0.5, coordination,
  })
  const chat = build()
  const ambient = fakeChatMessage('quelqu’un sait comment on installe ça ?')
  chat.handle(ambient.message)
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.deepEqual(calls, [], 'l’IA n’est même pas consultée')
  assert.equal(ambient.sent.length, 0)

  const direct = fakeChatMessage('<@bot> tu peux m’aider ?', { mention: true, channelId: 'c2' })
  chat.handle(direct.message)
  await until(() => direct.sent.length === 1)
  assert.deepEqual(calls, ['direct'])
  assert.deepEqual(spoke, ['c2'], 'le bot signale qu’il a parlé')

  siblingActive = false
  const free = fakeChatMessage('quelqu’un sait comment on installe ça ?', { channelId: 'c3' })
  chat.handle(free.message)
  await until(() => free.sent.length === 1)
  chat.stop()
})

async function api(t, { manager }) {
  const resolve = (query = {}) => {
    const instance = manager.get(query.bot || 'main')
    if (!instance) throw new HttpError(404, 'Bot introuvable.')
    return instance
  }
  const web = createWebServer({
    routes: [...createApiRoutes({ resolve, manager, restart: async () => {}, version: 't' }), ...createBotsRoutes({ manager })],
    auth: { mode: 'none' },
  })
  const address = await web.listen(0, '127.0.0.1')
  t.after(() => web.close())
  const base = 'http://127.0.0.1:' + address.port
  return (path, { method = 'GET', body } = {}) => fetch(base + path, {
    method, headers: { 'X-Requested-With': 'bot-ui', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }).then(async (response) => ({ status: response.status, body: await response.json().catch(() => ({})) }))
}

test('API : créer un second bot, régler chaque bot séparément, refuser un jeton déjà utilisé', async (t) => {
  const { manager, clients } = makeManager(t)
  const call = await api(t, { manager })

  const created = await call('/api/bots', { method: 'POST', body: { name: 'Wheatley' } })
  assert.equal(created.status, 200)
  assert.equal(created.body.id, 'wheatley')
  assert.deepEqual((await call('/api/bots')).body.bots.map((bot) => bot.name), ['Bot', 'Wheatley'])

  assert.equal((await call('/api/settings?bot=wheatley', { method: 'PUT', body: { values: { presence_level: 5, tts_voice: 'voix-w' } } })).body.ok, true)
  const main = (await call('/api/settings')).body.settings
  const second = (await call('/api/settings?bot=wheatley')).body.settings
  const value = (list, key) => list.find((entry) => entry.key === key).value
  assert.equal(value(main, 'presence_level'), 3)
  assert.equal(value(second, 'presence_level'), 5)
  assert.equal(value(second, 'bot_name'), 'Wheatley')

  assert.equal((await call('/api/settings', { method: 'PUT', body: { values: { discord_token: 'jeton-commun' } } })).body.ok, true)
  const duplicate = await call('/api/settings?bot=wheatley', { method: 'PUT', body: { values: { discord_token: 'jeton-commun' } } })
  assert.equal(duplicate.body.ok, false)
  assert.match(duplicate.body.errors.discord_token, /déjà utilisé/)

  assert.equal((await call('/api/settings?bot=wheatley', { method: 'PUT', body: { values: { discord_token: 'jeton-wheatley' } } })).body.ok, true)
  await until(() => manager.require('wheatley').bot.state.state === 'online')
  assert.ok(clients.some((client) => client.token === 'jeton-wheatley'))
  const status = (await call('/api/status?bot=wheatley')).body
  assert.equal(status.botId, 'wheatley')
  assert.equal(status.discord.state, 'online')
  assert.equal(status.bots.length, 2)

  assert.equal((await call('/api/status?bot=fantome')).status, 404)
  assert.equal((await call('/api/bots/main', { method: 'DELETE' })).status, 400)
  assert.equal((await call('/api/bots/wheatley/restart', { method: 'POST' })).status, 200)
  assert.equal((await call('/api/bots/wheatley/stop', { method: 'POST' })).status, 200)
  assert.equal((await call('/api/status?bot=wheatley')).body.discord.state, 'idle')
  assert.equal((await call('/api/bots/wheatley', { method: 'DELETE' })).status, 200)
  assert.deepEqual((await call('/api/bots')).body.bots.map((bot) => bot.id), ['main'])
})

test('API : le journal est propre à chaque bot et un avertissement signale deux bots qui modèrent', async (t) => {
  const { manager } = makeManager(t)
  const call = await api(t, { manager })
  await call('/api/bots', { method: 'POST', body: { name: 'Second' } })
  manager.require('main').db.log('discord', 'info', 'journal du principal')
  manager.require('second').db.log('discord', 'info', 'journal du second')
  const main = (await call('/api/logs')).body.events.map((event) => event.message)
  const second = (await call('/api/logs?bot=second')).body.events.map((event) => event.message)
  assert.ok(main.includes('journal du principal') && !main.includes('journal du second'))
  assert.ok(second.includes('journal du second') && !second.includes('journal du principal'))

  assert.equal((await call('/api/status')).body.warnings.some((warning) => warning.code === 'multi-moderation'), false)
  await call('/api/settings', { method: 'PUT', body: { values: { moderation_mode: 'suggest' } } })
  await call('/api/settings?bot=second', { method: 'PUT', body: { values: { moderation_mode: 'auto' } } })
  assert.equal((await call('/api/status')).body.warnings.some((warning) => warning.code === 'multi-moderation'), true)
})

test('mise à jour d’une base existante (0.10) : réglages, personnalité et données conservés, second bot prêt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-'))
  try {
    const path = join(dir, 'bot.db')
    const old = new DatabaseSync(path)
    old.exec('CREATE TABLE schema_version (version INTEGER NOT NULL)')
    for (const step of migrations.slice(0, 3)) old.exec(step)
    old.exec('INSERT INTO schema_version (version) VALUES (1), (2), (3)')
    const put = old.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 1)')
    for (const [key, value] of [['bot_name', 'Principal'], ['personality_profile', 'ancien-profil'], ['presence_level', 4], ['ai_provider', 'openai'], ['openai_api_key', 'sk-ancien'], ['tts_voice', 'voix']]) put.run(key, JSON.stringify(value))
    old.prepare("INSERT INTO personalities (id, name, prompt, builtin, created_at) VALUES ('ancien-profil', 'Ancien', 'Texte.', 0, 1)").run()
    old.prepare("INSERT INTO mod_actions (at, guild_id, user_id, action, status, source) VALUES (1, 'g', 'u', 'warn', 'applied', 'ai')").run()
    old.close()

    const db = openDatabase(path)
    assert.equal(db.get('SELECT MAX(version) AS v FROM schema_version').v, 4)
    const core = createSettingsCore({ db })
    const main = core.scope('main')
    assert.equal(main.get('bot_name'), 'Principal')
    assert.equal(main.get('personality_profile'), 'ancien-profil')
    assert.equal(main.get('presence_level'), 4)
    assert.equal(main.get('tts_voice'), 'voix')
    const second = core.scope('second')
    assert.equal(second.get('ai_provider'), 'openai', 'les réglages d’IA deviennent communs')
    assert.equal(second.get('openai_api_key'), 'sk-ancien')
    assert.equal(second.get('bot_name'), 'Bot')
    assert.equal(second.get('tts_voice'), '', 'la voix reste propre au bot principal')
    assert.equal(createModerationStore(db, Date.now, 'main').list().length, 1, 'les décisions existantes restent au bot principal')
    assert.deepEqual(db.all('SELECT id FROM bots').map((row) => row.id), ['main'])
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})