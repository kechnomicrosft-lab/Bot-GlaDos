import { SAFETY } from '../moderation/prompts.mjs'
import { createMemoryStore } from './store.mjs'

const EPHEMERAL = 64
const MAX_FACTS = 30
const MAX_FACT_LENGTH = 140
const USED_IN_PROMPT = 12
const DAY = 86_400_000

const PRIVATE_DATA = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|\bwww\.|(?:\+?\d[\s.-]?){9,}|\b\d{1,3}(?:\.\d{1,3}){3}\b/iu
const SENSITIVE = /\b(?:sida|vih|cancer|d[ée]pressi\w*|suicid\w*|maladie\w*|diagnostic|handicap\w*|religi\w*|musulman\w*|chr[ée]tien\w*|juif\w*|catholique\w*|ath[ée]e|politique|vote[rz]?|extr[êe]me[- ]droite|homosexuel\w*|bisexuel\w*|transgenre|orientation sexuelle|salaire|dettes?|mot de passe|mdp|num[ée]ro de carte|adresse postale)\b/iu

export function sanitizeFacts(list) {
  const seen = new Set()
  const result = []
  for (const item of Array.isArray(list) ? list : []) {
    if (typeof item !== 'string') continue
    const fact = item.replace(/\s+/g, ' ').trim()
    const key = fact.toLowerCase()
    if (!fact || fact.length > MAX_FACT_LENGTH || PRIVATE_DATA.test(fact) || SENSITIVE.test(fact) || seen.has(key)) continue
    seen.add(key)
    result.push(fact)
    if (result.length >= MAX_FACTS) break
  }
  return result
}

export function buildMemoryPrompt({ botName, userName, current, exchanges }) {
  return [
    'Tu es ' + botName + '. Tu tiens un carnet de souvenirs durables sur ' + userName + ', pour mieux discuter avec cette personne.',
    SAFETY,
    '',
    'Mets à jour la liste de souvenirs d’après les derniers échanges, où la personne s’adresse à toi :',
    '- ne garde que des faits durables que la personne a donnés elle-même sur elle : goûts, projets, matériel, habitudes, façon dont elle veut être appelée, plaisanteries récurrentes avec toi ;',
    '- jamais d’informations sensibles (santé, religion, opinions politiques, orientation, situation financière, âge exact, adresse, téléphone, e-mail, identifiants) ni quoi que ce soit sur des tiers ;',
    '- supprime ce qui est dépassé ou contredit, fusionne les doublons ;',
    '- chaque souvenir est une phrase courte (' + MAX_FACT_LENGTH + ' caractères maximum) au présent, par exemple « aime le café noir » ;',
    '- ' + MAX_FACTS + ' souvenirs au maximum. S’il n’y a rien de durable à retenir, renvoie la liste actuelle inchangée.',
    '',
    'Retourne uniquement un objet JSON : {"souvenirs":["...","..."]}',
    '',
    JSON.stringify({ souvenirsActuels: current, echanges: exchanges }),
  ].join('\n')
}

export function parseMemory(raw) {
  if (typeof raw !== 'string') return null
  const cleaned = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const data = JSON.parse(cleaned.slice(start, end + 1))
    return Array.isArray(data.souvenirs) ? sanitizeFacts(data.souvenirs) : null
  } catch {
    return null
  }
}

