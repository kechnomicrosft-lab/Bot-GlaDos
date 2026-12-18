import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from 'discord.js'
import { createFilters, FLAG_LABELS, HARD_FLAGS } from './filters.mjs'
import { decideAction, timeoutMinutes } from './policy.mjs'
import { buildAppealPrompt, buildJudgePrompt, buildReviewPrompt, parseAppeal, parseJudgement, parseReview } from './prompts.mjs'
import { createModerationStore } from './store.mjs'

export const REPORT_COMMAND = 'Signaler au modérateur IA'
const EPHEMERAL = 64
const HOUR = 3_600_000
const LABELS = { warn: 'Avertissement', timeout: 'Exclusion temporaire', kick: 'Expulsion', ban: 'Bannissement', unban: 'Déban', lift: 'Levée de sanction' }
const ICONS = { warn: '⚠️', timeout: '⏳', kick: '🚪', ban: '🔨', unban: '🕊️', lift: '✅' }

export function createModeration({
  settings, assist, personalities, db, now = Date.now, store = createModerationStore(db, now, db.botId ?? 'main'), filters = createFilters({ now }),
  log = () => {},
}) {
  let client = null
  let timer = null
  let running = 0
  const recent = new Map()
  const lastAnalysis = new Map()
  const reportCooldown = new Map()

  const mode = () => settings.get('moderation_mode')
  const botName = () => settings.get('bot_name').trim() || 'Bot'
  const persona = () => personalities.resolve().prompt
  const usePersona = () => settings.get('moderation_persona')
  const rules = () => settings.get('moderation_rules')
  const short = (text, max) => String(text ?? '').slice(0, max)

  function isExempt(member) {
    if (!member) return false
    if (member.user?.bot) return true
    if (member.id === member.guild?.ownerId) return true
    const permissions = member.permissions
    if (permissions?.has(PermissionFlagsBits.Administrator) || permissions?.has(PermissionFlagsBits.ModerateMembers) ||
        permissions?.has(PermissionFlagsBits.ManageMessages)) return true
    const exempt = settings.get('moderation_exempt_role_ids').split(/[\s,]+/).filter(Boolean)
    return exempt.some((id) => member.roles?.cache?.has(id))
  }

  const generate = (prompt, task) => assist.generateText(prompt, task)

  function defaultVerdict(record) {
    const who = record.action === 'kick' || record.action === 'ban' || record.action === 'unban' ? '**' + (record.user_name ?? record.user_id) + '**' : '<@' + record.user_id + '>'
    const rule = record.rule ? ' (' + record.rule + ')' : ''
    switch (record.action) {
      case 'warn': return ICONS.warn + ' ' + who + ' : avertissement' + rule + '.'
      case 'timeout': return ICONS.timeout + ' ' + who + ' est exclu temporairement (' + record.duration_minutes + ' min)' + rule + '.'
      case 'kick': return ICONS.kick + ' ' + who + ' a été expulsé' + rule + '.'
      case 'ban': return ICONS.ban + ' ' + who + ' a été banni' + rule + '.'
      case 'unban': return ICONS.unban + ' ' + who + ' peut de nouveau rejoindre le serveur.'
      default: return ICONS.lift + ' Sanction levée pour ' + who + '.'
    }
  }

  function permissionFor(action) {
    return action === 'ban' || action === 'unban' ? PermissionFlagsBits.BanMembers
      : action === 'kick' ? PermissionFlagsBits.KickMembers : PermissionFlagsBits.ModerateMembers
  }

  async function modChannel() {
    const id = settings.get('moderation_channel_id')
    if (!id || !client) return null
    return client.channels.cache.get(id) ?? await client.channels.fetch(id).catch(() => null)
  }

  function logText(record) {
    const lines = [
      '**Modération #' + record.id + '** · ' + ICONS[record.action] + ' ' + (LABELS[record.action] ?? record.action) + ' · **' + (record.user_name ?? record.user_id) + '** (<@' + record.user_id + '>)',
      'Statut : **' + { pending: 'à valider', applied: 'appliqué', dismissed: 'rejeté', reverted: 'annulé', failed: 'échec' }[record.status] + '**' +
        (record.severity ? ' · gravité ' + record.severity : '') + (record.duration_minutes ? ' · ' + record.duration_minutes + ' min' : '') +
        ' · source ' + record.source,
    ]
    if (record.rule) lines.push('Règle : ' + record.rule)
    if (record.reason) lines.push('Raison : ' + record.reason)
    if (record.flags?.length) lines.push('Signaux : ' + record.flags.map((flag) => FLAG_LABELS[flag] ?? flag).join(', '))
    if (record.excerpt) lines.push('> ' + record.excerpt.replace(/\n/g, ' ').slice(0, 300))
    if (record.message_id) lines.push('https://discord.com/channels/' + record.guild_id + '/' + record.channel_id + '/' + record.message_id)
    if (record.verdict) lines.push('Verdict : ' + record.verdict)
    if (record.error) lines.push('Erreur : ' + record.error)
    return lines.join('\n').slice(0, 1900)
  }

  function logComponents(record) {
    const button = (id, label, style) => new ButtonBuilder().setCustomId('mod:' + id + ':' + record.id).setLabel(label).setStyle(style)
    if (record.status === 'pending') {
      return [new ActionRowBuilder().addComponents(button('apply', 'Appliquer', ButtonStyle.Success), button('dismiss', 'Rejeter', ButtonStyle.Secondary))]
    }
    if (record.status === 'applied' && ['warn', 'timeout', 'ban', 'kick', 'unban', 'lift'].includes(record.action)) {
      return [new ActionRowBuilder().addComponents(button('revert', 'Annuler', ButtonStyle.Danger))]
    }
    return []
  }

  async function refreshLog(id) {
    const record = store.get(id)
    if (!record) return
    const channel = await modChannel()
    if (!channel) return
    const known = db.kv.get('modlog', String(id))
    const payload = { content: logText(record), components: logComponents(record), allowedMentions: { parse: [] } }
    try {
      if (known) {
        const existing = await channel.messages.fetch(known.messageId).catch(() => null)
        if (existing) { await existing.edit(payload); return }
      }
      const sent = await channel.send(payload)
      db.kv.set('modlog', String(id), { messageId: sent.id })
    } catch {
      log('moderation', 'warn', 'Impossible de publier dans le salon de modération.')
    }
  }

  async function execute(guild, record) {
    const reason = short('[Bot Host] ' + (record.rule || 'modération IA') + ' (#' + record.id + ')', 400)
    const member = await guild.members.fetch(record.user_id).catch(() => null)
    const dm = async (text) => { await member?.user?.send(text).catch(() => {}) }
    switch (record.action) {
      case 'warn':
        return
      case 'timeout':
        if (!member) throw new Error('Membre introuvable.')
        if (!member.moderatable) throw new Error('Je ne peux pas exclure ce membre (rôle plus élevé que le mien ou permissions manquantes).')
        await dm((record.verdict || defaultVerdict(record)) + (settings.get('moderation_appeals') ? '\nTu peux plaider ta cause avec /appel.' : ''))
        await member.timeout(record.duration_minutes * 60_000, reason)
        return
      case 'kick':
        if (!member) throw new Error('Membre introuvable.')
        if (!member.kickable) throw new Error('Je ne peux pas expulser ce membre.')
        await dm(record.verdict || defaultVerdict(record))
        await member.kick(reason)
        return
      case 'ban':
        if (member && !member.bannable) throw new Error('Je ne peux pas bannir ce membre.')
        await dm(record.verdict || defaultVerdict(record))
        await guild.members.ban(record.user_id, { reason })
        return
      case 'unban':
        await guild.members.unban(record.user_id, reason)
        return
      case 'lift': {
        const related = record.related_id ? store.get(record.related_id) : null
        if (related?.action === 'timeout') await member?.timeout(null, reason)
        return
      }
      default:
        throw new Error('Action inconnue.')
    }
  }

  async function publicAnnouncement(guild, record) {
    if (!['warn', 'timeout', 'kick', 'ban'].includes(record.action) || !record.channel_id) return
    const channel = guild.channels.cache.get(record.channel_id)
    if (!channel?.send) return
    const verdict = record.verdict
      ? (record.action === 'kick' || record.action === 'ban' ? '**' + (record.user_name ?? record.user_id) + '** — ' : '<@' + record.user_id + '> ') + record.verdict
      : defaultVerdict(record)
    await channel.send({ content: verdict.slice(0, 1900), allowedMentions: { users: [record.user_id] } }).catch(() => {})
  }

  async function apply(id, by) {
    const record = store.get(id)
    if (!record) return { ok: false, error: 'Décision introuvable.' }
    if (record.status !== 'pending') return { ok: false, error: 'Cette décision a déjà été traitée.' }
    const guild = client?.guilds.cache.get(record.guild_id)
    if (!guild) return { ok: false, error: 'Serveur indisponible.' }
    try {
      await execute(guild, record)
      store.setStatus(id, { status: 'applied', resolvedBy: by })
      if (record.related_id && (record.action === 'unban' || record.action === 'lift')) store.setStatus(record.related_id, { status: 'reverted', resolvedBy: by })
      if (record.message_id && settings.get('moderation_delete_messages') &&
          (['timeout', 'kick', 'ban'].includes(record.action) || (record.action === 'warn' && record.severity !== 'low'))) {
        await guild.channels.cache.get(record.channel_id)?.messages?.delete(record.message_id).catch(() => {})
      }
      await publicAnnouncement(guild, store.get(id))
      db.log('moderation', 'info', LABELS[record.action] + ' appliqué (#' + id + ', ' + by + ').')
      await refreshLog(id)
      return { ok: true }
    } catch (error) {
      store.setStatus(id, { status: 'failed', resolvedBy: by, error: short(error.message, 300) })
      db.log('moderation', 'error', 'Échec de ' + LABELS[record.action] + ' (#' + id + ').')
      await refreshLog(id)
      return { ok: false, error: error.message }
    }
  }

  async function dismiss(id, by) {
    const record = store.get(id)
    if (!record || record.status !== 'pending') return { ok: false, error: 'Cette décision a déjà été traitée.' }
    store.setStatus(id, { status: 'dismissed', resolvedBy: by })
    await refreshLog(id)
    return { ok: true }
  }

  async function revert(id, by) {
    const record = store.get(id)
    if (!record || record.status !== 'applied') return { ok: false, error: 'Seule une décision appliquée peut être annulée.' }
    const guild = client?.guilds.cache.get(record.guild_id)
    if (!guild) return { ok: false, error: 'Serveur indisponible.' }
    try {
      const reason = '[Bot Host] annulation de #' + id
      if (record.action === 'timeout') await (await guild.members.fetch(record.user_id).catch(() => null))?.timeout(null, reason)
      if (record.action === 'ban') await guild.members.unban(record.user_id, reason)
      if (record.action === 'unban') await guild.members.ban(record.user_id, { reason })
      store.setStatus(id, { status: 'reverted', resolvedBy: by })
      db.log('moderation', 'info', 'Décision #' + id + ' annulée (' + by + ').')
      await refreshLog(id)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error.message }
    }
  }

  async function submit(record) {
    const id = store.add({ ...record, status: 'pending' })
    if (mode() === 'auto') await apply(id, 'automatique')
    else await refreshLog(id)
    return id
  }

  function proposeFor({ guildId, channelId, messageId, userId, userName, judgement, flags = [], source, excerpt }) {
    const strikes = store.strikes(guildId, userId)
    const decision = decideAction({ proposed: judgement.action, severity: judgement.severity, strikes, maxAction: settings.get('moderation_max_action') })
    if (decision.action === 'none') return null
    const minutes = decision.action === 'timeout'
      ? timeoutMinutes({ base: settings.get('moderation_timeout_minutes'), strikes, severity: judgement.severity }) : null
    return submit({
      guildId, channelId, messageId, userId, userName,
      action: decision.action, source, severity: judgement.severity, rule: judgement.rule,
      reason: [judgement.reason, ...decision.reasons].filter(Boolean).join(' '),
      verdict: judgement.verdict, excerpt: short(excerpt, 300), flags, durationMinutes: minutes,
    })
  }

  function propose({ message, judgement, flags, source }) {
    return proposeFor({
      guildId: message.guild.id, channelId: message.channelId, messageId: message.id,
      userId: message.author.id, userName: message.member?.displayName ?? message.author.displayName,
      judgement, flags, source, excerpt: message.content,
    })
  }

  async function evaluate({ message, flags, source, reportedBy }) {
    const guildId = message.guild.id
    const userId = message.author.id
    const strikes = store.strikes(guildId, userId)
    let judgement = null
    let origin = source
    if (assist.available) {
      const raw = await generate(buildJudgePrompt({
        botName: botName(), persona: persona(), rules: rules(), usePersona: usePersona(),
        message: { auteur: message.member?.displayName ?? message.author.displayName, texte: short(message.content, 1000) },
        context: (recent.get(message.channelId) ?? []).slice(-8),
        flags, history: store.history(guildId, userId), reportedBy,
      }), 'Moderation').catch(() => null)
      judgement = parseJudgement(raw)
    }
    if (!judgement) {
      const hard = flags.filter((flag) => HARD_FLAGS.has(flag))
      if (!hard.length) return null
      judgement = {
        violation: true, action: 'timeout', severity: 'medium', rule: 'Anti-spam',
        reason: 'Détection automatique : ' + hard.map((flag) => FLAG_LABELS[flag]).join(', ') + '.', verdict: '',
      }
      origin = 'rule'
    }
    if (!judgement.violation) return null
    return propose({ message, judgement, flags, source: origin })
  }

  async function handleMessage(message) {
    if (mode() === 'off' || !message.guild || message.author.bot || message.webhookId || message.system) return
    const text = message.content ?? ''
    const buffer = recent.get(message.channelId) ?? []
    buffer.push({ auteur: message.member?.displayName ?? message.author.displayName, texte: short(text, 200) })
    recent.set(message.channelId, buffer.slice(-10))
    if (recent.size > 300) recent.delete(recent.keys().next().value)
    if (!text.trim() || isExempt(message.member)) return

    const flags = filters.analyze({
      guildId: message.guild.id, authorId: message.author.id, content: text,
      mentionCount: message.mentions?.users?.size ?? 0, mentionsEveryone: Boolean(message.mentions?.everyone),
    }, { keywords: filters.parseKeywords(settings.get('moderation_keywords')) })
    const scanAll = settings.get('moderation_scan') === 'all' && text.trim().length >= 3
    if (!flags.length && !scanAll) return
    const t = now()
    if (!flags.some((flag) => HARD_FLAGS.has(flag)) && t - (lastAnalysis.get(message.author.id) ?? 0) < 3000) return
    lastAnalysis.set(message.author.id, t)
    if (lastAnalysis.size > 2000) lastAnalysis.delete(lastAnalysis.keys().next().value)
    if (running >= 3) return
    running++
    try {
      await evaluate({ message, flags, source: 'ai' })
    } finally {
      running--
    }
  }

  async function handleReport(interaction) {
    const target = interaction.targetMessage
    const reply = (content) => interaction.reply({ content, flags: EPHEMERAL })
    if (mode() === 'off') return reply('La modération par IA est désactivée.')
    if (!target?.guild || target.author.bot || isExempt(target.member)) return reply('Je ne peux pas traiter ce message.')
    if (now() - (reportCooldown.get(interaction.user.id) ?? 0) < 30_000) return reply('Attends un peu avant de faire un autre signalement.')
    reportCooldown.set(interaction.user.id, now())
    await reply('Merci, le message est transmis pour examen.')
    await evaluate({ message: target, flags: [], source: 'report', reportedBy: interaction.member?.displayName ?? interaction.user.username })
      .catch(() => log('moderation', 'error', 'Échec de l’examen d’un signalement.'))
  }

  async function runAppeal({ guildId, userId, userName, sanction, plea, source, interactionUserName }) {
    const raw = await generate(buildAppealPrompt({
      botName: botName(), persona: persona(), rules: rules(), usePersona: usePersona(),
      sanction: { action: sanction.action, regle: sanction.rule, raison: sanction.reason, gravite: sanction.severity, ilYaJours: Math.floor((now() - (sanction.at ?? now())) / 86_400_000) },
      plea: short(plea, 1000), history: store.history(guildId, userId),
    }), 'Appeal').catch(() => null)
    const result = parseAppeal(raw)
    if (!result) return null
    const base = {
      guildId, userId, userName, source, relatedId: sanction.id ?? null, reason: result.reason, verdict: result.verdict,
      excerpt: short(plea, 300), severity: sanction.severity ?? null, rule: sanction.rule ?? null,
    }
    if (!result.accept) {
      store.add({ ...base, action: sanction.action === 'ban' ? 'unban' : 'lift', status: 'dismissed' })
      return { accepted: false, verdict: result.verdict, interactionUserName }
    }
    const id = await submit({ ...base, action: sanction.action === 'ban' ? 'unban' : 'lift' })
    return { accepted: true, verdict: result.verdict, id, status: store.get(id)?.status }
  }

  async function handleAppeal(interaction) {
    const reply = (content) => interaction.reply({ content, flags: EPHEMERAL })
    if (mode() === 'off' || !settings.get('moderation_appeals')) return reply('Les appels ne sont pas disponibles.')
    if (!assist.available) return reply('Je ne peux pas délibérer pour le moment.')
    const sanction = store.lastSanction(interaction.guildId, interaction.user.id, 14)
    if (!sanction || !['warn', 'timeout'].includes(sanction.action)) return reply('Je ne trouve aucune sanction récente à ton nom que je puisse réexaminer ici.')
    if (store.hasAppeal(sanction.id)) return reply('Tu as déjà plaidé pour cette sanction.')
    await interaction.deferReply({ flags: EPHEMERAL })
    const outcome = await runAppeal({
      guildId: interaction.guildId, userId: interaction.user.id, userName: interaction.member?.displayName ?? interaction.user.username,
      sanction, plea: interaction.options.getString('plaidoirie', true), source: 'appeal',
    })
    if (!outcome) return interaction.editReply('Je n’arrive pas à délibérer pour le moment. Réessaie plus tard.')
    const suffix = outcome.accepted && outcome.status === 'pending' ? '\n_(En attente de la validation d’un modérateur.)_' : ''
    return interaction.editReply((outcome.verdict || (outcome.accepted ? 'Appel accepté.' : 'Appel rejeté.')) + suffix)
  }

  async function handleUnbanCommand(interaction) {
    const reply = (content) => interaction.reply({ content, flags: EPHEMERAL })
    if (mode() === 'off') return reply('La modération par IA est désactivée.')
    if (!assist.available) return reply('Je ne peux pas délibérer pour le moment.')
    const userId = /\d{15,22}/.exec(interaction.options.getString('utilisateur', true))?.[0]
    if (!userId) return reply('Identifiant ou mention invalide.')
    const ban = await interaction.guild.bans.fetch(userId).catch(() => null)
    if (!ban) return reply('Cette personne n’est pas bannie.')
    await interaction.deferReply({ flags: EPHEMERAL })
    const known = store.lastSanction(interaction.guildId, userId, 3650)
    const sanction = known?.action === 'ban' ? known : { action: 'ban', reason: ban.reason ?? 'Bannissement manuel', at: now() }
    const outcome = await runAppeal({
      guildId: interaction.guildId, userId, userName: ban.user?.username ?? userId, sanction,
      plea: interaction.options.getString('plaidoirie') ?? '(aucune plaidoirie)', source: 'appeal',
    })
    if (!outcome) return interaction.editReply('Je n’arrive pas à délibérer pour le moment.')
    return interaction.editReply((outcome.accepted ? '✅ ' : '❌ ') + (outcome.verdict || (outcome.accepted ? 'Déban accepté.' : 'Déban refusé.')) +
      (outcome.accepted && outcome.status === 'pending' ? '\n_(En attente de validation dans le salon de modération.)_' : ''))
  }

  async function handleButton(interaction) {
    const [, verb, rawId] = interaction.customId.split(':')
    const id = Number(rawId)
    const record = store.get(id)
    if (!record) return interaction.reply({ content: 'Décision introuvable.', flags: EPHEMERAL })
    const allowed = interaction.memberPermissions?.has(permissionFor(record.action)) || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    if (!allowed) return interaction.reply({ content: 'Tu n’as pas la permission nécessaire pour cette action.', flags: EPHEMERAL })
    await interaction.deferUpdate()
    const by = interaction.user.username
    const result = verb === 'apply' ? await apply(id, by) : verb === 'dismiss' ? await dismiss(id, by) : await revert(id, by)
    if (!result.ok) await interaction.followUp({ content: result.error, flags: EPHEMERAL }).catch(() => {})
    return undefined
  }

  async function reviewBans() {
    const days = settings.get('moderation_unban_review_days')
    store.purgeExcerpts(30)
    if (mode() === 'off' || days <= 0 || !assist.available || !client) return
    for (const ban of store.bansToReview(days)) {
      store.markReviewed(ban.id)
      const raw = await generate(buildReviewPrompt({
        botName: botName(), persona: persona(), rules: rules(), usePersona: usePersona(),
        sanction: { regle: ban.rule, raison: ban.reason, gravite: ban.severity },
        daysAgo: Math.floor((now() - ban.at) / 86_400_000), history: store.history(ban.guild_id, ban.user_id),
      }), 'Review').catch(() => null)
      const review = parseReview(raw)
      if (!review?.unban) continue
      await submit({
        guildId: ban.guild_id, userId: ban.user_id, userName: ban.user_name, action: 'unban', source: 'review', relatedId: ban.id,
        reason: review.reason, verdict: review.verdict, severity: ban.severity, rule: ban.rule,
      })
    }
  }

  return {
    store, isExempt, proposeFor, mode,
    counts: () => store.counts(),
    list: (options) => store.list(options),
    apply: (id, by) => apply(id, by),
    dismiss: (id, by) => dismiss(id, by),
    revert: (id, by) => revert(id, by),
    reviewBans,
    handleMessage,

    hook: {
      commands() {
        if (mode() === 'off') return []
        return [
          ...(settings.get('moderation_appeals') ? [{
            name: 'appel', description: 'Plaider ta cause après une sanction.', dm_permission: false,
            options: [{ type: 3, name: 'plaidoirie', description: 'Ce que tu veux dire', required: true, max_length: 1000 }],
          }] : []),
          {
            name: 'deban', description: 'Faire réexaminer un bannissement par ' + botName() + '.', dm_permission: false,
            default_member_permissions: String(PermissionFlagsBits.BanMembers),
            options: [
              { type: 3, name: 'utilisateur', description: 'Identifiant ou mention', required: true },
              { type: 3, name: 'plaidoirie', description: 'Argument à présenter', max_length: 1000 },
            ],
          },
          { name: REPORT_COMMAND, type: 3, dm_permission: false },
        ]
      },

      onReady(readyClient) {
        client = readyClient
        clearInterval(timer)
        timer = setInterval(() => void reviewBans().catch(() => log('moderation', 'error', 'Réexamen des bannissements impossible.')), HOUR)
        timer.unref?.()
      },

      onMessage(message) {
        void handleMessage(message).catch(() => log('moderation', 'error', 'Analyse de modération impossible.'))
      },

      async onInteraction(interaction) {
        if (interaction.isButton?.() && interaction.customId?.startsWith('mod:')) { await handleButton(interaction); return true }
        if (interaction.isMessageContextMenuCommand?.() && interaction.commandName === REPORT_COMMAND) { await handleReport(interaction); return true }
        if (interaction.isChatInputCommand?.() && interaction.commandName === 'appel') { await handleAppeal(interaction); return true }
        if (interaction.isChatInputCommand?.() && interaction.commandName === 'deban') { await handleUnbanCommand(interaction); return true }
        return false
      },
    },

    stop() { clearInterval(timer) },
  }
}
