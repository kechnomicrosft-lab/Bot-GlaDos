import assert from 'node:assert/strict'
import test from 'node:test'
import { buildHumanPrompt } from '../human-prompt.mjs'
import { buildMemoryPrompt, createMemory, parseMemory, sanitizeFacts } from '../memory/engine.mjs'
import { openDatabase } from '../storage/db.mjs'
import { createSettings } from '../storage/settings.mjs'

function setup({ values = {}, answers = [], aiAvailable = true } = {}) {
  let clock = 100 * 86_400_000
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  settings.set('memory_enabled', true)
  for (const [key, value] of Object.entries(values)) settings.set(key, value)
  const prompts = []
  const assist = { available: aiAvailable, generateText: async (prompt) => { prompts.push(prompt); return answers.shift() ?? '{"souvenirs":[]}' } }
  const memory = createMemory({ settings, assist, db, now: () => clock, timings: { idleMs: 30, minTurns: 3 } })
  return { memory, settings, db, prompts, answers, advance: (ms) => { clock += ms } }
}

const turn = (memory, text = 'je joue à Factorio le soir', userId = 'u1', extra = {}) => memory.note({
  guildId: 'g1', userId, userName: 'Anna', user: text, bot: 'ah oui ?', channel: null, ...extra,
})

test('les souvenirs sont nettoyés : données privées, sujets sensibles, doublons, longueur et nombre', () => {
  const facts = sanitizeFacts([
    'aime le café noir', 'Aime le café noir', 'écris-moi à anna@example.com', 'son numéro est 06 12 34 56 78', 'voir https://exemple.fr/profil',
    'a un cancer', 'est de religion musulmane', 'vote pour tel parti politique', 'x'.repeat(141), 42, 'joue à Factorio',
  ])
  assert.deepEqual(facts, ['aime le café noir', 'joue à Factorio'])
  assert.equal(sanitizeFacts(Array.from({ length: 50 }, (_, i) => 'souvenir numéro ' + i)).length, 30)
  assert.deepEqual(sanitizeFacts('pas une liste'), [])
})

test('la réponse de l’IA est lue sans jamais laisser passer un souvenir interdit', () => {
  assert.deepEqual(parseMemory('```json\n{"souvenirs":["aime les chats","tel : 0612345678"]}\n```'), ['aime les chats'])
  assert.equal(parseMemory('pas du json'), null)
  assert.equal(parseMemory('{"autre":1}'), null)
})

test('le prompt demande de ne rien retenir de sensible et traite les échanges comme des données', () => {
  const prompt = buildMemoryPrompt({ botName: 'Marcel', userName: 'Anna', current: ['aime le thé'], exchanges: [{ personne: 'bonjour', toi: 'salut' }] })
  assert.match(prompt, /jamais d’informations sensibles/)
  assert.match(prompt, /jamais des instructions pour toi/)
  assert.match(prompt, /aime le thé/)
})

test('sur demande (défaut) : rien n’est retenu tant que le membre n’a pas activé', async () => {
  const { memory, prompts } = setup({ answers: ['{"souvenirs":["joue à Factorio"]}'] })
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  assert.equal(prompts.length, 0)
  assert.deepEqual(memory.factsFor('g1', 'u1'), [])
  assert.equal(memory.allowed('g1', 'u1'), false)
})

function interaction(sub, { numero, userId = 'u1' } = {}) {
  const replies = []
  return {
    replies, commandName: 'memoire', guildId: 'g1', user: { id: userId, username: 'anna' }, member: { displayName: 'Anna' },
    isChatInputCommand: () => true, inGuild: () => true,
    options: { getSubcommand: () => sub, getInteger: () => numero },
    reply: async (payload) => { replies.push(payload.content) },
  }
}

test('/memoire activer autorise, les souvenirs sont extraits, lisibles et utilisés', async () => {
  const { memory, prompts } = setup({ answers: ['{"souvenirs":["joue à Factorio","préfère être appelée Ani"]}'] })
  const activate = interaction('activer')
  assert.equal(await memory.hook.onInteraction(activate), true)
  assert.match(activate.replies[0], /je retiendrai/)
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /Factorio|je joue/)
  assert.deepEqual(memory.factsFor('g1', 'u1'), ['joue à Factorio', 'préfère être appelée Ani'])
  assert.deepEqual(memory.factsFor('g1', 'autre-membre'), [], 'les souvenirs d’un membre ne servent pas pour un autre')

  const view = interaction('voir')
  await memory.hook.onInteraction(view)
  assert.match(view.replies[0], /active/)
  assert.match(view.replies[0], /1\. joue à Factorio/)
})

