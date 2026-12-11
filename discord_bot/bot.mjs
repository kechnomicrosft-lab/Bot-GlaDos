import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAssist } from './assist.mjs'
import { commandNameFor, createDiscordBot } from './discord-bot.mjs'
import { createMemory } from './memory/engine.mjs'
import { createModeration } from './moderation/engine.mjs'
import { createScriptHost } from './sandbox/host.mjs'
import { createTribunal } from './tribunal/engine.mjs'
import { createPersonalities } from './personality.mjs'
import { createProviders } from './providers/index.mjs'
import { openDatabase } from './storage/db.mjs'
import { createSettings } from './storage/settings.mjs'
import { createApiRoutes } from './web/api.mjs'
import { createMemoryRoutes } from './web/memory-api.mjs'
import { createModerationRoutes } from './web/moderation-api.mjs'
import { createScriptsRoutes } from './web/scripts-api.mjs'
import { createWebServer, resolveAuth } from './web/server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.DATA_DIR || '/data'
const options = await readFile(join(dataDir, 'options.json'), 'utf8').then(JSON.parse, () => ({}))
const version = await readFile(join(here, 'package.json'), 'utf8').then((text) => JSON.parse(text).version).catch(() => '0.0.0')

const db = openDatabase(join(dataDir, 'bot.db'))
const settings = createSettings({ db, options, env: process.env })
const personalities = createPersonalities({ db, settings })
const providers = createProviders({ settings, supervisorToken: process.env.SUPERVISOR_TOKEN })
const assist = createAssist({ settings, personalities, providers })
const memory = createMemory({ settings, assist, db, log: (kind, level, message) => db.log(kind, level, message) })
const bot = createDiscordBot({ settings, assist, db, memory })
const moderation = createModeration({
  settings, assist, personalities, db,
  log: (kind, level, message) => { console.log('[' + kind + '] ' + message); db.log(kind, level, message) },
})
bot.use(moderation.hook)
const tribunal = createTribunal({ settings, assist, personalities, db, moderation, log: (kind, level, message) => db.log(kind, level, message) })
bot.use(tribunal.hook)
bot.use(memory.hook)
const scripts = createScriptHost({
  settings, db, assist, scriptsDir: join(dataDir, 'scripts'), appDir: here, runnerPath: join(here, 'sandbox', 'runner.mjs'),
  reserved: () => ['ping', 'voc', 'appel', 'deban', commandNameFor(settings.get('bot_name'))],
  onCommandsChanged: () => void bot.registerCommands(),
})
bot.use(scripts.hook)

async function restart() {
  if (process.env.SUPERVISOR_TOKEN) {
    const response = await fetch('http://supervisor/addons/self/restart', {
      method: 'POST', headers: { Authorization: 'Bearer ' + process.env.SUPERVISOR_TOKEN },
    }).catch(() => null)
    if (response?.ok) return
  }
  bot.stop()
  db.close()
  process.exit(0)
}

let web = null
if (process.env.WEB_ENABLED !== 'false') {
  const auth = resolveAuth({ env: process.env, db })
  web = createWebServer({
    routes: [
      ...createApiRoutes({ settings, personalities, db, bot, assist, providers, restart, version }),
      ...createModerationRoutes(moderation, tribunal),
      ...createMemoryRoutes(memory, settings),
      ...createScriptsRoutes({ scripts, settings }),
    ],
    staticDirs: [join(here, 'web', 'public'), { prefix: '/vendor/monaco', dir: join(here, 'node_modules', 'monaco-editor', 'min') }],
    auth,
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
    moderation.stop()
    tribunal.stop()
    memory.stop()
    scripts.stopAll()
    bot.stop()
    await web?.close()
    db.close()
    process.exit(0)
  })
}

await bot.start()
