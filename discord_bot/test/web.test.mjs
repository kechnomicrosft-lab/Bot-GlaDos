import assert from 'node:assert/strict'
import test from 'node:test'
import { createPersonalities } from '../personality.mjs'
import { openDatabase } from '../storage/db.mjs'
import { createSettings } from '../storage/settings.mjs'
import { createApiRoutes } from '../web/api.mjs'
import { createWebServer, resolveAuth } from '../web/server.mjs'

async function start({ auth = { mode: 'none' }, provider = null } = {}) {
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  const personalities = createPersonalities({ db, settings })
  const bot = {
    state: { state: 'needs-token' }, describeGuilds: () => [], voiceSessions: () => 0,
  }
  const assist = { available: Boolean(provider), canTranscribe: false, canSpeak: false }
  const providers = { ai: () => provider }
  const web = createWebServer({
    routes: createApiRoutes({ resolve: () => ({ id: 'main', settings, personalities, db, bot, assist, providers }), restart: async () => {}, version: '9.9.9' }),
    auth,
  })
  const address = await web.listen(0, '127.0.0.1')
  const base = 'http://127.0.0.1:' + address.port
  const call = (path, { method = 'GET', body, headers = {} } = {}) => fetch(base + path, {
    method, headers: { ...(method !== 'GET' ? { 'X-Requested-With': 'bot-ui' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { call, settings, db, close: () => web.close() }
}

test('le statut expose la version, le nom et les alertes de configuration', async () => {
  const app = await start()
  const status = await (await app.call('/api/status')).json()
  assert.equal(status.version, '9.9.9')
  assert.equal(status.botName, 'Bot')
  const codes = status.warnings.map((warning) => warning.code)
  assert.ok(codes.includes('token') && codes.includes('ai'))
  await app.close()
})

test('les modifications exigent l’en-tête anti-CSRF et valident les valeurs', async () => {
  const app = await start()
  const blocked = await fetch((await app.call('/api/auth')).url.replace('/api/auth', '/api/settings'), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: { human_mode: true } }),
  })
  assert.equal(blocked.status, 403)
  assert.equal(app.settings.get('human_mode'), false)

  const good = await (await app.call('/api/settings', { method: 'PUT', body: { values: { human_mode: true, presence_level: 4 } } })).json()
  assert.equal(good.ok, true)
  assert.equal(app.settings.get('presence_level'), 4)

  const bad = await (await app.call('/api/settings', { method: 'PUT', body: { values: { presence_level: 42 } } })).json()
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.presence_level)
  await app.close()
})

test('les secrets ne sortent jamais par l’API', async () => {
  const app = await start()
  app.settings.set('anthropic_api_key', 'sk-ultra-secret')
  const text = await (await app.call('/api/settings')).text()
  assert.ok(!text.includes('sk-ultra-secret'))
  assert.ok(text.includes('anthropic_api_key'))
  await app.close()
})

test('mode jeton : refus sans authentification, bearer et cookie acceptés, tentatives limitées', async () => {
  const app = await start({ auth: { mode: 'token', token: 'jeton-correct' } })
  assert.equal((await app.call('/api/status')).status, 401)
  assert.equal((await app.call('/api/status', { headers: { Authorization: 'Bearer jeton-correct' } })).status, 200)
  assert.equal((await app.call('/api/status', { headers: { Authorization: 'Bearer faux' } })).status, 401)

  assert.equal((await app.call('/login', { method: 'POST', body: { token: 'faux' } })).status, 401)
  const login = await app.call('/login', { method: 'POST', body: { token: 'jeton-correct' } })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  assert.equal((await app.call('/api/status', { headers: { Cookie: cookie } })).status, 200)
  assert.match(login.headers.get('set-cookie'), /HttpOnly/)
  assert.match(login.headers.get('set-cookie'), /SameSite=Strict/)

  for (let i = 0; i < 12; i++) await app.call('/login', { method: 'POST', body: { token: 'faux' + i } })
  assert.equal((await app.call('/login', { method: 'POST', body: { token: 'jeton-correct' } })).status, 429)
  await app.close()
})

test('mode ingress : seules les requêtes du Supervisor sont acceptées', async () => {
  const app = await start({ auth: { mode: 'ingress' } })
  try {
    assert.equal((await app.call('/api/status')).status, 401)
    assert.equal((await app.call('/')).status, 403)
    assert.equal((await app.call('/api/auth')).status, 200)
  } finally {
    await app.close()
  }
})

test('le jeton d’interface est généré une fois puis conservé', () => {
  const db = openDatabase(':memory:')
  const first = resolveAuth({ env: {}, db })
  assert.equal(first.mode, 'token')
  assert.equal(first.generated, true)
  const second = resolveAuth({ env: {}, db })
  assert.equal(second.token, first.token)
  assert.equal(second.generated, false)
  assert.equal(resolveAuth({ env: { SUPERVISOR_TOKEN: 'x' }, db }).mode, 'ingress')
  assert.equal(resolveAuth({ env: { WEB_AUTH: 'none' }, db }).mode, 'none')
  assert.equal(resolveAuth({ env: { WEB_TOKEN: 'imposé' }, db }).token, 'imposé')
})

test('l’interface est servie avec une politique de sécurité de contenu et sans traversée de dossier', async () => {
  const app = await start()
  const page = await app.call('/')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/)
  assert.match(await page.text(), /Discord Bot Host/)
  assert.equal((await app.call('/..%2f..%2fpackage.json')).status, 404)
  assert.equal((await app.call('/%2e%2e/%2e%2e/package.json')).status, 404)
  await app.close()
})