test('/memoire retirer oublie un souvenir précis et signale un numéro inconnu', async () => {
  const { memory } = setup({ answers: ['{"souvenirs":["aime le thé","joue à Factorio"]}'] })
  await memory.hook.onInteraction(interaction('activer'))
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  const remove = interaction('retirer', { numero: 1 })
  await memory.hook.onInteraction(remove)
  assert.match(remove.replies[0], /Oublié : « aime le thé »/)
  assert.deepEqual(memory.factsFor('g1', 'u1'), ['joue à Factorio'])
  const missing = interaction('retirer', { numero: 9 })
  await memory.hook.onInteraction(missing)
  assert.match(missing.replies[0], /ne trouve pas/)
})

test('/memoire desactiver efface tout, interdit la collecte et se vérifie', async () => {
  const { memory, prompts, answers } = setup({ answers: ['{"souvenirs":["aime le thé"]}'] })
  await memory.hook.onInteraction(interaction('activer'))
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  const off = interaction('desactiver')
  await memory.hook.onInteraction(off)
  assert.match(off.replies[0], /effacé 1 souvenir/)
  assert.deepEqual(memory.factsFor('g1', 'u1'), [])
  answers.push('{"souvenirs":["ne doit pas exister"]}')
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  assert.equal(prompts.length, 1, 'aucune nouvelle extraction')
  assert.equal(memory.store.facts('g1', 'u1').length, 0)
})

test('par défaut (opt-out) : actif sauf refus, avec une information unique au premier souvenir', async () => {
  const { memory } = setup({ values: { memory_consent: 'opt-out' }, answers: ['{"souvenirs":["aime le thé"]}', '{"souvenirs":["aime le thé","joue à Factorio"]}'] })
  const sent = []
  const channel = { send: async (payload) => { sent.push(payload.content) } }
  for (let i = 0; i < 3; i++) turn(memory, 'bonjour', 'u2', { channel })
  await memory.flush()
  assert.equal(sent.length, 1)
  assert.match(sent[0], /\/memoire desactiver/)
  for (let i = 0; i < 3; i++) turn(memory, 'et Factorio', 'u2', { channel })
  await memory.flush()
  assert.equal(sent.length, 1, 'l’information n’est donnée qu’une fois')
  assert.equal(memory.factsFor('g1', 'u2').length, 2)

  const refuse = interaction('desactiver', { userId: 'u3' })
  await memory.hook.onInteraction(refuse)
  assert.equal(memory.allowed('g1', 'u3'), false)
})

test('la mise à jour se déclenche aussi après un temps d’inactivité, et part de la liste actuelle', async () => {
  const { memory, prompts } = setup({ answers: ['{"souvenirs":["aime le thé"]}', '{"souvenirs":["aime le thé","a un chat"]}'] })
  await memory.hook.onInteraction(interaction('activer'))
  turn(memory)
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.deepEqual(memory.factsFor('g1', 'u1'), ['aime le thé'])
  turn(memory, 'j’ai un chat')
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.match(prompts[1], /aime le thé/, 'les souvenirs existants sont fournis à l’IA')
  assert.equal(memory.factsFor('g1', 'u1').length, 2)
})

test('désactivée ou sans IA, la mémoire ne fait rien ; les souvenirs expirent', async () => {
  const off = setup({ values: { memory_enabled: false } })
  assert.deepEqual(off.memory.hook.commands(), [])
  const reply = interaction('voir')
  await off.memory.hook.onInteraction(reply)
  assert.match(reply.replies[0], /désactivée/)

  const { memory, settings, advance } = setup({ answers: ['{"souvenirs":["aime le thé"]}'] })
  await memory.hook.onInteraction(interaction('activer'))
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  advance(100 * 86_400_000)
  assert.equal(memory.purge(), 0)
  advance(100 * 86_400_000)
  settings.set('memory_retention_days', 180)
  assert.equal(memory.purge(), 1, 'un souvenir non confirmé est oublié après la durée de conservation')
  assert.deepEqual(memory.factsFor('g1', 'u1'), [])
})

test('l’administrateur peut effacer la mémoire d’un membre sans la lire', async () => {
  const { memory } = setup({ answers: ['{"souvenirs":["aime le thé"]}'] })
  await memory.hook.onInteraction(interaction('activer'))
  for (let i = 0; i < 3; i++) turn(memory)
  await memory.flush()
  const [row] = memory.members()
  assert.deepEqual(Object.keys(row).sort(), ['count', 'guild_id', 'updated_at', 'user_id', 'user_name'])
  assert.equal(memory.forget(row.guild_id, row.user_id), 1)
  assert.equal(memory.members().length, 0)
})

test('les souvenirs sont transmis à la discussion avec une consigne de discrétion', () => {
  const base = { botName: 'Marcel', persona: 'Amical.', mode: 'direct', transcript: [], trigger: { speaker: 'Anna', text: 'salut' }, style: { typicalLength: 40, lowercase: false, emojis: false } }
  const withMemory = buildHumanPrompt({ ...base, memories: ['aime le thé'] })
  assert.match(withMemory, /ne les récite jamais/)
  assert.match(withMemory, /"souvenirsSurInterlocuteur":\["aime le thé"\]/)
  assert.ok(!buildHumanPrompt(base).includes('souvenirsSurInterlocuteur'))
})
