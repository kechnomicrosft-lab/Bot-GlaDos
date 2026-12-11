import assert from 'node:assert/strict'
import test from 'node:test'
import { createHumanChat } from '../human-chat.mjs'
import { createPresence } from '../presence.mjs'

class Users extends Map {
  filter(predicate) {
    const result = new Users()
    for (const [key, value] of this) if (predicate(value, key)) result.set(key, value)
    return result
  }
}

function setup({ decisions = [], options = {} } = {}) {
  const sent = []
  const reactions = []
  const calls = []
  let counter = 0
  const channel = {
    sendTyping: async () => {},
    send: async (text) => {
      sent.push(text)
      return makeMessage({ authorId: 'bot', content: text, name: 'Marcel' })
    },
  }
  function makeMessage({ authorId = 'u1', name = 'Anna', content, mention = false, replied = null }) {
    const users = new Users()
    if (mention) users.set('bot', { id: 'bot' })
    return {
      id: 'm' + ++counter, channelId: 'c', system: false,
      author: { id: authorId, bot: authorId === 'bot', displayName: name },
      member: { displayName: name }, cleanContent: content, content,
      createdTimestamp: Date.now(),
      mentions: { users, repliedUser: replied },
      attachments: { size: 0 },
      channel,
      react: async (emoji) => { reactions.push(emoji) },
      reply: async (text) => { sent.push(text) },
    }
  }
  const client = { user: { id: 'bot' } }
  const assist = {
    converse: async (payload) => {
      calls.push(payload)
      const next = decisions.shift() ?? null
      if (next instanceof Error) throw next
      return next
    },
  }
  const presence = createPresence({ level: 3, names: ['Marcel'] })
  const chat = createHumanChat({
    client, options: { human_delays: false, show_typing: false, ...options }, assist, presence,
    withImages: (attachments, callback) => callback([]), botName: 'Marcel', random: () => 0.5,
  })
  return { chat, sent, reactions, calls, makeMessage }
}

async function until(predicate) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('délai dépassé')
}

test('une mention déclenche une réponse découpée en messages courts', async () => {
  const { chat, sent, calls, makeMessage } = setup({
    decisions: [{ action: 'reply', messages: ['oh, tu existes encore', 'quelle surprise'] }],
  })
  chat.handle(makeMessage({ content: '@Marcel tu es là ?', mention: true }))
  await until(() => sent.length === 2)
  assert.deepEqual(sent, ['oh, tu existes encore', 'quelle surprise'])
  assert.equal(calls[0].mode, 'direct')
  assert.equal(calls[0].trigger.speaker, 'Anna')
  chat.stop()
})

test('une décision ignore ne publie rien', async () => {
  const { chat, sent, calls, makeMessage } = setup({ decisions: [{ action: 'ignore' }] })
  chat.handle(makeMessage({ content: 'marcel, ça va ?' }))
  await until(() => calls.length === 1)
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(sent.length, 0)
  chat.stop()
})

test('le bot peut se contenter d’une réaction', async () => {
  const { chat, reactions, sent, makeMessage } = setup({ decisions: [{ action: 'react', emoji: '😏' }] })
  chat.handle(makeMessage({ content: 'marcel, tu es nulle', mention: true }))
  await until(() => reactions.length === 1)
  assert.deepEqual(reactions, ['😏'])
  assert.equal(sent.length, 0)
  chat.stop()
})

test('un message envoyé par un autre bot est ignoré', async () => {
  const { chat, calls, makeMessage } = setup({ decisions: [{ action: 'reply', messages: ['non'] }] })
  const other = makeMessage({ authorId: 'bot2', content: 'marcel, salut' })
  other.author.bot = true
  chat.handle(other)
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(calls.length, 0)
  chat.stop()
})

test('le rattrapage de messages en rafale ne produit qu’un seul appel à l’IA', async () => {
  const { chat, sent, calls, makeMessage } = setup({ decisions: [{ action: 'reply', messages: ['oui ?'] }] })
  chat.handle(makeMessage({ content: 'marcel', mention: true }))
  chat.handle(makeMessage({ authorId: 'u2', name: 'Ben', content: 'haha' }))
  chat.handle(makeMessage({ authorId: 'u2', name: 'Ben', content: 'trop drôle' }))
  await until(() => sent.length === 1)
  assert.equal(calls.length, 1)
  chat.stop()
})

test('une erreur temporaire du fournisseur d’IA est retentée une fois, pas une erreur définitive', async () => {
  const transient = Object.assign(new Error('x'), { code: 'Http500' })
  const first = setup({ decisions: [transient, { action: 'reply', messages: ['ok, me revoilà'] }] })
  first.chat.handle(first.makeMessage({ content: '<@bot> tu es là ?', mention: true }))
  await until(() => first.sent.length === 1)
  assert.deepEqual(first.sent, ['ok, me revoilà'])
  assert.equal(first.calls.length, 2)
  first.chat.stop()

  const definitive = setup({ decisions: [Object.assign(new Error('x'), { code: 'Http401' }), { action: 'reply', messages: ['ne doit pas arriver'] }] })
  definitive.chat.handle(definitive.makeMessage({ content: '<@bot> tu es là ?', mention: true }))
  await until(() => definitive.sent.length === 1)
  assert.match(definitive.sent[0], /Petit souci technique/)
  assert.equal(definitive.calls.length, 1)
  definitive.chat.stop()
})