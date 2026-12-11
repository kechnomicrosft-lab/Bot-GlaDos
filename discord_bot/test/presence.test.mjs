import assert from 'node:assert/strict'
import test from 'node:test'
import { createPresence } from '../presence.mjs'

function mulberry32(seed) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function harness({ level = 3, seed = 1 } = {}) {
  let clock = 1_000_000
  let counter = 0
  const presence = createPresence({ level, names: ['Marcel'], now: () => clock, random: mulberry32(seed) })
  return {
    presence,
    advance(ms) { clock += ms },
    say(authorId, text, extra = {}) {
      clock += extra.after ?? 4000
      return presence.record({ id: String(++counter), channelId: 'c', authorId, authorName: authorId, text, at: clock, ...extra })
    },
    bot(text, to) {
      presence.target('c', to)
      clock += 1500
      return presence.record({ id: String(++counter), channelId: 'c', authorId: 'bot', authorName: 'Marcel', text, at: clock, isSelf: true })
    },
    probability() { return presence.evaluate('c').probability },
  }
}

test('une mention ou une réponse au bot déclenche toujours une réponse directe', () => {
  const h = harness()
  h.say('anna', 'salut tout le monde')
  h.say('ben', 'yo', { mentionsSelf: true })
  const decision = h.presence.evaluate('c')
  assert.equal(decision.mode, 'direct')
  assert.equal(decision.speak, true)
})

test('le nom du bot en début ou fin de phrase est une interpellation', () => {
  const h = harness()
  assert.equal(h.say('anna', 'Marcel, t’en penses quoi ?').trigger, 'direct')
  assert.equal(h.say('anna', 'dis moi marcel').trigger, 'direct')
  assert.equal(h.say('anna', 'marcel est trop sarcastique').trigger, 'ambient')
})

test('un message ordinaire donne une faible probabilité de parler', () => {
  const h = harness()
  h.say('anna', 'je viens de rentrer')
  assert.ok(h.probability() < 0.2)
})

test('une question restée sans réponse augmente la probabilité', () => {
  const plain = harness()
  plain.say('anna', 'je viens de rentrer')
  const base = plain.probability()

  const asked = harness()
  asked.say('anna', 'quelqu’un sait comment on installe node sur windows ?')
  assert.ok(asked.probability() > base * 2)
})

test('une question adressée à quelqu’un d’autre est ignorée', () => {
  const h = harness()
  h.say('anna', 'ben tu viens ce soir ?', { mentionsOthers: 1 })
  assert.ok(h.probability() < 0.05)
})

test('un échange entre deux humains réduit la probabilité', () => {
  const quiet = harness()
  quiet.say('anna', 'je viens de rentrer')
  const base = quiet.probability()

  const duo = harness()
  for (const [who, text] of [['anna', 'tu as vu le match'], ['ben', 'oui incroyable'], ['anna', 'le dernier but'], ['ben', 'fou']]) duo.say(who, text, { after: 6000 })
  assert.ok(duo.probability() < base)
})

test('la suite d’un échange récent est un follow-up probable, puis il s’éteint', () => {
  const h = harness()
  h.say('anna', 'marcel tu dors ?')
  h.presence.evaluate('c')
  h.bot('jamais, contrairement à toi', 'anna')
  h.say('anna', 'haha et tu fais quoi alors', { after: 8000 })
  const soon = h.presence.evaluate('c')
  assert.equal(soon.mode, 'followup')
  assert.ok(soon.probability > 0.5)

  h.advance(10 * 60_000)
  const late = h.say('anna', 'au fait, tu connais un bon film ?')
  assert.equal(late.trigger, 'ambient')
})

test('un message de clôture après la réponse du bot appelle peu de réponse', () => {
  const h = harness()
  h.say('anna', 'marcel tu dors ?')
  h.presence.evaluate('c')
  h.bot('jamais', 'anna')
  h.say('anna', 'mdr ok', { after: 5000 })
  const closing = h.presence.evaluate('c')
  assert.equal(closing.mode, 'followup')
  assert.ok(closing.probability < 0.35)
})

test('après trois interventions sans écho, le bot se tait en ambiance', () => {
  const h = harness({ level: 5 })
  h.say('anna', 'bonjour')
  for (let i = 0; i < 3; i++) {
    h.bot('commentaire hors sujet', 'anna')
    for (const who of ['ben', 'carl', 'ben', 'carl']) h.say(who, 'on parle de autre chose', { after: 15000 })
    h.presence.evaluate('c')
    h.advance(100_000)
  }
  h.say('ben', 'quelqu’un a une idée de jeu ?')
  const decision = h.presence.evaluate('c')
  assert.equal(decision.probability, 0)
})

test('une réaction d’un membre à un message du bot lève le silence imposé par les messages ignorés', () => {
  const h = harness({ level: 5 })
  h.say('anna', 'bonjour')
  for (let i = 0; i < 3; i++) {
    h.bot('commentaire', 'anna')
    for (const who of ['ben', 'carl', 'ben', 'carl']) h.say(who, 'autre sujet', { after: 15000 })
    h.presence.evaluate('c')
    h.advance(100_000)
  }
  h.say('ben', 'quelqu’un a une idée ?')
  assert.equal(h.probability(), 0)
  h.presence.engaged('c')
  h.say('ben', 'et pour le week-end ?')
  assert.ok(h.probability() > 0)
})

