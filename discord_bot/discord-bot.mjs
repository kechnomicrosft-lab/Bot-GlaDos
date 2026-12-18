import { ChannelType, Client, Events, GatewayIntentBits, Routes } from 'discord.js'
import { createHumanChat } from './human-chat.mjs'
import { createPresence } from './presence.mjs'
import { createTextContext } from './text-context.mjs'
import { createVoice } from './voice.mjs'

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const voiceJoinPhrase = /^(?:viens|rejoins(?:[- ]moi)?)(?:\s+(?:en|dans le))?\s+voc(?:al)?\s*[.!?…]*$/iu

export function commandNameFor(botName) {
  return botName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'chat'
}

export function wantsMessageContent(settings) {
  return settings.get('human_mode') || settings.get('natural_text_triggers') || settings.get('analyze_server_messages') ||
    settings.get('moderation_mode') !== 'off' || settings.get('scripts_enabled') || settings.get('trial_enabled')
}

export function createDiscordBot({ settings, assist, db, memory = null, coordination = null, botId = 'main', clientFactory = (intents) => new Client({ intents, allowedMentions: { parse: [], repliedUser: false } }) }) {
  const options = settings.view
  const botName = () => settings.get('bot_name').trim() || 'Bot'
  const hooks = []
  const voice = createVoice(assist, { group: botId })
  const presence = createPresence({ level: () => settings.get('presence_level'), names: () => [botName()] })
  const state = {
    state: 'idle', tag: null, startedAt: null, lastError: null,
    messageContentRequested: false, messageContentGranted: false, restartRequired: false,
  }
  let client = null
  let humanChat = null
  let commandName = 'chat'

  const log = (kind, level, message, data) => {
    const line = (botId === 'main' ? '' : '[' + botId + '] ') + '[' + kind + '] ' + message
    if (level === 'error') console.error(line)
    else console.log(line)
    db?.log(kind, level, message, data)
  }

  const isIgnored = (channelId, parentId) => {
    const ignored = settings.get('ignored_channel_ids').split(/[\s,]+/).filter(Boolean)
    return ignored.includes(channelId) || (parentId ? ignored.includes(parentId) : false)
  }

  const acceptsText = (channelId, parentId) => {
    if (isIgnored(channelId, parentId)) return false
    const allowed = settings.get('text_channel_ids').split(/[\s,]+/).filter(Boolean)
    return !allowed.length || allowed.includes(channelId) || allowed.includes(parentId)
  }

  settings.onChange((key) => {
    if (!client) return
    if (['human_mode', 'natural_text_triggers', 'analyze_server_messages', 'moderation_mode', 'scripts_enabled', 'trial_enabled'].includes(key)) {
      state.restartRequired = wantsMessageContent(settings) && !state.messageContentGranted
    }
    if (key === 'bot_name' || (key === 'discord_token' && ['online', 'connecting'].includes(state.state))) state.restartRequired = true
    if (['moderation_mode', 'moderation_appeals', 'scripts_enabled', 'memory_enabled', 'memory_consent'].includes(key) && client.isReady?.()) void registerCommands()
  })

  async function registerCommands() {
    if (!client?.isReady?.()) return
    try {
      await client.rest.put(Routes.applicationCommands(client.user.id), { body: commandList() })
      log('discord', 'info', 'Commandes enregistrées : ' + commandList().map((command) => '/' + command.name).join(', '))
    } catch {
      log('discord', 'error', 'Échec de l’enregistrement des commandes.')
    }
  }

  function commandList() {
    const name = botName()
    return [
      { name: 'ping', description: 'Vérifie que le bot répond.' },
      { name: commandName, description: 'Parle à ' + name + '.', options: [
        { type: 3, name: 'message', description: 'Ton message', required: true, max_length: 1600 },
      ] },
      { name: 'voc', description: 'Gère la discussion vocale.', options: [
        { type: 1, name: 'rejoindre', description: 'Invite ' + name + ' dans ton salon et active la transcription de ta voix.' },
        { type: 1, name: 'quitter', description: 'Termine ta session vocale.' },
      ] },
      ...hooks.flatMap((hook) => hook.commands?.() ?? []),
    ]
  }

  async function requestVoiceJoin(guild, userId, notify, edit) {
    const channel = guild.voiceStates.cache.get(userId)?.channel
    const unavailable = !settings.get('voice_enabled') ? 'Le vocal est désactivé dans les réglages.'
      : !assist.available || !assist.canTranscribe || !assist.canSpeak ? 'Configure l’IA, l’écoute et la parole dans les réglages du bot.'
        : voice.owner(guild.id) ? 'Une session vocale est déjà ouverte.'
          : channel?.type !== ChannelType.GuildVoice ? 'Rejoins un salon vocal et je te rejoindrai.'
            : null
    if (unavailable) {
      await notify(unavailable, true)
      return
    }

    await notify('Connexion au vocal. Seule ta voix sera transcrite par le fournisseur de transcription configuré.')
    try {
      await voice.join(channel, userId)
    } catch {
      log('voice', 'error', 'Impossible de rejoindre le salon vocal Discord.')
      await edit('Je n’ai pas pu rejoindre le vocal. Vérifie mes permissions et les journaux de l’app.')
      return
    }
    await edit('Je suis dans le vocal. Seule ta voix est transcrite par le fournisseur de transcription configuré. Utilise /voc quitter pour arrêter.')
  }

  function stripBotName(content, mention) {
    const name = escapeRegExp(botName())
    return content.replace(mention, '').trim().replace(new RegExp('^' + name + '[\\s,!:]+|[\\s,]+' + name + '[.!?…]*$', 'giu'), '').trim()
  }

  function tryVoiceJoin(message) {
    const mention = new RegExp('<@!?' + client.user.id + '>')
    const mentioned = mention.test(message.content)
    const request = stripBotName(message.content, mention)
    const addressed = mentioned || request !== message.content.replace(mention, '').trim()
    if (!addressed || !voiceJoinPhrase.test(request) || (message.reference && !mentioned) ||
        message.mentions.users.some((user) => user.id !== client.user.id)) return false
    let status
    void requestVoiceJoin(message.guild, message.author.id,
      async (content) => { status = await message.reply(content) },
      (content) => status.edit(content),
    ).catch(() => log('voice', 'error', 'Demande vocale Discord impossible.'))
    return true
  }

  function buildClient(withMessageContent) {
    return clientFactory([
      GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessageReactions,
      ...(withMessageContent ? [GatewayIntentBits.MessageContent] : []),
    ])
  }

  function wire() {
    const pendingMessages = new Set()
    const channelQueues = new Map()
    const context = createTextContext({
      minutes: options.context_minutes, entries: options.context_entries, timeZone: options.conversation_timezone,
    })
    humanChat = createHumanChat({
      client, options, assist, presence, botName, memory, coordination,
      withImages: (attachments, callback) => assist.withImages(attachments, callback),
    })

    client.once(Events.ClientReady, async (readyClient) => {
      state.state = 'online'
      state.tag = readyClient.user.tag
      state.applicationId = readyClient.user.id
      state.startedAt = Date.now()
      log('discord', 'info', 'Connecté à Discord en tant que ' + readyClient.user.tag + '.')
      await registerCommands()
      if (!assist.available) log('config', 'warn', 'Conversation inactive : configure un fournisseur d’IA dans les réglages.')
      for (const hook of hooks) await hook.onReady?.(client)
    })

    client.on(Events.MessageReactionAdd, (reaction, user) => {
      if (user.bot || reaction.message.author?.id !== client.user?.id) return
      presence.engaged(reaction.message.channelId)
    })

    client.on(Events.VoiceStateUpdate, (before, after) => voice.updateState(before, after, client.user.id))

    client.on(Events.MessageCreate, (message) => {
      if (isIgnored(message.channelId, message.channel?.parentId)) return
      const owned = hooks.some((hook) => hook.ownsChannel?.(message.channelId))
      for (const hook of hooks) {
        if (owned && !hook.ownsChannel?.(message.channelId)) continue
        try { hook.onMessage?.(message) } catch { log('hook', 'error', 'Un module a échoué sur un message.') }
      }
      if (owned || !message.guildId || message.webhookId || !assist.available || !acceptsText(message.channelId, message.channel?.parentId)) return
      if (options.human_mode) {
        if (!message.author.bot && tryVoiceJoin(message)) return
        humanChat.handle(message)
        return
      }
      if (message.author.bot) return
      if (!options.analyze_server_messages) {
        void processMessage(message).catch(() => log('discord', 'error', 'Traitement du message Discord impossible.'))
        return
      }
      const key = message.channelId
      const pending = channelQueues.get(key) ?? Promise.resolve()
      const next = pending.then(() => processMessage(message))
        .catch(() => log('discord', 'error', 'Traitement du message Discord impossible.'))
        .finally(() => {
          if (channelQueues.get(key) === next) channelQueues.delete(key)
        })
      channelQueues.set(key, next)
    })

    async function processMessage(message) {
      const name = botName()
      const mention = new RegExp('<@!?' + client.user.id + '>')
      const nameRegex = new RegExp('(?<![\\p{L}\\p{N}_])' + escapeRegExp(name) + '(?![\\p{L}\\p{N}_])', 'iu')
      const analyze = options.analyze_server_messages
      const readContent = analyze || options.natural_text_triggers
      const addressedByName = readContent && nameRegex.test(message.content)
      const mentioned = mention.test(message.content)
      const timestamp = message.createdTimestamp
      const userKey = 'user:' + message.channelId + ':' + message.author.id
      const channelKey = 'channel:' + message.channelId
      const exchange = context.history(userKey, timestamp)
      const exchangedIds = new Set(exchange.map((turn) => turn.id))
      const channel = analyze ? context.history(channelKey, timestamp).filter((turn) => !exchangedIds.has(turn.id)) : []
      const history = exchange.map((turn) => context.describe(turn, timestamp, message.author.id))
      const hasImage = message.attachments.some((attachment) => attachment.contentType?.startsWith('image/'))
      let direct = mentioned || (!analyze && addressedByName)
      let referenced
      if (!direct && readContent && message.reference?.messageId) {
        referenced = await message.fetchReference().catch(() => null)
        direct = referenced?.author.id === client.user.id
        if (!direct && !analyze) return
      }
      const voiceRequest = stripBotName(message.content, mention)
      if (readContent && voiceJoinPhrase.test(voiceRequest) &&
          (!message.reference || mentioned || referenced?.author.id === client.user.id) &&
          !message.mentions.users.some((user) => user.id !== client.user.id)) {
        let status
        await requestVoiceJoin(message.guild, message.author.id,
          async (content) => { status = await message.reply(content) },
          (content) => status.edit(content),
        )
        return
      }
      if (!analyze && !direct && (!options.natural_text_triggers || !history.length || message.mentions.users.size)) return
      if (!analyze && (pendingMessages.has(userKey) || pendingMessages.size >= 4)) return

      const text = message.content.replace(mention, '').trim()
      const input = text.slice(0, 1600)
      if (!analyze && !direct && !input && !message.attachments.size) return

      if (!analyze) pendingMessages.add(userKey)
      const showTyping = () => void message.channel.sendTyping().catch(() => {})
      const showWhileWaiting = direct || addressedByName || !analyze
      if (options.show_typing && showWhileWaiting) showTyping()
      const typing = options.show_typing && showWhileWaiting ? setInterval(showTyping, 8000) : null
      try {
        const imageOnly = options.analyze_images && hasImage && (!input || new RegExp('^' + escapeRegExp(name) + '[\\s,.!?:;…—-]*$', 'iu').test(input))
        const caption = analyze ? input || (hasImage ? '[image seule]' : '[message sans texte]')
          : imageOnly ? 'Regarde cette image. Décris ce que tu vois.' : input || name + ', tu es là ?'
        const prompt = !options.analyze_images && hasImage ? caption + ' [Une image est jointe. Son analyse est désactivée.]' : caption
        const speaker = { name: message.author.displayName, id: message.author.id }
        const turn = { id: message.id, role: 'user', text: prompt, speaker, timestamp, hasImage }
        const routing = {
          addressed: direct,
          mentionsBotByName: addressedByName,
          speaker: speaker.name,
          time: context.describe(turn, timestamp).time,
          timeZone: context.timeZone,
          repliedTo: referenced ? {
            role: referenced.author.id === client.user.id ? 'assistant' : 'user',
            speaker: referenced.author.displayName,
            text: referenced.content.slice(0, 1000),
            time: context.describe({ timestamp: referenced.createdTimestamp }, timestamp).time,
          } : undefined,
          channelHistory: channel.map((entry) => context.describe(entry, timestamp, message.author.id)),
        }
        if (analyze) context.remember(channelKey, timestamp, turn)

        const decision = await assist.withImages(options.analyze_images ? message.attachments : new Map(), async (images) => {
          if (analyze) return assist.respondInContext(prompt, history, images, routing, message.channelId)
          if (direct || (imageOnly && images.length)) return { text: await assist.reply(prompt, history, undefined, images, routing, message.channelId) }
          return assist.respondInContext(prompt, history, images, routing, message.channelId)
        })
        if (!decision) return

        const posted = decision.emoji ? await message.react(decision.emoji) : await message.reply(decision.text)
        const response = {
          id: decision.emoji ? 'reaction:' + message.id : posted.id,
          role: 'assistant', text: decision.text ?? decision.emoji,
          recipient: speaker, timestamp: posted.createdTimestamp ?? Date.now(),
        }
        context.remember(userKey, timestamp, turn, response)
        if (analyze) context.remember(channelKey, timestamp, response)
      } catch (error) {
        const code = typeof error?.code === 'string' && /^[A-Za-z0-9_]+$/.test(error.code) ? error.code : null
        const imageError = /^(InvalidDiscordImage(?:Url)?|UnsupportedDiscordImage|DiscordImageTooLarge)$/.test(error?.message)
        log('discord', 'error', 'Échec du traitement Discord (' + (hasImage ? 'image' : 'texte') + ') : ' + (code || (imageError ? error.message : error?.name) || 'inconnu'))
        if (options.analyze_images && hasImage && (direct || addressedByName || !analyze)) {
          await message.reply('Je n’ai pas pu analyser cette image. Le fichier ou le fournisseur IA a refusé le traitement.').catch(() => {})
        } else if (direct) {
          await message.reply('Un petit incident de laboratoire. Réessaie dans un instant.').catch(() => {})
        }
      } finally {
        clearInterval(typing)
        pendingMessages.delete(userKey)
      }
    }

    client.on(Events.InteractionCreate, async (interaction) => {
      for (const hook of hooks) {
        try {
          if (await hook.onInteraction?.(interaction)) return
        } catch {
          log('hook', 'error', 'Un module a échoué sur une interaction.')
          return
        }
      }
      if (!interaction.isChatInputCommand() || !interaction.inGuild()) return

      try {
        if (interaction.commandName === 'ping') {
          await interaction.reply('Pong !')
          return
        }

        if (interaction.commandName === commandName) {
          if (!acceptsText(interaction.channelId, interaction.channel?.parentId)) {
            await interaction.reply({ content: 'Ce salon est hors du périmètre de discussion.', ephemeral: true })
            return
          }
          if (!assist.available) {
            await interaction.reply({ content: 'Configure un fournisseur d’IA dans les réglages du bot.', ephemeral: true })
            return
          }
          await interaction.deferReply()
          const response = await assist.reply(interaction.options.getString('message', true), [], undefined, [], {}, interaction.channelId)
          await interaction.editReply(response)
          return
        }

        if (interaction.commandName !== 'voc') return
        if (interaction.options.getSubcommand() === 'quitter') {
          if (voice.owner(interaction.guildId) !== interaction.user.id) {
            await interaction.reply({ content: 'Tu n’as pas de session vocale ouverte.', ephemeral: true })
            return
          }
          voice.leave(interaction.guildId)
          await interaction.reply('Session terminée. Le laboratoire retrouve son calme.')
          return
        }

        await requestVoiceJoin(interaction.guild, interaction.user.id,
          (content, ephemeral = false) => interaction.reply({ content, ephemeral }),
          (content) => interaction.editReply(content),
        )
      } catch {
        log('discord', 'error', 'Échec de /' + interaction.commandName + '.')
        const content = 'Le test a échoué. Les journaux de l’app donneront la prochaine piste.'
        if (interaction.deferred || interaction.replied) await interaction.editReply(content).catch(() => {})
        else await interaction.reply({ content, ephemeral: true }).catch(() => {})
      }
    })

    client.on(Events.ShardReconnecting, () => log('discord', 'info', 'Reconnexion à Discord.'))
    client.on(Events.ShardResume, () => log('discord', 'info', 'Connexion à Discord rétablie.'))
    client.on(Events.Error, () => log('discord', 'error', 'Erreur de connexion Discord.'))
  }

  async function login(token, withMessageContent) {
    client = buildClient(withMessageContent)
    wire()
    state.messageContentRequested = withMessageContent
    state.messageContentGranted = withMessageContent
    await client.login(token)
  }

  return {
    state, presence,
    get client() { return client },

    use(hook) { hooks.push(hook) },
    registerCommands,

    async start() {
      const token = settings.get('discord_token')
      if (!token) {
        state.state = 'needs-token'
        log('config', 'warn', 'Renseigne le jeton du bot Discord dans les réglages.')
        return false
      }
      commandName = commandNameFor(botName())
      state.state = 'connecting'
      state.restartRequired = false
      state.lastError = null
      const wants = wantsMessageContent(settings)
      try {
        await login(token, wants)
      } catch (error) {
        if (wants && error?.code === 'DisallowedIntents') {
          log('discord', 'warn', 'L’intent Message Content est désactivé dans le portail Discord. Le bot démarre sans lire le contenu des messages.')
          client.destroy()
          try {
            await login(token, false)
            state.messageContentRequested = true
            state.messageContentGranted = false
            state.restartRequired = false
            state.lastError = 'message-content-disabled'
            return true
          } catch (second) {
            error = second
          }
        }
        state.state = 'error'
        state.lastError = 'login'
        log('discord', 'error', 'Connexion à Discord impossible. Vérifie le jeton et le réseau.')
        client?.destroy()
        return false
      }
      return true
    },

    stop() {
      humanChat?.stop()
      voice.leaveAll()
      client?.destroy()
      state.state = 'idle'
    },

    voiceSessions: () => voice.count?.() ?? 0,

    describeGuilds() {
      if (!client?.isReady()) return []
      return [...client.guilds.cache.values()].map((guild) => ({
        id: guild.id, name: guild.name, members: guild.memberCount,
        icon: guild.iconURL?.({ size: 64 }) ?? null,
        channels: [...guild.channels.cache.values()]
          .filter((channel) => channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
          .map((channel) => ({ id: channel.id, name: channel.name })),
        roles: [...guild.roles.cache.values()].filter((role) => role.name !== '@everyone').map((role) => ({ id: role.id, name: role.name })),
      }))
    },
  }
}
