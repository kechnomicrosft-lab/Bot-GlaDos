import { setTimeout as delay } from 'node:timers/promises'
import { cleanMessages, jitter, readingDelay, typingDelay } from './humanize.mjs'

const MAX_WAIT = 25_000
const transient = /^(?:Http5\d\d|TimeoutError|AbortError)$/
const imageError = /^(InvalidDiscordImage(?:Url)?|UnsupportedDiscordImage|DiscordImageTooLarge)$/

export function createHumanChat({
  client, options, assist, presence, withImages, botName, memory = null, coordination = null,
  random = Math.random, sleep = (ms) => delay(ms),
}) {
  const timers = new Map()
  const busy = new Set()
  const humanDelays = () => options.human_delays !== false
  const debug = () => options.debug_presence === true
  const name = () => (typeof botName === 'function' ? botName() : botName)
  const wait = (ms) => (humanDelays() && ms > 0 ? sleep(ms) : Promise.resolve())

  function toEvent(message) {
    const selfId = client.user.id
    const replied = message.mentions.repliedUser
    const replyToSelf = replied?.id === selfId
    return {
      id: message.id,
      channelId: message.channelId,
      authorId: message.author.id,
      authorName: message.member?.displayName ?? message.author.displayName,
      text: message.cleanContent ?? message.content ?? '',
      at: message.createdTimestamp,
      isSelf: message.author.id === selfId,
      mentionsSelf: message.mentions.users.has(selfId),
      mentionsOthers: message.mentions.users.filter((user) => user.id !== selfId).size,
      replyToSelf,
      replyToOther: Boolean(replied) && !replyToSelf,
      replyToName: replied?.displayName,
      hasMedia: message.attachments.size > 0,
      ref: message,
    }
  }

  function schedule(channelId, trigger) {
    const slot = timers.get(channelId)
    if (slot?.direct && trigger !== 'direct') return
    const now = Date.now()
    const base = trigger === 'direct' ? jitter(1500, 3500, random)
      : trigger === 'followup' ? jitter(2500, 5500, random)
        : jitter(4000, 9000, random)
    let due = now + (humanDelays() ? base : 0)
    if (slot) {
      if (slot.direct) due = Math.min(due, slot.due)
      due = Math.min(due, slot.firstAt + MAX_WAIT)
      clearTimeout(slot.handle)
    }
    const next = { due, firstAt: slot?.firstAt ?? now, direct: trigger === 'direct' || Boolean(slot?.direct) }
    next.handle = setTimeout(() => fire(channelId, next), Math.max(0, due - now))
    timers.set(channelId, next)
  }

  function fire(channelId, slot) {
    timers.delete(channelId)
    if (busy.has(channelId)) {
      const retry = { due: Date.now() + 2000, firstAt: Date.now(), direct: slot.direct }
      retry.handle = setTimeout(() => fire(channelId, retry), 2000)
      timers.set(channelId, retry)
      return
    }
    void run(channelId).catch(() => console.error('Conversation humaine : échec inattendu.'))
  }

  async function run(channelId) {
    const decision = presence.evaluate(channelId)
    if (debug()) {
      console.log('Présence : ' + decision.mode + ' p=' + decision.probability.toFixed(2) +
        (decision.speak ? ' → parle' : ' → silence') + ' (' + decision.reasons.join(', ') + ')')
    }
    if (!decision.speak) return
    if (decision.mode === 'ambient' && coordination?.siblingRecent(channelId)) return

    busy.add(channelId)
    const { trigger, mode } = decision
    const message = trigger.ref
    const channel = message.channel
    const startedAt = Date.now()
    const marker = presence.lastEventId(channelId)
    let typingTimer = null
    const typing = () => void channel.sendTyping().catch(() => {})
    const startTyping = () => {
      if (typingTimer || options.show_typing === false) return
      typing()
      typingTimer = setInterval(typing, 8000)
    }
    const interrupted = () => {
      const since = presence.humansSince(channelId, marker)
      if (mode === 'ambient') return since.some((entry) => entry.authorId !== trigger.authorId) || since.length >= 2
      if (mode === 'followup') return since.length >= 3
      return false
    }

    try {
      if (mode === 'direct') startTyping()
      const payload = {
        mode,
        hints: decision.hints,
        transcript: presence.transcript(channelId),
        trigger: { speaker: trigger.authorName, text: trigger.text, hasImage: trigger.hasMedia },
        style: presence.style(channelId),
        channelId,
        memories: memory?.factsFor(message.guildId, trigger.authorId) ?? [],
      }
      const ask = (attachments) => assist.converse({ ...payload, attachments })
      const attempt = () => withImages(options.analyze_images === false ? new Map() : message.attachments, ask)
        .catch((error) => {
          if (imageError.test(error?.message)) return ask([])
          throw error
        })
      const result = await attempt().catch(async (error) => {
        if (mode === 'ambient' || !transient.test(error?.code ?? error?.name ?? '')) throw error
        await wait(1500)
        return attempt()
      })
      if (!result || interrupted()) return

      const elapsed = Date.now() - startedAt
      if (result.action === 'react') {
        await wait(readingDelay(trigger.text, random) - elapsed)
        if (interrupted()) return
        await message.react(result.emoji)
        presence.noteReaction(channelId)
        return
      }

      const messages = cleanMessages(result.messages, { botName: name() })
      if (!messages.length) return
      presence.target(channelId, trigger.authorId)
      for (const [index, text] of messages.entries()) {
        if (index === 0) await wait(readingDelay(trigger.text, random) - elapsed)
        startTyping()
        await wait(typingDelay(text, random))
        if (index === 0 && interrupted()) return
        const crowded = presence.humansSince(channelId, marker).length >= 2
        const posted = await (index === 0 && mode === 'direct' && crowded ? message.reply(text) : channel.send(text))
        presence.record(toEvent(posted))
      }
      coordination?.spoke(channelId)
      if (mode !== 'ambient') {
        memory?.note({ guildId: message.guildId, userId: trigger.authorId, userName: trigger.authorName, user: trigger.text, bot: messages.join(' '), channel })
      }
    } catch (error) {
      const code = typeof error?.code === 'string' && /^[A-Za-z0-9_]+$/.test(error.code) ? error.code : error?.name
      console.error('Conversation humaine (' + mode + ') : échec ' + (code || 'inconnu') + '.')
      if (mode === 'direct') await message.reply('Petit souci technique, réessaie dans un instant.').catch(() => {})
    } finally {
      if (typingTimer) clearInterval(typingTimer)
      busy.delete(channelId)
    }
  }

  return {
    handle(message) {
      if (message.system || (message.author.bot && message.author.id !== client.user.id)) return
      if (!message.cleanContent?.trim() && !message.attachments.size) return
      const result = presence.record(toEvent(message))
      if (!result || result.trigger === 'self') return
      schedule(message.channelId, result.trigger)
    },
    stop() {
      for (const slot of timers.values()) clearTimeout(slot.handle)
      timers.clear()
    },
  }
}
