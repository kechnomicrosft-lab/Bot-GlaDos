import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { Events, GatewayIntentBits } from 'discord.js'
import { commandNameFor, createDiscordBot, wantsMessageContent } from '../discord-bot.mjs'
import { openDatabase } from '../storage/db.mjs'
import { createSettings } from '../storage/settings.mjs'

class Users extends Map {
  filter(predicate) {
    const result = new Users()
    for (const [key, value] of this) if (predicate(value, key)) result.set(key, value)
    return result
  }

  some(predicate) {
    for (const [key, value] of this) if (predicate(value, key)) return true
    return false
  }
}

function harness({ values = {}, denyMessageContent = false, sendTo = [] } = {}) {
  const clients = []
  const puts = []
  class FakeClient extends EventEmitter {
    constructor(intents) {
      super()
      this.intents = intents
      this.user = { id: 'bot', tag: 'Bot#0001' }
      this.rest = { put: async (route, { body }) => { puts.push(body) } }
      this.guilds = { cache: new Map() }
      this.ready = false
      clients.push(this)
    }

    async login() {
      if (denyMessageContent && this.intents.includes(GatewayIntentBits.MessageContent)) {
        const error = new Error('Used disallowed intents')
        error.code = 'DisallowedIntents'
        throw error
      }
      this.ready = true
      queueMicrotask(() => this.emit(Events.ClientReady, this))
    }

    isReady() { return this.ready }
    destroy() { this.destroyed = true }
  }

  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  settings.set('discord_token', values.discord_token ?? 'token')
  for (const [key, value] of Object.entries(values)) if (key !== 'discord_token') settings.set(key, value)
  const converse = []
  const assist = {
    available: true, canTranscribe: false, canSpeak: false,
    converse: async (payload) => { converse.push(payload); return { action: 'reply', messages: ['salut toi'] } },
    withImages: (attachments, callback) => callback([]),
  }
  const bot = createDiscordBot({ settings, assist, db, clientFactory: (intents) => new FakeClient(intents) })
  return { bot, settings, clients, puts, converse, db }
}

function message(content, { mention = false } = {}) {
  const sent = []
  const users = new Users()
  if (mention) users.set('bot', { id: 'bot' })
  const channel = {
    parentId: null, sendTyping: async () => {},
    send: async (text) => { sent.push(text); return { ...base, id: 'sent' + sent.length, author: { id: 'bot', bot: true, displayName: 'Bot' }, cleanContent: text, content: text } },
  }
  const base = {
    id: 'm1', guildId: 'g1', channelId: 'c1', webhookId: null, system: false, channel, content, cleanContent: content,
    author: { id: 'u1', bot: false, displayName: 'Anna' }, member: { displayName: 'Anna' },
    createdTimestamp: Date.now(), mentions: { users, repliedUser: null }, attachments: { size: 0 }, reference: null,
    react: async () => {}, reply: async (text) => { sent.push(text) },
  }
  return { message: base, sent }
}

const until = async (predicate) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('délai dépassé')
}

test('le nom de commande est dérivé du nom du bot', () => {
  assert.equal(commandNameFor('Marcel'), 'marcel')
  assert.equal(commandNameFor('Marcel Dupont'), 'marcel-dupont')
  assert.equal(commandNameFor('Élodie !'), 'elodie')
  assert.equal(commandNameFor('???'), 'chat')
})

test('sans jeton, le bot attend la configuration sans planter', async () => {
  const { bot, settings } = harness()
  settings.reset('discord_token')
  assert.equal(await bot.start(), false)
  assert.equal(bot.state.state, 'needs-token')
})

test('au démarrage, le bot se connecte et enregistre ses commandes', async () => {
  const { bot, puts, clients } = harness({ values: { bot_name: 'Marcel' } })
  assert.equal(await bot.start(), true)
  await until(() => bot.state.state === 'online')
  assert.equal(bot.state.tag, 'Bot#0001')
  assert.equal(bot.state.applicationId, 'bot')
  await until(() => puts.length === 1)
  assert.deepEqual(puts[0].map((command) => command.name), ['ping', 'marcel', 'voc'])
  assert.ok(!clients[0].intents.includes(GatewayIntentBits.MessageContent))
  bot.stop()
})

test('si l’intent Message Content est refusé par Discord, le bot démarre quand même et le signale', async () => {
  const { bot, clients, db } = harness({ values: { human_mode: true }, denyMessageContent: true })
  assert.equal(await bot.start(), true)
  await until(() => bot.state.state === 'online')
  assert.equal(clients.length, 2)
  assert.ok(clients[0].destroyed)
  assert.ok(!clients[1].intents.includes(GatewayIntentBits.MessageContent))
  assert.equal(bot.state.messageContentGranted, false)
  assert.equal(bot.state.lastError, 'message-content-disabled')
  assert.ok(db.events(10).some((event) => event.level === 'warn' && /Message Content/.test(event.message)))
  bot.stop()
})

test('activer la discussion naturelle sans intent demande un redémarrage', async () => {
  const { bot, settings } = harness()
  await bot.start()
  await until(() => bot.state.state === 'online')
  assert.equal(bot.state.restartRequired, false)
  settings.set('human_mode', true)
  assert.equal(bot.state.restartRequired, true)
  bot.stop()
})

test('en discussion naturelle, une mention reçoit une réponse via le moteur de présence', async () => {
  const { bot, clients, converse } = harness({ values: { human_mode: true, human_delays: false, show_typing: false } })
  await bot.start()
  await until(() => bot.state.state === 'online')
  const { message: incoming, sent } = message('<@bot> tu es là ?', { mention: true })
  clients[0].emit(Events.MessageCreate, incoming)
  await until(() => sent.length === 1)
  assert.deepEqual(sent, ['salut toi'])
  assert.equal(converse[0].mode, 'direct')
  bot.stop()
})

test('un module branché peut observer les messages et ajouter une commande', async () => {
  const { bot, clients, puts } = harness()
  const seen = []
  bot.use({ commands: () => [{ name: 'extra', description: 'Test' }], onMessage: (incoming) => seen.push(incoming.content) })
  await bot.start()
  await until(() => puts.length === 1)
  assert.ok(puts[0].some((command) => command.name === 'extra'))
  clients[0].emit(Events.MessageCreate, message('bonjour').message)
  assert.deepEqual(seen, ['bonjour'])
  bot.stop()
})

test('le contenu des messages n’est demandé que si une fonction en a besoin', () => {
  const { settings } = harness()
  assert.equal(wantsMessageContent(settings), false)
  settings.set('moderation_mode', 'suggest')
  assert.equal(wantsMessageContent(settings), true)
})
