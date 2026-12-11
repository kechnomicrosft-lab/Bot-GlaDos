const LEVELS = {
  1: { ambient: 0.03, share: 0.05, gap: 120_000 },
  2: { ambient: 0.07, share: 0.09, gap: 75_000 },
  3: { ambient: 0.13, share: 0.14, gap: 45_000 },
  4: { ambient: 0.22, share: 0.2, gap: 25_000 },
  5: { ambient: 0.34, share: 0.28, gap: 12_000 },
}

const FOLLOW_WINDOW = 300_000
const OUTCOME_WINDOW = 90_000
const BURST_WINDOW = 10_000
const SILENCE_AFTER_IGNORED = 20 * 60_000
const LOG_SIZE = 40

const closer = /^(?:(?:ok(?:ay)?|oui|non|lol|mdr|ptdr|xd|ah|oh|haha+|hihi|merci|d['’]accord|dac|top|cool|nice|gg|ouais|yep|nop|bah|bon|hmm+)[\s,.!?…]*){1,3}$/iu
const emojiOnly = /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\s\u200d\ufe0f]+$/u
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function nameMatchers(names) {
  const alternatives = names.map((name) => name?.trim()).filter(Boolean).map(escape).join('|')
  if (!alternatives) return { vocative: () => false, named: () => false }
  const edge = '(?<![\\p{L}\\p{N}_])(?:' + alternatives + ')(?![\\p{L}\\p{N}_])'
  const anywhere = new RegExp(edge, 'iu')
  const atStart = new RegExp('^(?:(?:hey|hé|he|dis|ok|oh|yo|salut|bonjour|coucou)[\\s,]+)?' + edge + '\\s*[,!:?]', 'iu')
  const atEnd = new RegExp('[\\s,]' + edge + '[\\s.!?…]*$', 'iu')
  return {
    named: (text) => anywhere.test(text),
    vocative: (text) => atStart.test(text.trim()) || atEnd.test(text.trim()),
  }
}

export function createPresence({
  level = 3, names = [], now = Date.now, random = Math.random,
} = {}) {
  const config = () => LEVELS[clamp(Math.round(typeof level === 'function' ? level() : level), 1, 5)] ?? LEVELS[3]
  const L = {
    get ambient() { return config().ambient },
    get share() { return config().share },
    get gap() { return config().gap },
  }
  let matchKey = null
  let matchCache = null
  const matcher = () => {
    const list = typeof names === 'function' ? names() : names
    const key = list.join('|')
    if (key !== matchKey) {
      matchKey = key
      matchCache = nameMatchers(list)
    }
    return matchCache
  }
  const match = { named: (text) => matcher().named(text), vocative: (text) => matcher().vocative(text) }
  const channels = new Map()

  function channel(id) {
    let state = channels.get(id)
    if (!state) {
      state = {
        log: [], pending: [], lastSelf: null, lastReact: 0, outcome: null,
        ignored: 0, participants: new Map(), energy: 1, target: null,
      }
      channels.set(id, state)
      if (channels.size > 256) channels.delete(channels.keys().next().value)
    }
    return state
  }

  function expireOutcome(state, t) {
    if (state.outcome && t - state.outcome.at > OUTCOME_WINDOW) {
      state.ignored += 1
      state.outcome = null
    }
  }

  function recordSelf(state, entry) {
    const previous = state.lastSelf
    const sameBurst = previous && entry.at - previous.at < BURST_WINDOW
    const toAuthorId = entry.toAuthorId ?? state.target ?? previous?.toAuthorId ?? null
    entry.toAuthorId = toAuthorId
    state.lastSelf = { at: entry.at, toAuthorId }
    if (toAuthorId) {
      const known = state.participants.get(toAuthorId)
      const turns = !known || entry.at - known.at > FOLLOW_WINDOW ? 1 : sameBurst ? known.turns : known.turns + 1
      state.participants.delete(toAuthorId)
      state.participants.set(toAuthorId, { at: entry.at, turns })
      if (state.participants.size > 12) state.participants.delete(state.participants.keys().next().value)
    }
    if (!sameBurst) state.outcome = { at: entry.at, toAuthorId, humans: 0 }
  }

  function updateOutcome(state, entry) {
    const outcome = state.outcome
    if (!outcome) return
    const engaged = entry.mentionsSelf || entry.replyToSelf || entry.authorId === outcome.toAuthorId || match.named(entry.text)
    if (engaged) {
      state.ignored = 0
      state.outcome = null
      return
    }
    outcome.humans += 1
    if (outcome.humans >= 4 || entry.at - outcome.at > OUTCOME_WINDOW) {
      state.ignored += 1
      state.outcome = null
    }
  }

  function classify(state, entry) {
    if (entry.mentionsSelf || entry.replyToSelf || match.vocative(entry.text)) return 'direct'
    const participant = state.participants.get(entry.authorId)
    if (participant && entry.at - participant.at <= FOLLOW_WINDOW && !entry.directedAtOthers) {
      const between = state.log.filter((other) => !other.isSelf && other.at > participant.at && other.authorId !== entry.authorId).length
      if (between <= 6) return 'followup'
    }
    return 'ambient'
  }

  function humansOnly(state) {
    return state.log.filter((entry) => !entry.isSelf)
  }

  function share(state) {
    const recent = state.log.slice(-20)
    if (!recent.length) return 0
    let bursts = 0
    let previous = null
    for (const entry of recent) {
      if (entry.isSelf && !(previous?.isSelf && entry.at - previous.at < BURST_WINDOW)) bursts += 1
      previous = entry
    }
    return bursts / recent.length
  }

  function exchangeBetweenOthers(state) {
    const recent = humansOnly(state).slice(-6)
    const authors = new Set(recent.map((entry) => entry.authorId))
    const directed = recent.filter((entry) => entry.directedAtOthers).length
    return (recent.length >= 4 && authors.size === 2) || (authors.size >= 2 && directed >= 2)
  }

  function unanswered(events, question) {
    const after = events.slice(events.indexOf(question) + 1)
    return !after.some((entry) => entry.authorId !== question.authorId)
  }

  function decideFollowup(state, events, trigger, t) {
    const participant = state.participants.get(trigger.authorId)
    const reasons = ['conversation en cours avec cette personne']
    const hints = []
    const seconds = (t - participant.at) / 1000
    const windowSeconds = FOLLOW_WINDOW / 1000
    let p = seconds <= 90 ? 0.97 : 0.97 - ((seconds - 90) / (windowSeconds - 90)) * 0.42
    if (participant.turns >= 8) p *= Math.max(0.5, 0.88 ** (participant.turns - 7))
    const between = humansOnly(state).filter((entry) => entry.at > participant.at && entry.authorId !== trigger.authorId).length
    if (between) {
      p *= between === 1 ? 0.8 : between === 2 ? 0.6 : 0.4
      reasons.push('d’autres personnes ont parlé entre-temps')
    }
    if (trigger.closer) {
      p *= 0.3
      hints.push('le message ressemble à une clôture (merci, ok, lol) : une simple réaction ou le silence suffit')
    } else if (trigger.question) {
      p = Math.max(p, 0.95)
    }
    return { mode: 'followup', probability: clamp(p, 0, 0.99), trigger, hints, reasons }
  }
  function decideAmbient(state, events, trigger, t) {
    const reasons = []
    const hints = []
    let p = L.ambient

    const named = events.findLast((entry) => entry.named)
    if (named) {
      p = Math.max(p * 3, 0.45)
      hints.push('on parle de toi sans s’adresser à toi')
      reasons.push('nom cité')
    }
    const question = events.findLast((entry) => entry.question && !entry.directedAtOthers && unanswered(events, entry))
    if (question) {
      p *= 2.4
      hints.push('une question ouverte est restée sans réponse')
      reasons.push('question sans réponse')
    }
    if (trigger.directedAtOthers) {
      p *= 0.15
      reasons.push('message adressé à quelqu’un d’autre')
    }
    if (exchangeBetweenOthers(state)) {
      p *= 0.25
      hints.push('deux personnes discutent entre elles : ne t’en mêle pas sans raison')
      reasons.push('échange entre humains')
    }
    const lastMinute = humansOnly(state).filter((entry) => t - entry.at <= 60_000).length
    if (lastMinute >= 8) {
      p *= 0.4
      reasons.push('salon très actif')
    } else if (lastMinute <= 1 && !named) {
      p *= 1.15
    }
    const ratio = share(state)
    if (ratio > L.share) {
      p *= 0.15
      reasons.push('trop de messages récents du bot')
    } else {
      p *= 1 - 0.6 * (ratio / L.share)
    }
    if (state.lastSelf && t - state.lastSelf.at < L.gap) {
      p *= 0.3
      reasons.push('a parlé il y a peu')
    }
    if (t - state.lastReact < 20_000) p *= 0.3
    if (state.ignored > 0) {
      p *= 0.5 ** state.ignored
      reasons.push('derniers messages restés sans écho')
    }
    if (state.ignored >= 3 && state.lastSelf && t - state.lastSelf.at < SILENCE_AFTER_IGNORED) {
      p = 0
      reasons.push('a compris le message')
    }
    if (events.some((entry) => entry.hasMedia)) p *= 1.3
    if (trigger.closer) p *= 0.5
    p = clamp(p * state.energy, 0, 0.85)
    return { mode: 'ambient', probability: p, trigger, hints, reasons }
  }

  return {
    get level() { return config() },

    record(event) {
      const state = channel(event.channelId)
      if (state.log.some((entry) => entry.id === event.id)) return null
      const text = (event.text ?? '').slice(0, 400)
      const entry = {
        ...event,
        text,
        at: event.at ?? now(),
        directedAtOthers: Boolean(event.mentionsOthers || event.replyToOther),
        question: !event.isSelf && /\?\s*$|\?[\s"»)]*$/u.test(text.trim()),
        closer: !event.isSelf && (closer.test(text.trim()) || (text.trim() !== '' && emojiOnly.test(text.trim()))),
        named: !event.isSelf && match.named(text),
      }
      state.log.push(entry)
      if (state.log.length > LOG_SIZE) state.log.shift()
      if (entry.isSelf) {
        recordSelf(state, entry)
        return { trigger: 'self', entry }
      }
      expireOutcome(state, entry.at)
      updateOutcome(state, entry)
      entry.trigger = classify(state, entry)
      state.pending.push(entry)
      return { trigger: entry.trigger, entry }
    },

    engaged(channelId) {
      const state = channel(channelId)
      state.ignored = 0
      state.outcome = null
    },

    target(channelId, authorId) {
      channel(channelId).target = authorId
    },

    noteReaction(channelId) {
      channel(channelId).lastReact = now()
    },

    evaluate(channelId) {
      const state = channel(channelId)
      const t = now()
      expireOutcome(state, t)
      const events = state.pending.splice(0)
      state.energy = clamp(state.energy + (random() - 0.5) * 0.25, 0.65, 1.35)
      const skip = (reason) => ({ speak: false, mode: 'none', probability: 0, trigger: null, hints: [], reasons: [reason] })
      if (!events.length) return skip('rien de nouveau')

      const direct = events.findLast((entry) => entry.trigger === 'direct')
      if (direct) return { speak: true, mode: 'direct', probability: 1, trigger: direct, hints: [], reasons: ['sollicité directement'] }

      const follow = events.findLast((entry) => entry.trigger === 'followup')
      const decision = follow
        ? decideFollowup(state, events, follow, t)
        : decideAmbient(state, events, events.at(-1), t)
      const roll = random()
      const certain = decision.mode === 'followup' && decision.probability >= 0.9
      return { ...decision, roll, speak: certain || roll < decision.probability }
    },

    lastEventId(channelId) {
      return channel(channelId).log.at(-1)?.id
    },

    humansSince(channelId, id) {
      const log = channel(channelId).log
      const index = log.findIndex((entry) => entry.id === id)
      return (index < 0 ? [] : log.slice(index + 1)).filter((entry) => !entry.isSelf)
    },

    transcript(channelId, limit = 14) {
      const t = now()
      return channel(channelId).log.slice(-limit).map((entry) => ({
        speaker: entry.authorName,
        isYou: Boolean(entry.isSelf),
        text: entry.text + (entry.hasMedia ? ' [image jointe]' : ''),
        secondsAgo: Math.max(0, Math.round((t - entry.at) / 1000)),
        ...(entry.replyToName ? { replyingTo: entry.replyToName } : {}),
      }))
    },

    style(channelId) {
      const recent = humansOnly(channel(channelId)).slice(-12).filter((entry) => entry.text)
      if (!recent.length) return { typicalLength: 60, lowercase: false, emojis: false }
      const mean = recent.reduce((sum, entry) => sum + entry.text.length, 0) / recent.length
      const lower = recent.filter((entry) => entry.text === entry.text.toLowerCase()).length / recent.length
      const emoji = recent.filter((entry) => /\p{Extended_Pictographic}|<a?:\w+:\d+>/u.test(entry.text)).length / recent.length
      return { typicalLength: Math.round(mean), lowercase: lower > 0.6, emojis: emoji > 0.25 }
    },
  }
}
