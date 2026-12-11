import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createAssist } from './assist.mjs'
import { createDiscordBot } from './discord-bot.mjs'
import { createPersonalities } from './personality.mjs'
import { createProviders } from './providers/index.mjs'
import { openDatabase } from './storage/db.mjs'
import { createSettings } from './storage/settings.mjs'

const dataDir = process.env.DATA_DIR || '/data'
const options = await readFile(join(dataDir, 'options.json'), 'utf8').then(JSON.parse, () => ({}))

const db = openDatabase(join(dataDir, 'bot.db'))
const settings = createSettings({ db, options, env: process.env })
const personalities = createPersonalities({ db, settings })
const providers = createProviders({ settings, supervisorToken: process.env.SUPERVISOR_TOKEN })
const assist = createAssist({ settings, personalities, providers })
const bot = createDiscordBot({ settings, assist, db })

process.on('unhandledRejection', () => console.error('Une opération asynchrone a échoué sans être gérée.'))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    bot.stop()
    db.close()
    process.exit(0)
  })
}

await bot.start()
