import { requestJson } from './http.mjs'

export function createHomeAssistant({
  settings, token, fetchImpl = globalThis.fetch,
  baseUrl = 'http://supervisor/core', websocketUrl = 'ws://supervisor/core/websocket',
  WebSocketImpl = globalThis.WebSocket,
}) {
  const call = (path, { signal, body, responseType, label = 'Home Assistant' } = {}) => requestJson(fetchImpl, baseUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal, responseType, label,
  })

  return {
    id: 'homeassistant',
    imageMode: 'media-source',

    configured: () => Boolean(token && /^ai_task\.[a-z0-9_]+$/.test(settings.get('ai_task_entity'))),
    sttConfigured: () => Boolean(token && settings.get('assist_pipeline')),
    ttsConfigured: () => Boolean(token && settings.get('tts_entity')),

    async generate({ prompt, taskName = 'Discord', attachments = [], signal }) {
      const result = await call('/api/services/ai_task/generate_data?return_response', {
        signal, label: 'Home Assistant AI Task',
        body: {
          entity_id: settings.get('ai_task_entity'),
          ...(attachments.length ? { attachments } : {}),
          task_name: taskName,
          instructions: prompt,
        },
      })
      const data = result.service_response?.data
      return typeof data === 'string' ? data.trim() : ''
    },

    async synthesize(message, signal) {
      const voice = settings.get('tts_voice')
      const result = await call('/api/tts_get_url', {
        signal,
        body: {
          engine_id: settings.get('tts_entity'), language: settings.get('tts_language'),
          ...(voice ? { options: { voice } } : {}), message, cache: false,
        },
      })
      if (!/^\/api\/tts_proxy\/[A-Za-z0-9._-]+$/.test(result.path ?? '')) {
        throw new Error('Le moteur vocal a renvoyé un chemin audio inattendu')
      }
      return Buffer.from(await call(result.path, { signal, responseType: 'arrayBuffer' }))
    },

    transcribe(pcm, signal) {
      const pipeline = settings.get('assist_pipeline')
      return new Promise((resolve, reject) => {
        signal.throwIfAborted()
        const socket = new WebSocketImpl(websocketUrl)
        const deadline = AbortSignal.any([signal, AbortSignal.timeout(35000)])
        let settled = false
        const abort = () => finish(deadline.reason)
        function finish(error, text) {
          if (settled) return
          settled = true
          deadline.removeEventListener('abort', abort)
          socket.close()
          if (error) reject(error)
          else resolve(text)
        }
        deadline.addEventListener('abort', abort, { once: true })
        socket.addEventListener('error', () => finish(new Error('WebSocket Assist inaccessible')))
        socket.addEventListener('close', () => finish(new Error('WebSocket Assist fermé')))
        socket.addEventListener('message', ({ data }) => {
          try {
            const msg = JSON.parse(data)
            if (msg.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: token }))
            if (msg.type === 'auth_invalid') throw new Error('Authentification Assist refusée')
            if (msg.type === 'auth_ok') socket.send(JSON.stringify({
              id: 1, type: 'assist_pipeline/run', pipeline,
              start_stage: 'stt', end_stage: 'stt', input: { sample_rate: 16000 }, timeout: 30,
            }))
            if (msg.id !== 1) return
            if (msg.type === 'result' && !msg.success) throw new Error('Assist a refusé le pipeline STT')
            const event = msg.event
            if (event?.type === 'run-start') {
              const id = event.data?.runner_data?.stt_binary_handler_id
              if (!Number.isInteger(id) || id < 0 || id > 255) throw new Error('Identifiant audio Assist invalide')
              const header = Buffer.from([id])
              for (let i = 0; i < pcm.length; i += 3200) {
                socket.send(Buffer.concat([header, pcm.subarray(i, i + 3200)]))
              }
              socket.send(header)
            }
            if (event?.type === 'stt-end') finish(null, event.data?.stt_output?.text?.trim())
            if (event?.type === 'error') {
              const code = event.data?.code
              if (code === 'stt-no-text-recognized') finish(null, '')
              else finish(new Error('Échec STT Assist'))
            }
            if (event?.type === 'run-end') finish(null, '')
          } catch (error) {
            finish(error)
          }
        })
      })
    },
  }
}
