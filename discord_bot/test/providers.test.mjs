import assert from 'node:assert/strict'
import test from 'node:test'
import { createAssist } from '../assist.mjs'
import { createPersonalities } from '../personality.mjs'
import { pcmToWav } from '../providers/http.mjs'
import { createProviders } from '../providers/index.mjs'
import { openDatabase } from '../storage/db.mjs'
import { createSettings } from '../storage/settings.mjs'

function setup(values = {}, handler) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init })
    return handler(String(url), init)
  }
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  for (const [key, value] of Object.entries(values)) settings.set(key, value)
  const providers = createProviders({ settings, supervisorToken: 'sup-token', fetchImpl })
  const personalities = createPersonalities({ db, settings })
  const assist = createAssist({ settings, personalities, providers, fetchImpl })
  return { settings, providers, assist, calls }
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('le sélecteur choisit le fournisseur configuré et rien sinon', () => {
  const { settings, providers } = setup()
  assert.equal(providers.ai(), null, 'HA sans entité AI Task n’est pas configuré')
  settings.set('ai_task_entity', 'ai_task.google')
  assert.equal(providers.ai().id, 'homeassistant')
  settings.set('ai_provider', 'anthropic')
  assert.equal(providers.ai(), null)
  settings.set('anthropic_api_key', 'k')
  assert.equal(providers.ai().id, 'anthropic')
  settings.set('ai_provider', 'openai')
  assert.equal(providers.ai().id, 'openai')
  settings.set('stt_provider', 'none')
  assert.equal(providers.stt(), null)
})

test('API compatible OpenAI : requête de génération avec clé et image intégrée', async () => {
  const { assist, calls } = setup(
    { ai_provider: 'openai', openai_api_key: 'sk-x', openai_base_url: 'http://localhost:11434/v1/', openai_model: 'llama3' },
    () => json({ choices: [{ message: { content: ' salut ' } }] }),
  )
  assert.equal(assist.available, true)
  const text = await assist.reply('coucou', [], undefined, [{ mime: 'image/png', data: Buffer.from('abc') }])
  assert.equal(text, 'salut')
  const [{ url, init }] = calls
  assert.equal(url, 'http://localhost:11434/v1/chat/completions')
  assert.equal(init.headers.Authorization, 'Bearer sk-x')
  const body = JSON.parse(init.body)
  assert.equal(body.model, 'llama3')
  assert.equal(body.messages[0].content[1].image_url.url, 'data:image/png;base64,' + Buffer.from('abc').toString('base64'))
})

test('Anthropic : en-têtes, modèle et blocs de texte', async () => {
  const { assist, calls } = setup(
    { ai_provider: 'anthropic', anthropic_api_key: 'ak', anthropic_model: 'claude-test' },
    () => json({ content: [{ type: 'text', text: 'Bonjour ' }, { type: 'text', text: 'toi' }] }),
  )
  assert.equal(await assist.reply('hello'), 'Bonjour toi')
  const { init } = calls[0]
  assert.equal(init.headers['x-api-key'], 'ak')
  assert.equal(init.headers['anthropic-version'], '2023-06-01')
  assert.equal(JSON.parse(init.body).model, 'claude-test')
})

test('Home Assistant : AI Task appelé avec les instructions et l’entité', async () => {
  const { assist, calls } = setup({ ai_task_entity: 'ai_task.google' }, () => json({ service_response: { data: 'réponse HA' } }))
  assert.equal(await assist.reply('salut'), 'réponse HA')
  assert.match(calls[0].url, /ai_task\/generate_data\?return_response$/)
  const body = JSON.parse(calls[0].init.body)
  assert.equal(body.entity_id, 'ai_task.google')
  assert.match(body.instructions, /salut/)
})

test('les erreurs HTTP n’exposent ni la clé ni le corps de réponse', async () => {
  const { assist } = setup(
    { ai_provider: 'openai', openai_api_key: 'sk-secret' },
    () => new Response('{"error":"clé sk-secret invalide"}', { status: 401 }),
  )
  await assert.rejects(assist.reply('x'), (error) => error.code === 'Http401' && !error.message.includes('sk-secret'))
})

test('sans fournisseur configuré, l’IA est indisponible et lève une erreur explicite', async () => {
  const { assist } = setup()
  assert.equal(assist.available, false)
  await assert.rejects(assist.reply('x'), (error) => error.code === 'AiNotConfigured')
})

test('OpenAI : transcription en WAV multipart et synthèse en tampon audio', async () => {
  const { assist, calls } = setup(
    { stt_provider: 'openai', tts_provider: 'openai', openai_api_key: 'k' },
    (url) => (url.endsWith('/audio/transcriptions') ? json({ text: ' bonjour ' }) : new Response(Buffer.from([1, 2, 3]))),
  )
  assert.equal(assist.canTranscribe, true)
  assert.equal(assist.canSpeak, true)
  assert.equal(await assist.transcribe(Buffer.alloc(6400), new AbortController().signal), 'bonjour')
  assert.ok(calls[0].init.body instanceof FormData)
  assert.equal(calls[0].init.body.get('model'), 'whisper-1')
  const audio = await assist.synthesize('salut', new AbortController().signal)
  assert.deepEqual([...audio], [1, 2, 3])
  assert.equal(JSON.parse(calls[1].init.body).input, 'salut')
})

test('pcmToWav produit un en-tête WAV 16 kHz mono 16 bits valide', () => {
  const wav = pcmToWav(Buffer.alloc(100))
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
  assert.equal(wav.subarray(8, 16).toString(), 'WAVEfmt ')
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.readUInt32LE(40), 100)
  assert.equal(wav.length, 144)
})

test('la discussion naturelle passe par le fournisseur actif et le profil de personnalité', async () => {
  const { assist, calls } = setup(
    { ai_provider: 'openai', openai_api_key: 'k', bot_name: 'Marcel', personality: 'Un marin taquin.' },
    () => json({ choices: [{ message: { content: '{"action":"reply","messages":["ahoy"]}' } }] }),
  )
  const decision = await assist.converse({
    mode: 'direct', hints: [], transcript: [], trigger: { speaker: 'Anna', text: 'salut' },
    style: { typicalLength: 40, lowercase: false, emojis: false }, channelId: 'c1',
  })
  assert.deepEqual(decision, { action: 'reply', messages: ['ahoy'] })
  const prompt = JSON.parse(calls[0].init.body).messages[0].content
  assert.match(prompt, /Tu es Marcel/)
  assert.match(prompt, /Un marin taquin/)
})
