import { requestJson } from './http.mjs'

export function createAnthropic({ settings, fetchImpl = globalThis.fetch }) {
  return {
    id: 'anthropic',
    imageMode: 'inline',

    configured: () => Boolean(settings.get('anthropic_api_key') && settings.get('anthropic_model')),

    async generate({ prompt, attachments = [], signal }) {
      const content = [
        ...attachments.map((image) => ({
          type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data.toString('base64') },
        })),
        { type: 'text', text: prompt },
      ]
      const data = await requestJson(fetchImpl, 'https://api.anthropic.com/v1/messages', {
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': settings.get('anthropic_api_key'),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({ model: settings.get('anthropic_model'), max_tokens: 1024, messages: [{ role: 'user', content }] }),
        signal, label: 'API Anthropic',
      })
      return (data.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('').trim()
    },
  }
}
