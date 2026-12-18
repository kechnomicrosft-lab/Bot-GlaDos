import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } from 'discord.js'
import { buildProposalPrompt, buildTrialPrompt, parseProposal, parseTurn } from './prompts.mjs'
import { createTrialStore } from './store.mjs'

const BAN_WORDS = /\b(?:bans?|bann(?:i|is|ir|ie|ies|issez|issons|issement)|kick(?:er|ez)?|vir(?:e|er|ez)|exclu(?:re|ez|sion)|expuls(?:er|ez|ion))\b|[àa] la porte|\bdehors\b/iu
const EPHEMERAL = 64
const MAX_ACTIVE_PER_GUILD = 2
const ACCUSED_COOLDOWN_MS = 30 * 60_000
const MAX_BOT_TURNS = 15
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'accuse'

export function createTribunal({
  settings, assist, personalities, db, moderation, now = Date.now, store = createTrialStore(db, now, db.botId ?? 'main'), log = () => {}, timings = {},
}) {
  const debounceMs = timings.debounceMs ?? 8_000
  const speakGapMs = timings.speakGapMs ?? 30_000
  const tickMs = timings.tickMs ?? 15_000
  const accuserCooldownMs = timings.accuserCooldownMs ?? 10 * 60_000
  const active = new Map()
  const names = new Map()
  const accuserLast = new Map()
  const channelLast = new Map()
  let client = null
  let ticker = null
  let running = 0

  const botName = () => settings.get('bot_name').trim() || 'Bot'
  const persona = () => personalities.resolve().prompt
  const usePersona = () => settings.get('moderation_persona')
  const rules = () => settings.get('moderation_rules')
  const adminRoleIds = () => settings.get('trial_admin_role_ids').split(/[\s,]+/).filter(Boolean)
  const enabled = () => settings.get('trial_enabled') && moderation.mode() !== 'off' && assist.available

  function isAdmin(member) {
    if (!member) return false
    const permissions = member.permissions
    if (permissions?.has(PermissionFlagsBits.Administrator) || permissions?.has(PermissionFlagsBits.ModerateMembers)) return true
    return adminRoleIds().some((id) => member.roles?.cache?.has(id))
  }

  function remember(message) {
    const channelNames = names.get(message.channelId) ?? new Map()
    const name = message.member?.displayName ?? message.author.displayName ?? message.author.username
    if (name) channelNames.set(name.toLowerCase(), { id: message.author.id, name })
    if (channelNames.size > 60) channelNames.delete(channelNames.keys().next().value)
    names.set(message.channelId, channelNames)
    if (names.size > 300) names.delete(names.keys().next().value)
  }

  async function maybeOpen(message) {
    if (!enabled() || !message.guild || message.author.bot || message.webhookId || message.system) return
    const text = message.content ?? ''
    if (!text || !BAN_WORDS.test(text)) return
    const candidates = new Map()
    const add = (id, name) => { if (id && id !== message.author.id && id !== client?.user?.id) candidates.set(id, name) }
    for (const user of message.mentions?.users?.values?.() ?? []) if (!user.bot) add(user.id, user.displayName ?? user.username)
    const replied = message.mentions?.repliedUser
    if (replied && !replied.bot) add(replied.id, replied.displayName ?? replied.username)
    for (const entry of (names.get(message.channelId) ?? new Map()).values()) {
      if (entry.name.length >= 3 && new RegExp('(?<![\\p{L}\\p{N}_])' + escape(entry.name) + '(?![\\p{L}\\p{N}_])', 'iu').test(text)) add(entry.id, entry.name)
    }
    if (!candidates.size) return

    const t = now()
    if (t - (accuserLast.get(message.author.id) ?? 0) < accuserCooldownMs || t - (channelLast.get(message.channelId) ?? 0) < 20_000) return
    if (running >= 2) return
    channelLast.set(message.channelId, t)
    running++
    try {
      const raw = await assist.generateText(buildProposalPrompt({
        botName: botName(), persona: persona(), rules: rules(), usePersona: usePersona(), durationMinutes: settings.get('trial_duration_minutes'),
        message: { auteur: message.member?.displayName ?? message.author.displayName, texte: text.slice(0, 600) },
        context: [], candidates: [...candidates].map(([id, name]) => ({ id, nom: name })),
      }), 'Tribunal').catch(() => null)
      const proposal = parseProposal(raw)
      if (!proposal?.proposal || (proposal.joking && !settings.get('trial_include_jokes'))) return
      const targetId = candidates.has(proposal.targetId) ? proposal.targetId : (candidates.size === 1 ? [...candidates.keys()][0] : null)
      if (!targetId) return
      accuserLast.set(message.author.id, t)
      await openTrial({ message, targetId, proposal })
    } finally {
      running--
    }
  }

  async function openTrial({ message, targetId, proposal }) {
    const guild = message.guild
    const accused = await guild.members.fetch(targetId).catch(() => null)
    if (!accused || accused.user?.bot || moderation.isExempt(accused)) return
    const inGuild = [...active.values()].filter((state) => state.guildId === guild.id && state.status === 'open')
    if (inGuild.length >= MAX_ACTIVE_PER_GUILD || inGuild.some((state) => state.accusedId === targetId)) return
    if (store.recentForAccused(guild.id, targetId, ACCUSED_COOLDOWN_MS) > 0) return

    const accuserName = message.member?.displayName ?? message.author.displayName
    const accusedName = accused.displayName ?? accused.user?.username ?? targetId
    const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
    const adminRoles = adminRoleIds().filter((id) => guild.roles.cache.has(id))
    let channel
    try {
      channel = await guild.channels.create({
        name: 'proces-' + slug(accusedName), type: ChannelType.GuildText, parent: message.channel?.parentId ?? null,
        topic: ('Procès de ' + accusedName + ' · demandé par ' + accuserName + ' · ' + (proposal.reason || 'motif non précisé')).slice(0, 1000),
        reason: 'Procès ouvert par ' + botName(),
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: client.user.id, allow: [...allow, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.EmbedLinks] },
          { id: message.author.id, allow },
          { id: targetId, allow },
          ...adminRoles.map((id) => ({ id, allow: [...allow, PermissionFlagsBits.ManageMessages] })),
        ],
      })
    } catch {
      db.log('tribunal', 'warn', 'Impossible de créer le salon du procès : la permission « Gérer les salons » est probablement manquante.')
      return
    }

    const openedAt = now()
    const closesAt = openedAt + settings.get('trial_duration_minutes') * 60_000
    const id = store.add({
      guildId: guild.id, originChannelId: message.channelId, originMessageId: message.id, channelId: channel.id,
      accuserId: message.author.id, accuserName, accusedId: targetId, accusedName, reason: proposal.reason, openedAt, closesAt,
    })
    const state = {
      id, guildId: guild.id, channel, originChannelId: message.channelId, originMessageId: message.id,
      accuserId: message.author.id, accuserName, accusedId: targetId, accusedName, reason: proposal.reason,
      closesAt, status: 'open', messages: [], botTurns: 0, lastSpeak: 0, busy: false, dirty: false, timer: null,
    }
    active.set(channel.id, state)
    db.log('tribunal', 'info', 'Procès #' + id + ' ouvert.')

    const button = (verb, label, style) => new ButtonBuilder().setCustomId('trial:' + verb + ':' + id).setLabel(label).setStyle(style)
    state.openingMessage = await channel.send({
      content: '<@' + message.author.id + '> <@' + targetId + '>\n' + (proposal.opening || 'Un procès s’ouvre : ' + accusedName + ' est accusé(e). Vous pouvez chacun présenter votre version.'),
      allowedMentions: { users: [message.author.id, targetId] },
      components: [new ActionRowBuilder().addComponents(button('verdict', 'Prononcer le verdict', ButtonStyle.Primary), button('cancel', 'Annuler le procès', ButtonStyle.Secondary))],
    }).catch(() => null)
    await message.channel.send({
      content: (proposal.announcement || 'Un procès s’ouvre dans un salon privé.') + ' <#' + channel.id + '>',
      allowedMentions: { users: [message.author.id, targetId] },
    }).catch(() => {})
  }

  function transcript(state) {
    return state.messages.slice(-30).map((entry) => ({ qui: entry.name, role: entry.role, texte: entry.text }))
  }

  async function turn(state, { mustConclude = false } = {}) {
    if (state.status !== 'open' || state.busy) return
    state.busy = true
    state.dirty = false
    try {
      const minutesLeft = Math.max(1, Math.ceil((state.closesAt - now()) / 60_000))
      const raw = await assist.generateText(buildTrialPrompt({
        botName: botName(), persona: persona(), rules: rules(), usePersona: usePersona(), mustConclude,
        trial: { accuser: state.accuserName, accused: state.accusedName, reason: state.reason, minutesLeft, botTurns: state.botTurns },
        transcript: transcript(state),
      }), 'Tribunal').catch(() => null)
      const decision = parseTurn(raw)
      if (state.status !== 'open') return
      if (decision?.action === 'speak' && !mustConclude && state.botTurns < MAX_BOT_TURNS) {
        state.botTurns++
        state.lastSpeak = now()
        state.messages.push({ name: botName(), role: 'toi', text: decision.text })
        await state.channel.send({ content: decision.text, allowedMentions: { parse: [] } }).catch(() => {})
      } else if (decision?.action === 'verdict' || mustConclude) {
        await conclude(state, decision?.action === 'verdict' ? decision : null)
      }
    } finally {
      state.busy = false
      if (state.dirty && state.status === 'open') schedule(state)
    }
  }

  function schedule(state) {
    clearTimeout(state.timer)
    const wait = Math.max(debounceMs, state.lastSpeak + speakGapMs - now())
    state.timer = setTimeout(() => void turn(state).catch(() => log('tribunal', 'error', 'Tour de parole impossible.')), wait)
    state.timer.unref?.()
  }

  async function conclude(state, judgement) {
    if (state.status !== 'open') return
    state.status = 'judged'
    clearTimeout(state.timer)
    const delay = settings.get('trial_delete_delay_seconds') * 1000
    const verdict = judgement ?? {
      decision: 'acquit', severity: 'low', rule: 'Procès', reason: 'Verdict rendu sans délibération complète : acquittement faute de preuves.',
      summary: 'Le procès s’est achevé sans conclusion de l’IA.', verdict: 'Faute de preuves suffisantes, l’accusé est acquitté.',
    }
    let actionId = null
    let recordStatus = null
    const base = {
      guildId: state.guildId, channelId: state.originChannelId, messageId: state.originMessageId, userId: state.accusedId, userName: state.accusedName,
    }
    const reason = [verdict.reason, verdict.summary && 'Résumé du procès : ' + verdict.summary].filter(Boolean).join(' ')
    if (verdict.decision === 'acquit') {
      actionId = moderation.store.add({ ...base, action: 'warn', status: 'dismissed', source: 'trial', severity: verdict.severity, rule: 'Procès : acquittement', reason, verdict: verdict.verdict, excerpt: verdict.summary })
    } else {
      actionId = await moderation.proposeFor({ ...base, judgement: { action: verdict.decision, severity: verdict.severity, rule: verdict.rule, reason, verdict: verdict.verdict }, source: 'trial', excerpt: verdict.summary })
    }
    recordStatus = actionId ? moderation.store.get(actionId)?.status : null
    store.update(state.id, {
      status: 'judged', closed_at: now(), delete_at: now() + delay, action_id: actionId,
      outcome: verdict.decision === 'acquit' ? 'acquitté' : recordStatus === 'pending' ? 'sanction proposée' : recordStatus === 'applied' ? 'sanction appliquée' : 'sanction : ' + (recordStatus ?? 'aucune'),
    })
    const note = verdict.decision === 'acquit' ? '' : recordStatus === 'pending' ? '\n_(Le verdict est transmis aux modérateurs pour validation.)_'
      : recordStatus === 'failed' ? '\n_(La sanction n’a pas pu être appliquée : voir la page Modération.)_' : ''
    await state.channel.send({ content: (verdict.verdict || 'Le procès est terminé.') + note + '\n_Ce salon sera supprimé dans ' + Math.round(delay / 1000) + ' secondes._', allowedMentions: { parse: [] } }).catch(() => {})
    await state.openingMessage?.edit({ components: [] }).catch(() => {})
    if (verdict.decision === 'acquit' || recordStatus === 'pending') {
      const origin = client?.channels.cache.get(state.originChannelId)
      await origin?.send?.({
        content: verdict.decision === 'acquit' ? (verdict.verdict || 'Le procès est terminé : acquittement.') : 'Le procès de **' + state.accusedName + '** est terminé. Le verdict est transmis aux modérateurs.',
        allowedMentions: { parse: [] },
      }).catch(() => {})
    }
    db.log('tribunal', 'info', 'Procès #' + state.id + ' terminé : ' + verdict.decision + '.')
  }

  async function cancel(state, by) {
    if (state.status !== 'open') return
    state.status = 'cancelled'
    clearTimeout(state.timer)
    store.update(state.id, { status: 'cancelled', closed_at: now(), delete_at: now() + 10_000, outcome: 'annulé par ' + by })
    await state.channel.send({ content: 'Procès annulé par ' + by + '. Ce salon sera supprimé dans quelques secondes.', allowedMentions: { parse: [] } }).catch(() => {})
    await state.openingMessage?.edit({ components: [] }).catch(() => {})
    db.log('tribunal', 'info', 'Procès #' + state.id + ' annulé.')
  }

  async function removeChannel(row) {
    const guild = client?.guilds.cache.get(row.guild_id)
    const channel = guild?.channels.cache.get(row.channel_id) ?? await guild?.channels.fetch(row.channel_id).catch(() => null)
    await channel?.delete('Procès terminé').catch(() => log('tribunal', 'warn', 'Suppression du salon d’un procès impossible.'))
    store.update(row.id, { status: 'deleted' })
    active.delete(row.channel_id)
  }

  async function tick() {
    const t = now()
    for (const state of active.values()) {
      if (state.status === 'open' && t >= state.closesAt && !state.busy) await turn(state, { mustConclude: true })
    }
    for (const row of store.dueForDeletion(t)) await removeChannel(row)
  }

  function handleTrialMessage(message, state) {
    if (message.author.bot || state.status !== 'open') return
    const member = message.member
    const role = message.author.id === state.accusedId ? 'accusé' : message.author.id === state.accuserId ? 'accusateur' : isAdmin(member) ? 'admin' : 'autre'
    state.messages.push({ name: member?.displayName ?? message.author.displayName, role, text: String(message.content ?? '').slice(0, 600) })
    if (state.messages.length > 80) state.messages.shift()
    state.dirty = true
    if (!state.busy) schedule(state)
  }

  async function handleButton(interaction) {
    const [, verb, rawId] = interaction.customId.split(':')
    const state = [...active.values()].find((entry) => entry.id === Number(rawId))
    const allowed = isAdmin(interaction.member) || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) || interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)
    if (!state || state.status !== 'open') return interaction.reply({ content: 'Ce procès est terminé.', flags: EPHEMERAL })
    if (!allowed) return interaction.reply({ content: 'Seuls les administrateurs peuvent utiliser ce bouton.', flags: EPHEMERAL })
    await interaction.deferUpdate()
    if (verb === 'cancel') await cancel(state, interaction.user.username)
    else await turn(state, { mustConclude: true })
    return undefined
  }

  return {
    store,
    list: (limit) => store.list(limit),
    tick,
    ownsChannel: (channelId) => active.has(channelId),
    activeCount: () => [...active.values()].filter((state) => state.status === 'open').length,

    hook: {
      ownsChannel: (channelId) => active.has(channelId),

      async onReady(readyClient) {
        client = readyClient
        for (const row of store.open()) store.update(row.id, { status: 'interrupted', closed_at: now(), delete_at: now() + 1000, outcome: 'interrompu par un redémarrage' })
        clearInterval(ticker)
        ticker = setInterval(() => void tick().catch(() => log('tribunal', 'error', 'Suivi des procès impossible.')), tickMs)
        ticker.unref?.()
        await tick().catch(() => {})
      },

      onMessage(message) {
        const state = active.get(message.channelId)
        if (state) return handleTrialMessage(message, state)
        if (message.guild && !message.author.bot) remember(message)
        void maybeOpen(message).catch(() => log('tribunal', 'error', 'Analyse d’une proposition de ban impossible.'))
        return undefined
      },

      async onInteraction(interaction) {
        if (interaction.isButton?.() && interaction.customId?.startsWith('trial:')) { await handleButton(interaction); return true }
        return false
      },
    },

    stop() {
      clearInterval(ticker)
      for (const state of active.values()) clearTimeout(state.timer)
    },
  }
}
