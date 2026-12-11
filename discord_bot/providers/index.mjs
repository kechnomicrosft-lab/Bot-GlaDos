import { createAnthropic } from './anthropic.mjs'
import { createHomeAssistant } from './homeassistant.mjs'
import { createOpenAI } from './openai.mjs'

export function createProviders({ settings, supervisorToken, fetchImpl, haOptions = {} }) {
  const homeassistant = createHomeAssistant({ settings, token: supervisorToken, fetchImpl, ...haOptions })
  const openai = createOpenAI({ settings, fetchImpl })
  const anthropic = createAnthropic({ settings, fetchImpl })

  return {
    homeassistant, openai, anthropic,

    ai() {
      const provider = { homeassistant, openai, anthropic }[settings.get('ai_provider')]
      return provider?.configured() ? provider : null
    },

    stt() {
      const choice = settings.get('stt_provider')
      if (choice === 'homeassistant') return homeassistant.sttConfigured() ? homeassistant : null
      if (choice === 'openai') return openai.configured() ? openai : null
      return null
    },

    tts() {
      const choice = settings.get('tts_provider')
      if (choice === 'homeassistant') return homeassistant.ttsConfigured() ? homeassistant : null
      if (choice === 'openai') return openai.configured() ? openai : null
      return null
    },
  }
}
