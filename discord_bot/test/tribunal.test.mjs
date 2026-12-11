import assert from 'node:assert/strict'
import test from 'node:test'
import { ChannelType, PermissionFlagsBits } from 'discord.js'
import { createModeration } from '../moderation/engine.mjs'
import { createPersonalities } from '../personality.mjs'
import { openDatabase } from '../storage/db.mjs'
import { createSettings } from '../storage/settings.mjs'
import { parseProposal, parseTurn } from '../tribunal/prompts.mjs'
import { createTribunal } from '../tribunal/engine.mjs'

const proposal = (extra = {}) => JSON.stringify({
  proposal: true, target_id: 'u2', joking: false, reason: 'il insulte tout le monde',
  announcement: 'Un procès s’ouvre.', opening: 'Le procès est ouvert : défendez-vous.', ...extra,
})
const verdict = (extra = {}) => JSON.stringify({
  action: 'verdict', decision: 'timeout', severity: 'medium', rule: 'Respect', reason: 'Insultes avérées.', summary: 'Les deux parties ont été entendues.',
  verdict: 'Dix minutes de silence.', ...extra,
})

function makeWorld({ values = {}, answers = [], timings = {} } = {}) {
  let clock = 1_000_000_000
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  settings.set('trial_enabled', true)
  settings.set('moderation_mode', 'suggest')
  settings.set('moderation_channel_id', 'mod')
  settings.set('moderation_max_action', 'ban')
  settings.set('trial_admin_role_ids', 'r-admin')
  for (const [key, value] of Object.entries(values)) settings.set(key, value)
  const personalities = createPersonalities({ db, settings })
  const prompts = []
  const assist = { available: true, generateText: async (prompt) => { prompts.push(prompt); return answers.shift() ?? '{"action":"wait"}' } }
  const events = { created: [], trialSent: [], originSent: [], modLog: [], deleted: [], timeouts: [] }

  const members = new Map()
  const addMember = (id, { name = 'Membre' + id, perms = [], roles = [] } = {}) => {
    const member = {
      id, displayName: name, user: { id, bot: false, username: name, displayName: name, send: async () => {} },
      permissions: { has: (flag) => perms.includes(flag) }, roles: { cache: new Map(roles.map((role) => [role, {}])) },
      moderatable: true, timeout: async (ms) => { events.timeouts.push([id, ms]) },
    }
    members.set(id, member)
    return member
  }
  addMember('u1', { name: 'Anna' })
  addMember('u2', { name: 'Benoit' })

  const sentMessages = []
  const makeChannel = (id, sink) => ({
    id, guildId: 'g1', parentId: 'cat1',
    send: async (payload) => {
      const message = { id: 'm' + sentMessages.length, edit: async (next) => { message.edited = next } }
      sentMessages.push(message)
      sink.push(payload)
      return message
    },
    delete: async () => { events.deleted.push(id) },
    messages: { delete: async () => {} },
  })
  const origin = makeChannel('c1', events.originSent)
  const modChannel = { ...makeChannel('mod', events.modLog), messages: { fetch: async () => null } }
  const trialChannels = new Map()
  const guild = {
    id: 'g1', ownerId: 'owner', roles: { everyone: { id: 'everyone' }, cache: new Map([['r-admin', {}]]) },
    members: { fetch: async (id) => { if (!members.has(id)) throw new Error('inconnu'); return members.get(id) }, ban: async () => {}, unban: async () => {} },
    channels: {
      cache: new Map([['c1', origin]]),
      create: async (options) => {
        events.created.push(options)
        const channel = makeChannel('t' + events.created.length, events.trialSent)
        trialChannels.set(channel.id, channel)
        guild.channels.cache.set(channel.id, channel)
        return channel
      },
      fetch: async (id) => guild.channels.cache.get(id) ?? null,
    },
  }
  origin.guild = guild
  const client = {
    user: { id: 'bot' }, guilds: { cache: new Map([['g1', guild]]) },
    channels: { cache: new Map([['mod', modChannel], ['c1', origin]]), fetch: async () => modChannel },
  }
  const moderation = createModeration({ settings, assist, personalities, db, now: () => clock })
  moderation.hook.onReady(client)
  const tribunal = createTribunal({
    settings, assist, personalities, db, moderation, now: () => clock,
    timings: { debounceMs: 10, speakGapMs: 0, accuserCooldownMs: 60_000, ...timings },
  })

  let counter = 0
  const say = async (authorId, content, { mention = [], channel = origin, reply = null } = {}) => {
    const member = members.get(authorId) ?? addMember(authorId)
    const users = new Map(mention.map((id) => [id, members.get(id).user]))
    const message = {
      id: 'msg' + ++counter, guild, guildId: 'g1', channelId: channel.id, channel, content, member, webhookId: null, system: false,
      author: member.user, mentions: { users, repliedUser: reply ? members.get(reply).user : null }, attachments: { size: 0 },
    }
    tribunal.hook.onMessage(message)
    await new Promise((resolve) => setTimeout(resolve, 40))
    return message
  }
  return {
    db, settings, tribunal, moderation, events, say, guild, members, addMember, prompts, answers, origin, client,
    advance: (ms) => { clock += ms }, now: () => clock,
    ready: () => tribunal.hook.onReady(client),
  }
}