export function createMemory({
  settings, assist, db, now = Date.now, store = createMemoryStore(db, now, db.botId ?? 'main'), log = () => {},
  timings = {},
}) {
  const idleMs = timings.idleMs ?? 10 * 60_000
  const minTurns = timings.minTurns ?? 3
  const buffers = new Map()
  const inflight = new Set()
  let purgeTimer = null

  const enabled = () => settings.get('memory_enabled')
  const botName = () => settings.get('bot_name').trim() || 'Bot'

  function allowed(guildId, userId) {
    if (!enabled()) return false
    const consent = store.consent(guildId, userId)?.status
    return settings.get('memory_consent') === 'opt-in' ? consent === 'on' : consent !== 'off'
  }

  function run(key) {
    const job = extract(key).catch(() => log('memory', 'error', 'Mise à jour des souvenirs impossible.')).finally(() => inflight.delete(job))
    inflight.add(job)
    return job
  }

  async function extract(key) {
    const buffer = buffers.get(key)
    if (!buffer) return
    clearTimeout(buffer.timer)
    buffers.delete(key)
    const { guildId, userId, userName, turns, channel } = buffer
    if (!turns.length || !allowed(guildId, userId) || !assist.available) return
    const current = store.facts(guildId, userId).map((row) => row.fact)
    const raw = await assist.generateText(buildMemoryPrompt({ botName: botName(), userName, current, exchanges: turns }), 'Memory').catch(() => null)
    const facts = parseMemory(raw)
    if (!facts || !allowed(guildId, userId)) return
    const before = new Set(current.map((fact) => fact.toLowerCase()))
    const added = facts.filter((fact) => !before.has(fact.toLowerCase())).length
    store.touch(guildId, userId, userName)
    store.replaceFacts(guildId, userId, facts)
    if (added) db.log('memory', 'info', added + ' souvenir' + (added > 1 ? 's' : '') + ' ajouté' + (added > 1 ? 's' : '') + ' (aucun contenu consigné).')
    const consent = store.consent(guildId, userId)
    if (added && settings.get('memory_consent') === 'opt-out' && consent && !consent.notified && channel?.send) {
      store.markNotified(guildId, userId)
      await channel.send({
        content: '<@' + userId + '> Au fait, je retiens quelques infos durables que tu me donnes pour mieux discuter avec toi. `/memoire voir` pour les lire, `/memoire desactiver` pour tout effacer et me dire d’arrêter.',
        allowedMentions: { users: [userId] },
      }).catch(() => {})
    }
  }

  function factsFor(guildId, userId) {
    if (!allowed(guildId, userId)) return []
    return store.facts(guildId, userId).slice(-USED_IN_PROMPT).map((row) => row.fact)
  }

  function note({ guildId, userId, userName, user, bot, channel }) {
    if (!allowed(guildId, userId)) return
    const key = guildId + ':' + userId
    const buffer = buffers.get(key) ?? { guildId, userId, userName, turns: [], channel }
    buffer.userName = userName
    buffer.channel = channel
    buffer.turns.push({ personne: String(user ?? '').slice(0, 400), toi: String(bot ?? '').slice(0, 400) })
    buffer.turns = buffer.turns.slice(-8)
    clearTimeout(buffer.timer)
    buffers.set(key, buffer)
    if (buffer.turns.length >= minTurns) void run(key)
    else {
      buffer.timer = setTimeout(() => void run(key), idleMs)
      buffer.timer.unref?.()
    }
  }

  const reply = (interaction, content) => interaction.reply({ content, flags: EPHEMERAL })

  async function handleCommand(interaction) {
    if (!enabled()) return reply(interaction, 'La mémoire à long terme est désactivée sur ce serveur.')
    const guildId = interaction.guildId
    const userId = interaction.user.id
    const userName = interaction.member?.displayName ?? interaction.user.username
    const optIn = settings.get('memory_consent') === 'opt-in'
    const sub = interaction.options.getSubcommand()

    if (sub === 'activer') {
      store.setConsent(guildId, userId, userName, 'on')
      return reply(interaction, 'C’est noté : je retiendrai quelques infos durables que tu me donnes en discutant avec moi. `/memoire voir` pour les lire, `/memoire retirer` pour en supprimer une, `/memoire desactiver` pour tout effacer.')
    }
    if (sub === 'desactiver') {
      store.setConsent(guildId, userId, userName, 'off')
      const erased = store.clear(guildId, userId)
      buffers.delete(guildId + ':' + userId)
      return reply(interaction, 'Je ne retiens plus rien sur toi' + (erased ? ' et j’ai effacé ' + erased + ' souvenir' + (erased > 1 ? 's' : '') : '') + '.' + (optIn ? '' : ' Tu peux me réautoriser avec `/memoire activer`.'))
    }
    if (sub === 'retirer') {
      const facts = store.facts(guildId, userId)
      const target = facts[interaction.options.getInteger('numero', true) - 1]
      if (!target) return reply(interaction, 'Je ne trouve pas ce numéro. `/memoire voir` affiche la liste.')
      store.removeFact(guildId, userId, target.id)
      return reply(interaction, 'Oublié : « ' + target.fact + ' ».')
    }
    const facts = store.facts(guildId, userId)
    const status = allowed(guildId, userId)
      ? 'La mémoire est **active** pour toi.'
      : optIn ? 'La mémoire est **inactive** pour toi : `/memoire activer` pour l’autoriser.' : 'La mémoire est **désactivée** pour toi : `/memoire activer` pour la réautoriser.'
    return reply(interaction, status + '\n' + (facts.length
      ? facts.map((row, index) => (index + 1) + '. ' + row.fact).join('\n')
      : 'Je ne retiens aucun souvenir sur toi pour le moment.'))
  }

  return {
    store, enabled, allowed, factsFor, note,
    async flush() {
      for (const key of [...buffers.keys()]) run(key)
      await Promise.all([...inflight])
    },
    purge: () => store.purgeOlderThan(settings.get('memory_retention_days')),
    totals: () => ({ ...store.totals(), ...(store.consents() ?? {}) }),
    members: () => store.members(),
    forget(guildId, userId) {
      buffers.delete(guildId + ':' + userId)
      return store.clear(guildId, userId)
    },

    hook: {
      commands() {
        if (!enabled()) return []
        return [{
          name: 'memoire', description: 'Gère ce que le bot retient sur toi.', dm_permission: false,
          options: [
            { type: 1, name: 'voir', description: 'Affiche ce que je retiens sur toi.' },
            { type: 1, name: 'activer', description: 'M’autorise à retenir des infos durables sur toi.' },
            { type: 1, name: 'desactiver', description: 'Efface tout et m’interdit de retenir quoi que ce soit.' },
            { type: 1, name: 'retirer', description: 'Oublie un souvenir précis.', options: [{ type: 4, name: 'numero', description: 'Numéro dans la liste', required: true, min_value: 1 }] },
          ],
        }]
      },

      onReady() {
        clearInterval(purgeTimer)
        purgeTimer = setInterval(() => {
          try { store.purgeOlderThan(settings.get('memory_retention_days')) } catch { log('memory', 'error', 'Purge des souvenirs impossible.') }
        }, DAY / 4)
        purgeTimer.unref?.()
      },

      async onInteraction(interaction) {
        if (!interaction.isChatInputCommand?.() || interaction.commandName !== 'memoire' || !interaction.inGuild?.()) return false
        await handleCommand(interaction)
        return true
      },
    },

    stop() {
      clearInterval(purgeTimer)
      for (const buffer of buffers.values()) clearTimeout(buffer.timer)
    },
  }
}