test('un salon où le bot parle déjà beaucoup le freine', () => {
  const h = harness({ level: 3 })
  for (let i = 0; i < 6; i++) {
    h.say('anna', 'message ' + i, { after: 30000 })
    h.presence.evaluate('c')
    h.bot('réponse ' + i, 'anna')
    h.advance(400_000)
  }
  h.say('ben', 'une idée ?', { after: 60000 })
  const crowded = h.probability()

  const fresh = harness({ level: 3 })
  fresh.say('ben', 'une idée ?', { after: 60000 })
  assert.ok(crowded < fresh.probability())
})

test('simulation : le bot reste discret mais présent, et le niveau règle la présence', () => {
  const sample = [
    'ça va ?', 'ouais et toi', 'vous avez vu la news', 'trop bien', 'je lance une partie qui veut ?',
    'quelqu’un sait comment on fait ça ?', 'mdr', 'ok', 'pas mal', 'je sais pas trop',
    'on se retrouve à quelle heure ?', 'demain je suis pas là', 'haha', 'tu as raison',
  ]
  function simulate(level) {
    const h = harness({ level, seed: 7 })
    const rng = mulberry32(99)
    const people = ['anna', 'ben', 'carl']
    let humans = 0
    let bot = 0
    for (let i = 0; i < 800; i++) {
      const author = people[Math.floor(rng() * people.length)]
      const text = sample[Math.floor(rng() * sample.length)]
      h.say(author, text, { after: 3000 + Math.floor(rng() * 40_000) })
      humans += 1
      h.advance(6000)
      const decision = h.presence.evaluate('c')
      // Dans ce salon personne ne s’adresse au bot : seules ses interventions spontanées comptent.
      if (decision.speak && decision.mode === 'ambient') {
        h.bot('réponse', author)
        bot += 1
      }
    }
    return bot / humans
  }
  const ratios = [1, 3, 5].map(simulate)
  assert.ok(ratios[0] < ratios[1] && ratios[1] < ratios[2], 'monotone : ' + ratios.join(' < '))
  assert.ok(ratios[1] > 0.01 && ratios[1] < 0.15, 'niveau 3 entre 1 % et 15 % : ' + ratios[1])
  assert.ok(ratios[2] < 0.35, 'niveau 5 sous 35 % : ' + ratios[2])
})

function replyRate({ level = 3, delay, text = 'et du coup tu ferais quoi à ma place', turns = 1, between = 0, trials = 300 }) {
  let spoke = 0
  let total = 0
  for (let seed = 1; seed <= trials; seed++) {
    const h = harness({ level, seed })
    h.say('anna', 'glados tu peux m’aider', { mentionsSelf: true })
    h.presence.evaluate('c')
    for (let turn = 0; turn < turns; turn++) {
      h.bot('réponse', 'anna')
      for (let i = 0; i < between; i++) h.say('ben', 'moi je pense que', { after: 2000 })
      h.say('anna', text, { after: delay * 1000 })
      const decision = h.presence.evaluate('c')
      total++
      if (decision.speak) spoke++
      else break
    }
  }
  return spoke / total
}

test('continuité : quand on répond au bot, il répond (fiable, sans effet du niveau de présence)', () => {
  for (const delay of [5, 20, 60, 90]) assert.ok(replyRate({ delay }) >= 0.99, 'réponse à ' + delay + ' s')
  assert.ok(replyRate({ delay: 20, level: 1 }) >= 0.99, 'même au niveau 1 (très discret)')
  assert.ok(replyRate({ delay: 180 }) >= 0.7, 'encore à 3 minutes')
  assert.ok(replyRate({ delay: 280 }) >= 0.5, 'toujours possible juste avant la fin de la fenêtre')
})

test('continuité : une longue conversation à deux ne s’éteint pas toute seule', () => {
  const rate = replyRate({ delay: 25, turns: 12, trials: 100 })
  assert.ok(rate >= 0.9, 'taux de réponse sur 12 tours : ' + rate)
})

test('continuité : une question appelle toujours une réponse, une clôture rarement', () => {
  assert.ok(replyRate({ delay: 200, text: 'et pourquoi pas demain ?' }) >= 0.95)
  const closer = replyRate({ delay: 20, text: 'mdr ok' })
  assert.ok(closer > 0.1 && closer < 0.5, 'clôture : ' + closer)
})

test('continuité : plusieurs personnes peuvent converser avec le bot à tour de rôle', () => {
  const h = harness({ level: 3, seed: 5 })
  h.say('anna', 'glados salut', { mentionsSelf: true })
  h.presence.evaluate('c')
  h.bot('salut Anna', 'anna')
  h.say('ben', 'glados moi aussi je veux discuter', { mentionsSelf: true })
  h.presence.evaluate('c')
  h.bot('salut Ben', 'ben')
  for (const who of ['anna', 'ben']) {
    const event = h.say(who, 'et toi alors, ça va ?', { after: 15000 })
    assert.equal(event.trigger, 'followup', who + ' est un interlocuteur du bot')
    assert.equal(h.presence.evaluate('c').speak, true)
    h.bot('réponse', who)
  }
})

test('continuité : un message adressé à quelqu’un d’autre ne relance pas le bot, et d’autres personnes qui parlent entre-temps le réduisent', () => {
  const h = harness({ level: 3, seed: 5 })
  h.say('anna', 'glados salut', { mentionsSelf: true })
  h.presence.evaluate('c')
  h.bot('salut', 'anna')
  assert.equal(h.say('anna', 'ben tu viens ce soir ?', { after: 10000, mentionsOthers: 1 }).trigger, 'ambient')
  assert.ok(replyRate({ delay: 20, between: 3, trials: 200 }) < replyRate({ delay: 20, between: 0, trials: 200 }))
})