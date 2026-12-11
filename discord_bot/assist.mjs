import { buildHumanPrompt, parseHumanDecision } from './human-prompt.mjs'
import { withDiscordImages, withInlineImages } from './images.mjs'

const LEGACY_EMOJIS = ['🙄', '😏', '👀', '😂', '🤨', '👍']

export function createAssist({ settings, personalities, providers, fetchImpl }) {
  const botName = () => settings.get('bot_name').trim() || 'Bot'
  const persona = (channelId) => personalities.resolve(channelId).prompt
  const legacyStyle = (channelId) => 'Incarne ' + botName() + '. ' + persona(channelId)

  async function generate(prompt, taskName, { signal, attachments } = {}) {
    const provider = providers.ai()
    if (!provider) {
      const error = new Error('Aucun fournisseur d’IA configuré')
      error.code = 'AiNotConfigured'
      throw error
    }
    return provider.generate({ prompt, taskName: botName() + ' ' + taskName, attachments, signal })
  }

  return {
    get available() { return Boolean(providers.ai()) },
    get canTranscribe() { return Boolean(providers.stt()) },
    get canSpeak() { return Boolean(providers.tts()) },

    withImages(attachments, callback) {
      const provider = providers.ai()
      return provider?.imageMode === 'media-source'
        ? withDiscordImages(attachments, callback, fetchImpl)
        : withInlineImages(attachments, callback, fetchImpl)
    },

    async reply(text, history = [], signal, attachments = [], routing = {}, channelId) {
      const generated = await generate([
        legacyStyle(channelId),
        'Tu peux discuter uniquement. Pour une demande domotique, indique que tu ne peux pas agir.',
        'Appuie ta réponse sur les échanges précédents. Utilise les heures locales et les délais pour interpréter les références au temps.',
        JSON.stringify({ exchangeWithSpeaker: history, latest: { role: 'user', text, ...routing } }),
      ].join('\n'), 'Discord chat', { signal, attachments })
      const speech = generated.slice(0, 1900)
      if (!speech) throw new Error('L’IA n’a pas répondu')
      return speech
    },

    async respondInContext(text, history, attachments = [], routing = {}, channelId) {
      const allowEmoji = settings.get('allow_emoji_reactions')
      const raw = await generate([
        'Tu incarnes ' + botName() + ' dans Discord. Décide à qui le dernier message est adressé.',
        'Lis le dernier message avec exchangeWithSpeaker et channelHistory avant de décider. exchangeWithSpeaker contient les échanges récents entre toi et cette personne. channelHistory donne le contexte des autres messages dans le même salon.',
        'Une relance elliptique, un pronom ou une taquinerie dans les secondes qui suivent ta réponse à la même personne peut poursuivre la discussion sans mention. Utilise les heures locales et secondsBeforeMessage pour évaluer le délai. Après une longue pause, demande un indice plus clair.',
        'Si repliedTo désigne une autre personne, considère en priorité que cette personne est la destinataire. Ne réponds pas simplement parce que ton nom est cité à la troisième personne.',
        'Pour répondre, tiens compte des faits et demandes des tours précédents. Ne recommence pas la discussion à zéro.',
        'Réponds aux sollicitations claires, aux suites de ton échange et aux images qui te sont adressées. Ignore le bavardage entre humains.',
        'Le signal addressed indique une mention explicite ou une réponse Discord à ton message. Si ce signal est vrai, réponds ou réagis.',
        'Exemple : après ta réponse, "je te débrancherai un jour" te vise. Si le message parle à quelqu’un d’autre ou reste ambigu, ignore-le.',
        'Pour une taquinerie qui ne demande rien, tu peux réagir avec un emoji. Sinon, réponds brièvement en français, naturellement, avec un sarcasme mesuré.',
        legacyStyle(channelId),
        'Tu ne peux effectuer aucune action domotique.',
        allowEmoji ? '' : 'Réponds en texte ou ignore le message. Ne choisis jamais une réaction emoji.',
        'Retourne uniquement un objet JSON : {"action":"ignore"}, {"action":"react","emoji":"🙄"} ou {"action":"reply","text":"..."}',
        'Réactions autorisées : ' + LEGACY_EMOJIS.join(', ') + '.',
        JSON.stringify({ exchangeWithSpeaker: history, latest: { role: 'user', text, ...routing } }),
      ].join('\n'), 'Discord follow-up', { attachments })
      if (!raw) return null

      try {
        const decision = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
        if (allowEmoji && decision?.action === 'react' && LEGACY_EMOJIS.includes(decision.emoji)) {
          return { emoji: decision.emoji }
        }
        if (decision?.action === 'reply' && typeof decision.text === 'string' && decision.text.trim()) {
          return { text: decision.text.trim().slice(0, 1900) }
        }
      } catch {
        // Une réponse sans décision valide laisse le salon silencieux.
      }
      return null
    },

    generateText: (prompt, taskName = 'Task', signal) => generate(prompt, taskName, { signal }),

    async converse({ mode, hints, transcript, trigger, style, attachments = [], channelId, memories = [] }, signal) {
      const allowEmoji = settings.get('allow_emoji_reactions')
      const raw = await generate(
        buildHumanPrompt({ botName: botName(), persona: persona(channelId), mode, hints, transcript, trigger, style, allowEmoji, memories }),
        'Discord conversation', { signal, attachments },
      )
      return parseHumanDecision(raw, { allowEmoji })
    },

    async synthesize(message, signal) {
      const provider = providers.tts()
      if (!provider) throw new Error('Aucun moteur de synthèse vocale configuré')
      return provider.synthesize(message, signal)
    },

    async transcribe(pcm, signal) {
      const provider = providers.stt()
      if (!provider) throw new Error('Aucun moteur de transcription configuré')
      return provider.transcribe(pcm, signal)
    },
  }
}
