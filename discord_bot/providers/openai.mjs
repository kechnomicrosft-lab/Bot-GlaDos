import { pcmToWav, requestJson } from './http.mjs'

function textOf(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('')
  return ''
}

export function createOpenAI({ settings, fetchImpl = globalThis.fetch }) {
  const base = () => settings.get('openai_base_url').replace(/\/+$/, '')
  const auth = () => {
    const key = settings.get('openai_api_key')
    return key ? { Authorization: 'Bearer ' + key } : {}
  }

  return {
    id: 'openai',
    imageMode: 'inline',

    configured: () => Boolean(settings.get('openai_base_url') && settings.get('openai_model')),

    async generate({ prompt, attachments = [], signal }) {
      const content = attachments.length
        ? [{ type: 'text', text: prompt }, ...attachments.map((image) => ({
          type: 'image_url', image_url: { url: 'data:' + image.mime + ';base64,' + image.data.toString('base64') },
        }))]
        : prompt
      const data = await requestJson(fetchImpl, base() + '/chat/completions', {
        headers: { 'Content-Type': 'application/json', ...auth() },
        body: JSON.stringify({ model: settings.get('openai_model'), messages: [{ role: 'user', content }] }),
        signal, label: 'API IA',
      })
      return textOf(data.choices?.[0]?.message?.content).trim()
    },

    async transcribe(pcm, signal) {
      const form = new FormData()
      form.append('file', new Blob([pcmToWav(pcm)], { type: 'audio/wav' }), 'speech.wav')
      form.append('model', settings.get('openai_stt_model'))
      const language = settings.get('stt_language')
      if (language) form.append('language', language)
      const data = await requestJson(fetchImpl, base() + '/audio/transcriptions', {
        headers: auth(), body: form, signal, label: 'API transcription',
      })
      return (data.text ?? '').trim()
    },

    async synthesize(text, signal) {
      const audio = await requestJson(fetchImpl, base() + '/audio/speech', {
        headers: { 'Content-Type': 'application/json', ...auth() },
        body: JSON.stringify({
          model: settings.get('openai_tts_model'), voice: settings.get('openai_tts_voice'),
          input: text.slice(0, 4000), response_format: 'mp3',
        }),
        signal, label: 'API synthèse', responseType: 'arrayBuffer',
      })
      return Buffer.from(audio)
    },
  }
}