test('les réponses de l’IA sont lues strictement', () => {
  assert.equal(parseProposal('{"proposal":"oui"}').proposal, false)
  assert.equal(parseProposal('texte {"proposal":true,"target_id":"7"} fin').targetId, '7')
  assert.equal(parseProposal('rien'), null)
  assert.deepEqual(parseTurn('{"action":"wait"}'), { action: 'wait' })
  assert.equal(parseTurn('{"action":"speak","text":""}'), null)
  assert.equal(parseTurn('{"action":"verdict","decision":"exploser"}').decision, 'acquit', 'une décision inconnue devient un acquittement')
  assert.equal(parseTurn('{"action":"verdict","decision":"ban","severity":"critical"}').decision, 'ban')
})

test('sans mot de bannissement ou sans membre visé, l’IA n’est même pas consultée', async () => {
  const w = makeWorld({ answers: [proposal()] })
  await w.ready()
  await w.say('u1', 'bonjour tout le monde')
  await w.say('u1', 'il faut bannir quelqu’un')
  assert.equal(w.prompts.length, 0)
})

test('une proposition de ban ouvre un salon privé réservé aux personnes concernées et aux admins', async () => {
  const w = makeWorld({ answers: [proposal()] })
  await w.ready()
  await w.say('u1', 'je propose de bannir Benoit, il est insupportable', { mention: ['u2'] })
  assert.equal(w.events.created.length, 1)
  const options = w.events.created[0]
  assert.equal(options.type, ChannelType.GuildText)
  assert.equal(options.parent, 'cat1')
  assert.match(options.name, /^proces-benoit$/)
  const overwrite = (id) => options.permissionOverwrites.find((entry) => entry.id === id)
  assert.deepEqual(overwrite('everyone').deny, [PermissionFlagsBits.ViewChannel], 'invisible pour tous')
  for (const id of ['u1', 'u2', 'bot', 'r-admin']) assert.ok(overwrite(id).allow.includes(PermissionFlagsBits.ViewChannel), id + ' voit le salon')
  assert.ok(overwrite('bot').allow.includes(PermissionFlagsBits.ManageChannels))
  assert.ok(overwrite('r-admin').allow.includes(PermissionFlagsBits.ManageMessages), 'les admins peuvent modérer le salon')
  assert.equal(options.permissionOverwrites.length, 5, 'tous, bot, accusateur, accusé, rôle admin')

  assert.match(w.events.trialSent[0].content, /Le procès est ouvert/)
  assert.equal(w.events.trialSent[0].components[0].components.length, 2, 'boutons verdict et annulation')
  assert.match(w.events.originSent[0].content, /Un procès s’ouvre\. <#t1>/)
  assert.equal(w.tribunal.ownsChannel('t1'), true)
  assert.equal(w.tribunal.list()[0].status, 'open')
})

test('un rôle admin inconnu du serveur est ignoré sans erreur', async () => {
  const w = makeWorld({ values: { trial_admin_role_ids: 'r-admin,r-fantome' }, answers: [proposal()] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  assert.equal(w.events.created[0].permissionOverwrites.length, 5, 'le rôle fantôme est écarté')
})

test('on peut viser quelqu’un par son nom ou en répondant à son message', async () => {
  const byName = makeWorld({ answers: [proposal()] })
  await byName.ready()
  await byName.say('u2', 'salut')
  await byName.say('u1', 'franchement faut ban Benoit')
  assert.equal(byName.events.created.length, 1)

  const byReply = makeWorld({ answers: [proposal()] })
  await byReply.ready()
  await byReply.say('u1', 'on devrait le bannir', { reply: 'u2' })
  assert.equal(byReply.events.created.length, 1)
})

test('une proposition pour rire, ou jugée sans objet par l’IA, n’ouvre pas de procès, sauf réglage', async () => {
  const joke = makeWorld({ answers: [proposal({ joking: true })] })
  await joke.ready()
  await joke.say('u1', 'ban Benoit lol', { mention: ['u2'] })
  assert.equal(joke.events.created.length, 0)

  const allowed = makeWorld({ values: { trial_include_jokes: true }, answers: [proposal({ joking: true })] })
  await allowed.ready()
  await allowed.say('u1', 'ban Benoit lol', { mention: ['u2'] })
  assert.equal(allowed.events.created.length, 1)

  const game = makeWorld({ answers: [JSON.stringify({ proposal: false })] })
  await game.ready()
  await game.say('u1', 'phase de ban sur Benoit le héros', { mention: ['u2'] })
  assert.equal(game.events.created.length, 0)
})

test('les modérateurs, les bots, le tribunal désactivé ou la modération éteinte bloquent l’ouverture', async () => {
  const { PermissionFlagsBits: P } = await import('discord.js')
  const exempt = makeWorld({ answers: [proposal()] })
  exempt.addMember('u2', { name: 'Benoit', perms: [P.ModerateMembers] })
  await exempt.ready()
  await exempt.say('u1', 'ban Benoit', { mention: ['u2'] })
  assert.equal(exempt.events.created.length, 0)

  const off = makeWorld({ values: { trial_enabled: false }, answers: [proposal()] })
  await off.ready()
  await off.say('u1', 'ban Benoit', { mention: ['u2'] })
  assert.equal(off.prompts.length, 0)

  const noModeration = makeWorld({ values: { moderation_mode: 'off' }, answers: [proposal()] })
  await noModeration.ready()
  await noModeration.say('u1', 'ban Benoit', { mention: ['u2'] })
  assert.equal(noModeration.prompts.length, 0)
})

test('limites : un accusateur à la fois, un procès par accusé, aucun nouveau procès juste après', async () => {
  const w = makeWorld({ answers: [proposal(), proposal(), proposal()] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  await w.say('u1', 'ban Benoit encore', { mention: ['u2'] })
  assert.equal(w.events.created.length, 1, 'cooldown de l’accusateur')
  w.addMember('u3', { name: 'Carla' })
  await w.say('u3', 'ban Benoit', { mention: ['u2'] })
  assert.equal(w.events.created.length, 1, 'un seul procès ouvert par accusé')
})

test('le débat se déroule dans le salon : le bot intervient, ignore les bots et les autres salons', async () => {
  const w = makeWorld({ answers: [proposal(), '{"action":"speak","text":"Benoit, que répondez-vous ?"}', '{"action":"wait"}'] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  const trial = [...w.guild.channels.cache.values()].find((channel) => channel.id === 't1')
  await w.say('u1', 'Il a insulté Carla hier.', { channel: trial })
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(w.events.trialSent.at(-1).content, 'Benoit, que répondez-vous ?')
  assert.match(w.prompts.at(-1), /Il a insulté Carla hier/)
  assert.match(w.prompts.at(-1), /"role":"accusateur"/)

  const before = w.prompts.length
  w.addMember('bot2')
  w.members.get('bot2').user.bot = true
  await w.say('bot2', 'message de bot', { channel: trial })
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(w.prompts.length, before, 'un bot ne déclenche rien')
})

test('verdict : la sanction passe par la modération (plafond, validation) puis le salon est supprimé', async () => {
  const w = makeWorld({ values: { moderation_max_action: 'timeout' }, answers: [proposal(), verdict({ decision: 'ban', severity: 'critical' })] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  const trial = w.guild.channels.cache.get('t1')
  await w.say('u2', 'Je conteste.', { channel: trial })
  await new Promise((resolve) => setTimeout(resolve, 80))

  const [action] = w.moderation.list({ status: 'pending' })
  assert.equal(action.source, 'trial')
  assert.equal(action.user_id, 'u2')
  assert.equal(action.action, 'timeout', 'le maximum autorisé est respecté')
  assert.equal(action.channel_id, 'c1', 'l’annonce publique se fera dans le salon d’origine')
  assert.match(action.reason, /Résumé du procès/)
  assert.equal(w.events.timeouts.length, 0, 'rien n’est appliqué avant validation')
  assert.match(w.events.trialSent.at(-1).content, /transmis aux modérateurs/)
  assert.match(w.events.originSent.at(-1).content, /transmis aux modérateurs/)
  assert.equal(w.tribunal.list()[0].status, 'judged')

  w.advance(60_000)
  await w.tribunal.tick()
  assert.deepEqual(w.events.deleted, [], 'pas avant le délai de suppression')
  w.advance(200_000)
  await w.tribunal.tick()
  assert.deepEqual(w.events.deleted, ['t1'])
  assert.equal(w.tribunal.ownsChannel('t1'), false)
  assert.equal(w.tribunal.list()[0].status, 'deleted')
})

test('verdict en mode automatique : la sanction est appliquée tout de suite', async () => {
  const w = makeWorld({ values: { moderation_mode: 'auto' }, answers: [proposal(), verdict()] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  await w.say('u2', 'Non.', { channel: w.guild.channels.cache.get('t1') })
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(w.events.timeouts.length, 1)
  assert.equal(w.tribunal.list()[0].outcome, 'sanction appliquée')
})

test('un acquittement ne sanctionne personne et est annoncé dans le salon d’origine', async () => {
  const w = makeWorld({ answers: [proposal(), verdict({ decision: 'acquit', verdict: 'Acquitté. Rentrez chez vous.' })] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  await w.say('u2', 'Je suis innocent.', { channel: w.guild.channels.cache.get('t1') })
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(w.moderation.list({ status: 'pending' }).length, 0)
  assert.equal(w.moderation.list({ status: 'dismissed' })[0].source, 'trial')
  assert.match(w.events.originSent.at(-1).content, /Acquitté/)
  assert.equal(w.tribunal.list()[0].outcome, 'acquitté')
})

test('à l’échéance, le verdict est exigé ; sans réponse exploitable de l’IA, l’accusé est acquitté', async () => {
  const w = makeWorld({ answers: [proposal(), 'réponse illisible'] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  w.advance(11 * 60_000)
  await w.tribunal.tick()
  assert.match(w.prompts.at(-1), /tu dois rendre ton verdict maintenant/)
  assert.equal(w.tribunal.list()[0].outcome, 'acquitté')
  assert.equal(w.moderation.list({ status: 'pending' }).length, 0)
})

function button(w, verb, id, { admin = true } = {}) {
  const replies = []
  const { PermissionFlagsBits: P } = { PermissionFlagsBits }
  return {
    replies, customId: 'trial:' + verb + ':' + id, user: { username: 'chef' },
    member: { permissions: { has: () => false }, roles: { cache: new Map(admin ? [['r-admin', {}]] : []) } },
    memberPermissions: { has: (flag) => admin && flag === P.ModerateMembers },
    isButton: () => true, deferUpdate: async () => {}, reply: async (payload) => { replies.push(payload.content) },
  }
}

test('les boutons du procès sont réservés aux admins : annulation et verdict immédiat', async () => {
  const w = makeWorld({ answers: [proposal(), verdict({ decision: 'warn', severity: 'low' })] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  const id = w.tribunal.list()[0].id

  const denied = button(w, 'cancel', id, { admin: false })
  assert.equal(await w.tribunal.hook.onInteraction(denied), true)
  assert.match(denied.replies[0], /administrateurs/)
  assert.equal(w.tribunal.list()[0].status, 'open')

  const forced = button(w, 'verdict', id)
  await w.tribunal.hook.onInteraction(forced)
  assert.equal(w.tribunal.list()[0].status, 'judged')
  assert.equal(w.moderation.list({ status: 'pending' })[0].action, 'warn')

  const late = button(w, 'cancel', id)
  await w.tribunal.hook.onInteraction(late)
  assert.match(late.replies[0], /terminé/)
})

test('l’annulation par un admin ferme et supprime le salon rapidement', async () => {
  const w = makeWorld({ answers: [proposal()] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  await w.tribunal.hook.onInteraction(button(w, 'cancel', w.tribunal.list()[0].id))
  assert.equal(w.tribunal.list()[0].status, 'cancelled')
  w.advance(15_000)
  await w.tribunal.tick()
  assert.deepEqual(w.events.deleted, ['t1'])
})

test('au redémarrage, un procès interrompu est clos et son salon supprimé', async () => {
  const w = makeWorld({ answers: [proposal()] })
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  const restarted = createTribunal({ settings: w.settings, assist: { available: true, generateText: async () => '' }, personalities: createPersonalities({ db: w.db, settings: w.settings }), db: w.db, moderation: w.moderation, now: w.now })
  await restarted.hook.onReady(w.client)
  assert.equal(restarted.list()[0].status, 'interrupted')
  w.advance(5000)
  await restarted.tick()
  assert.deepEqual(w.events.deleted, ['t1'])
})

test('si le bot ne peut pas créer de salon, rien ne plante et le problème est consigné', async () => {
  const w = makeWorld({ answers: [proposal()] })
  w.guild.channels.create = async () => { throw new Error('Missing Permissions') }
  await w.ready()
  await w.say('u1', 'ban Benoit', { mention: ['u2'] })
  assert.equal(w.tribunal.list().length, 0)
  assert.ok(w.db.events(10).some((event) => /Gérer les salons/.test(event.message)))
})
