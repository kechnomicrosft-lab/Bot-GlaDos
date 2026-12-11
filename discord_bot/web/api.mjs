import { HttpError } from './server.mjs'
import { GROUPS } from '../storage/settings-schema.mjs'

const guard = (action) => {
  try {
    return action()
  } catch (error) {
    throw new HttpError(400, error.message)
  }
}

export function buildWarnings({ settings, bot, assist }) {
  const warnings = []
  const state = bot.state
  if (state.state === 'needs-token') {
    warnings.push({ level: 'error', code: 'token', message: 'Le jeton du bot Discord est manquant.', link: '#/settings/general' })
  } else if (state.state === 'error') {
    warnings.push({ level: 'error', code: 'login', message: 'Connexion à Discord impossible : vérifie le jeton et le réseau.', link: '#/settings/general' })
  }
  if (!assist.available) {
    warnings.push({ level: 'warn', code: 'ai', message: 'Aucun fournisseur d’IA n’est configuré : le bot ne peut pas répondre.', link: '#/settings/ai' })
  }
  if (state.lastError === 'message-content-disabled' || (state.state === 'online' && !state.messageContentGranted && state.messageContentRequested)) {
    warnings.push({ level: 'warn', code: 'intent', message: 'L’intent « Message Content » est désactivé dans le portail développeur Discord : le bot ne peut pas lire les messages (discussion naturelle, modération).', link: '#/help' })
  }
  if (state.restartRequired) {
    warnings.push({ level: 'info', code: 'restart', message: 'Un redémarrage est nécessaire pour appliquer certains réglages.', action: 'restart' })
  }
  if (settings.get('voice_enabled') && assist.available && (!assist.canTranscribe || !assist.canSpeak)) {
    warnings.push({ level: 'info', code: 'voice', message: 'Le vocal est activé mais l’écoute ou la parole n’est pas configurée.', link: '#/settings/voice' })
  }
  if (settings.get('moderation_mode') !== 'off' && !settings.get('moderation_channel_id')) {
    warnings.push({ level: 'warn', code: 'moderation-channel', message: 'La modération est activée sans salon de modération : les décisions ne seront pas annoncées.', link: '#/settings/moderation' })
  }
  return warnings
}

export function createApiRoutes({ settings, personalities, db, bot, assist, providers, restart, version }) {
  const startedAt = Date.now()

  return [
    {
      method: 'GET', path: '/api/status',
      handler: () => ({
        version,
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        discord: {
          ...bot.state,
          guilds: bot.describeGuilds().map(({ id, name, members, icon }) => ({ id, name, members, icon })),
        },
        ai: { provider: settings.get('ai_provider'), available: assist.available },
        voice: {
          enabled: settings.get('voice_enabled'), stt: assist.canTranscribe, tts: assist.canSpeak, sessions: bot.voiceSessions(),
        },
        conversation: { humanMode: settings.get('human_mode'), presenceLevel: settings.get('presence_level') },
        botName: settings.get('bot_name'),
        warnings: buildWarnings({ settings, bot, assist }),
      }),
    },
    {
      method: 'GET', path: '/api/settings',
      handler: () => ({
        groups: GROUPS,
        settings: settings.describe().map((entry) => (entry.dynamic === 'personalities'
          ? { ...entry, options: [{ value: 'auto', label: 'Automatique' }, ...personalities.list().map((profile) => ({ value: profile.id, label: profile.name }))] }
          : entry)),
      }),
    },
    {
      method: 'PUT', path: '/api/settings',
      handler: ({ body }) => {
        if (!body.values || typeof body.values !== 'object') throw new HttpError(400, 'Valeurs manquantes.')
        const result = settings.update(body.values)
        if (result.ok) db.log('settings', 'info', 'Réglages modifiés : ' + result.changed.join(', '))
        return { ...result, restartRequired: bot.state.restartRequired }
      },
    },
    {
      method: 'POST', path: '/api/settings/reset',
      handler: ({ body }) => {
        guard(() => settings.reset(String(body.key)))
        return { ok: true }
      },
    },
    {
      method: 'GET', path: '/api/personalities',
      handler: () => ({ profiles: personalities.list(), active: personalities.resolve().id }),
    },
    {
      method: 'POST', path: '/api/personalities',
      handler: ({ body }) => ({ ok: true, id: guard(() => personalities.save({ name: body.name, prompt: body.prompt })) }),
    },
    {
      method: 'PUT', path: '/api/personalities/:id',
      handler: ({ params, body }) => ({ ok: true, id: guard(() => personalities.save({ id: params.id, name: body.name, prompt: body.prompt })) }),
    },
    {
      method: 'DELETE', path: '/api/personalities/:id',
      handler: ({ params }) => {
        guard(() => personalities.remove(params.id))
        return { ok: true }
      },
    },
    {
      method: 'GET', path: '/api/logs',
      handler: ({ query }) => ({
        events: db.events(Math.min(Number(query.limit) || 100, 500), { kind: query.kind || undefined, level: query.level || undefined }),
      }),
    },
    { method: 'GET', path: '/api/guilds', handler: () => ({ guilds: bot.describeGuilds() }) },
    {
      method: 'POST', path: '/api/test-ai',
      handler: async () => {
        const provider = providers.ai()
        if (!provider) return { ok: false, message: 'Aucun fournisseur d’IA configuré.' }
        const started = Date.now()
        try {
          const answer = await provider.generate({ prompt: 'Réponds uniquement par le mot : OK', taskName: 'Test' })
          return { ok: Boolean(answer), provider: provider.id, milliseconds: Date.now() - started, answer: answer.slice(0, 200) }
        } catch (error) {
          return { ok: false, provider: provider.id, message: 'Échec de l’appel (' + (error.code || error.name) + ').' }
        }
      },
    },
    {
      method: 'POST', path: '/api/restart',
      handler: () => {
        db.log('system', 'info', 'Redémarrage demandé depuis l’interface.')
        setTimeout(() => void restart(), 400)
        return { ok: true }
      },
    },
  ]
}
