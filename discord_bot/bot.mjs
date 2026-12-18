import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBotManager } from './bots/manager.mjs'
import { openDatabase } from './storage/db.mjs'
import { createSettingsCore, MAIN_BOT } from './storage/settings.mjs'
import { createApiRoutes } from './web/api.mjs'
import { createBotsRoutes } from './web/bots-api.mjs'
import { createMemoryRoutes } from './web/memory-api.mjs'
import { createModerationRoutes } from './web/moderation-api.mjs'
import { createScriptsRoutes } from './web/scripts-api.mjs'
import { createWebServer, HttpError, resolveAuth } from './web/server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.DATA_DIR || '/data'
const options = await readFile(join(dataDir, 'options.json'), 'utf8').then(JSON.parse, () => ({}))
const version = await readFile(join(here, 'package.json'), 'utf8').then((text) => JSON.parse(text).version).catch(() => '0.0.0')

const db = openDatabase(join(dataDir, 'bot.db'))
const core = createSettingsCore({ db, options, env: process.env })
const manager = createBotManager({ db, core, supervisorToken: process.env.SUPERVISOR_TOKEN, dataDir, appDir: here }).load()

function resolve(query = {}) {
  const instance = manager.get(query.bot || MAIN_BOT)
  if (!instance) throw new HttpError(404, 'Bot introuvable.')
  return instance
}

async function restart() {
  if (process.env.SUPERVISOR_TOKEN) {
    const response = await fetch('http://supervisor/addons/self/restart', {
      method: 'POST', headers: { Authorization: 'Bearer ' + process.env.SUPERVISOR_TOKEN },
    }).catch(() => null)
    if (response?.ok) return
  }
  manager.stopAll()
  db.close()
  process.exit(0)
}

let web = null
if (process.env.WEB_ENABLED !== 'false') {
  const auth = resolveAuth({ env: process.env, db })
  web = createWebServer({
    routes: [
      ...createApiRoutes({ resolve, manager, restart, version }),
      ...createBotsRoutes({ manager }),
      ...createModerationRoutes({ resolve }),
      ...createMemoryRoutes({ resolve }),
      ...createScriptsRoutes({ resolve }),
    ],
    auth,
    staticDirs: [join(here, 'web', 'public'), { prefix: '/vendor/monaco', dir: join(here, 'node_modules', 'monaco-editor', 'min') }],
    log: (message) => console.error('[web] ' + message),
  })
  const port = Number(process.env.WEB_PORT) || 8099
  try {
    await web.listen(port, auth.mode === 'none' ? '127.0.0.1' : '0.0.0.0')
    console.log('[web] Interface disponible sur le port ' + port + ' (accès : ' + auth.mode + ').')
    if (auth.mode === 'token') {
      console.log('[web] Jeton d’accès à l’interface : ' + auth.token + (auth.generated ? ' (généré au premier démarrage, conservé dans la base)' : ''))
    }
  } catch {
    console.error('[web] Impossible d’ouvrir le port ' + port + '.')
  }
}

process.on('unhandledRejection', () => console.error('Une opération asynchrone a échoué sans être gérée.'))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    manager.stopAll()
    await web?.close()
    db.close()
    process.exit(0)
  })
}

await manager.startAll()