test('le test de l’IA signale un fournisseur absent, puis un appel réussi ou en échec', async () => {
  const none = await start()
  assert.equal((await (await none.call('/api/test-ai', { method: 'POST' })).json()).ok, false)
  await none.close()

  const good = await start({ provider: { id: 'openai', generate: async () => 'OK' } })
  const result = await (await good.call('/api/test-ai', { method: 'POST' })).json()
  assert.equal(result.ok, true)
  assert.equal(result.provider, 'openai')
  await good.close()

  const failing = await start({ provider: { id: 'openai', generate: async () => { const error = new Error('x'); error.code = 'Http401'; throw error } } })
  const failed = await (await failing.call('/api/test-ai', { method: 'POST' })).json()
  assert.equal(failed.ok, false)
  assert.match(failed.message, /Http401/)
  await failing.close()
})

test('API des personnalités : création, modification, suppression et protection des profils intégrés', async () => {
  const app = await start()
  const created = await (await app.call('/api/personalities', { method: 'POST', body: { name: 'Pirate', prompt: 'Parle comme un pirate.' } })).json()
  assert.equal(created.id, 'pirate')
  assert.equal((await app.call('/api/personalities/pirate', { method: 'PUT', body: { name: 'Pirate 2', prompt: 'Arr.' } })).status, 200)
  assert.equal((await app.call('/api/personalities/ami', { method: 'DELETE' })).status, 400)
  assert.equal((await app.call('/api/personalities/pirate', { method: 'DELETE' })).status, 200)
  const list = await (await app.call('/api/personalities')).json()
  assert.ok(!list.profiles.some((profile) => profile.id === 'pirate'))
  await app.close()
})

test('le journal est consultable avec un filtre de niveau', async () => {
  const app = await start()
  app.db.log('discord', 'error', 'panne')
  app.db.log('discord', 'info', 'ok')
  const errors = await (await app.call('/api/logs?level=error')).json()
  assert.equal(errors.events.length, 1)
  assert.equal(errors.events[0].message, 'panne')
  await app.close()
})

test('API mémoire : état et liste sans contenu des souvenirs, effacement validé, procès listés', async () => {
  const { createMemory } = await import('../memory/engine.mjs')
  const { createMemoryRoutes } = await import('../web/memory-api.mjs')
  const { createModerationRoutes } = await import('../web/moderation-api.mjs')
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  settings.set('memory_enabled', true)
  const memory = createMemory({ settings, assist: { available: false }, db })
  memory.store.setConsent('1234567', '7654321', 'Anna', 'on')
  memory.store.replaceFacts('1234567', '7654321', ['aime le thé secret'])
  const tribunal = { list: () => [{ id: 1, status: 'judged', accused_name: 'Benoit' }], activeCount: () => 0 }
  const moderation = { list: () => [], counts: () => ({}) }
  const resolve = () => ({ memory, settings, moderation, tribunal })
  const web = createWebServer({ routes: [...createMemoryRoutes({ resolve }), ...createModerationRoutes({ resolve })], auth: { mode: 'none' } })
  const address = await web.listen(0, '127.0.0.1')
  const base = 'http://127.0.0.1:' + address.port
  try {
    const state = await (await fetch(base + '/api/memory')).json()
    assert.equal(state.enabled, true)
    assert.equal(state.consent, 'opt-in')
    assert.equal(state.totals.facts, 1)
    assert.equal(state.members[0].count, 1)
    assert.ok(!JSON.stringify(state).includes('thé secret'), 'le contenu des souvenirs n’est jamais exposé')

    const headers = { 'X-Requested-With': 'bot-ui' }
    assert.equal((await fetch(base + '/api/memory/abc/def', { method: 'DELETE', headers })).status, 400)
    const erased = await (await fetch(base + '/api/memory/1234567/7654321', { method: 'DELETE', headers })).json()
    assert.equal(erased.erased, 1)
    assert.equal((await (await fetch(base + '/api/memory')).json()).members.length, 0)

    const trials = await (await fetch(base + '/api/trials')).json()
    assert.equal(trials.trials[0].accused_name, 'Benoit')
  } finally {
    await web.close()
  }
})