import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createScriptHost } from '../sandbox/host.mjs'
import { openDatabase } from '../storage/db.mjs'
import { createSettings } from '../storage/settings.mjs'

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const runnerPath = join(appDir, 'sandbox', 'runner.mjs')

async function until(predicate, timeout = 15_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('délai dépassé')
}

function setup(t, { enabled = true, timings = {}, assist = { available: false } } = {}) {
  const workdir = mkdtempSync(join(tmpdir(), 'sandbox-'))
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  settings.set('scripts_enabled', enabled)
  const changes = []
  const host = createScriptHost({
    settings, db, assist, scriptsDir: join(workdir, 'scripts'), appDir, runnerPath,
    reserved: () => ['ping'], onCommandsChanged: () => changes.push(1), timings: { restartDelay: 60_000, ...timings },
  })
  const client = { user: { id: 'bot' }, channels: { cache: new Map() } }
  host.hook.onReady(client)
  t.after(() => { host.stopAll(); rmSync(workdir, { recursive: true, force: true }) })
  return { host, db, settings, workdir, changes, client }
}

function fakeMessage(content, replies) {
  return {
    id: 'm' + Math.random(), guildId: 'g', channelId: 'c', content, webhookId: null, system: false,
    author: { id: 'u1', bot: false, displayName: 'Anna' }, member: { displayName: 'Anna' },
    mentions: { users: new Map() }, attachments: { size: 0 }, createdTimestamp: Date.now(),
    reply: async (payload) => { replies.push(payload.content); return { id: 'r' } }, react: async () => {},
  }
}

const status = (host, name) => host.list().find((script) => script.name === name)?.status

test('chaque modèle de départ est un script valide qui démarre sans erreur', async (t) => {
  const { TEMPLATES } = await import('../sandbox/templates.mjs')
  const { host } = setup(t)
  for (const template of TEMPLATES) {
    const result = await host.write(template.id + '.mjs', template.content)
    assert.equal(result.ok, true, template.id + ' : ' + result.error)
  }
  await until(() => TEMPLATES.every((template) => status(host, template.id + '.mjs') === 'running'))
})

test('un script reçoit les messages et répond', async (t) => {
  const { host } = setup(t)
  const result = await host.write('ping.mjs', "bot.on('message', async (m) => { if (m.content === '!ping') await m.reply('pong ' + m.author.name) })\n")
  assert.equal(result.ok, true)
  await until(() => status(host, 'ping.mjs') === 'running')
  const replies = []
  host.hook.onMessage(fakeMessage('!ping', replies))
  await until(() => replies.length === 1)
  assert.deepEqual(replies, ['pong Anna'])
})

test('une erreur de syntaxe est signalée avec sa ligne et le script n’est pas enregistré', async (t) => {
  const { host, workdir } = setup(t)
  const result = await host.write('casse.mjs', "const a = 1\nconst b = (\n")
  assert.equal(result.ok, false)
  assert.match(result.error, /SyntaxError/)
  assert.ok(result.line >= 1)
  assert.equal(existsSync(join(workdir, 'scripts', 'casse.mjs')), false)
})

test('les noms de fichiers dangereux sont refusés', async (t) => {
  const { host } = setup(t)
  for (const name of ['../evil.mjs', 'a/b.mjs', 'Majuscule.mjs', 'x.js', '.cache.mjs', 'package.json']) {
    await assert.rejects(host.write(name, 'bot.log(1)'), /Nom invalide/)
  }
  assert.throws(() => host.read('../../etc/passwd'), /introuvable/)
})

test('le bac à sable bloque lecture de fichiers, écriture, sous-processus et variables secrètes', async (t) => {
  const outside = mkdtempSync(join(tmpdir(), 'secret-'))
  writeFileSync(join(outside, 'jeton.txt'), 'SUPER-SECRET')
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  process.env.DISCORD_TOKEN = 'TOKEN-A-NE-PAS-VOIR'
  t.after(() => { delete process.env.DISCORD_TOKEN })

  const { host } = setup(t)
  const script = `
import { readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
const out = []
try { readFileSync(${JSON.stringify(join(outside, 'jeton.txt'))}); out.push('read:LEAK') } catch (e) { out.push('read:' + e.code) }
try { writeFileSync(${JSON.stringify(join(outside, 'x.txt'))}, 'x'); out.push('write:LEAK') } catch (e) { out.push('write:' + e.code) }
try { execSync('echo salut'); out.push('exec:LEAK') } catch (e) { out.push('exec:' + e.code) }
out.push('env:' + (process.env.DISCORD_TOKEN ?? 'none'))
bot.log(out.join(','))
`
  assert.equal((await host.write('evade.mjs', script)).ok, true)
  await until(() => host.logs('evade.mjs').some((line) => line.text.startsWith('read:')))
  const line = host.logs('evade.mjs').find((entry) => entry.text.startsWith('read:')).text
  assert.equal(line, 'read:ERR_ACCESS_DENIED,write:ERR_ACCESS_DENIED,exec:ERR_ACCESS_DENIED,env:none')
  assert.equal(existsSync(join(outside, 'x.txt')), false)
})

test('le script ne peut pas lire la base de données ni les autres scripts hors de son dossier', async (t) => {
  const { host, workdir } = setup(t)
  writeFileSync(join(workdir, 'bot.db'), 'donnees')
  const script = `
import { readFileSync } from 'node:fs'
try { readFileSync(${JSON.stringify(join(workdir, 'bot.db'))}); bot.log('db:LEAK') } catch (e) { bot.log('db:' + e.code) }
`
  await host.write('db.mjs', script)
  await until(() => host.logs('db.mjs').some((line) => line.text.startsWith('db:')))
  assert.equal(host.logs('db.mjs').find((line) => line.text.startsWith('db:')).text, 'db:ERR_ACCESS_DENIED')
})

test('un script bloqué dans une boucle infinie est arrêté par le chien de garde', async (t) => {
  const { host } = setup(t, { timings: { heartbeatTimeout: 1000, watchdogInterval: 200 } })
  await host.write('boucle.mjs', "bot.on('ready', () => { while (true) {} })\n")
  await until(() => status(host, 'boucle.mjs') === 'crashed')
  assert.match(host.list()[0].error, /bloqué/)
})

test('le stockage du script est isolé par script et conservé en base', async (t) => {
  const { host, db } = setup(t)
  await host.write('memoire.mjs', "bot.on('ready', async () => { await bot.store.set('a', { n: 1 }); bot.log('v:' + JSON.stringify(await bot.store.get('a'))); try { await bot.store.set('mauvaise cle!', 1) } catch (e) { bot.log('err:' + e.message) } })\n")
  await until(() => host.logs('memoire.mjs').some((line) => line.text.startsWith('err:')))
  assert.ok(host.logs('memoire.mjs').some((line) => line.text === 'v:{"n":1}'))
  assert.deepEqual(db.kv.get('script:memoire.mjs', 'a'), { n: 1 })
  host.remove('memoire.mjs')
  assert.equal(db.kv.get('script:memoire.mjs', 'a'), null, 'le stockage est supprimé avec le script')
})

test('un script peut déclarer une commande slash, répondre et utiliser l’IA', async (t) => {
  const { host, changes } = setup(t, { assist: { available: true, generateText: async (prompt) => 'IA a dit : ' + prompt.slice(0, 20) } })
  await host.write('cmd.mjs', "bot.command('resume', 'Résume', async (ctx) => { await ctx.reply(await bot.ai.ask('Texte : ' + ctx.text) + ' / ' + ctx.user.name) }, { option: { name: 'texte', description: 'Le texte' } })\nbot.command('ping', 'Réservée', async () => {})\n")
  await until(() => host.hook.commands().length === 1)
  const [command] = host.hook.commands()
  assert.equal(command.name, 'resume')
  assert.equal(command.options[0].name, 'texte')
  assert.ok(changes.length >= 1, 'les commandes sont ré-enregistrées')

  const replies = []
  const interaction = {
    id: 'i1', commandName: 'resume', isChatInputCommand: () => true, user: { id: 'u1', username: 'anna' }, member: { displayName: 'Anna' },
    channelId: 'c', guildId: 'g', options: { getString: () => 'bonjour' },
    deferReply: async () => {}, editReply: async (payload) => { replies.push(payload.content) }, followUp: async () => {},
  }
  assert.equal(await host.hook.onInteraction(interaction), true)
  await until(() => replies.length === 1)
  assert.equal(replies[0], 'IA a dit : Texte : bonjour / Anna')
  assert.equal(await host.hook.onInteraction({ ...interaction, commandName: 'inconnue' }), false)
})

test('un script qui plante au démarrage est marqué en erreur avec le message', async (t) => {
  const { host } = setup(t)
  await host.write('plante.mjs', "throw new Error('oups au démarrage')\n")
  await until(() => status(host, 'plante.mjs') === 'crashed')
  assert.match(host.list()[0].error, /oups au démarrage/)
})

test('désactivés, les scripts ne tournent pas et ne reçoivent rien', async (t) => {
  const { host, settings } = setup(t, { enabled: false })
  await host.write('inactif.mjs', "bot.on('message', async (m) => { await m.reply('non') })\n")
  assert.equal(status(host, 'inactif.mjs'), 'inactive')
  assert.deepEqual(host.hook.commands(), [])
  const replies = []
  host.hook.onMessage(fakeMessage('salut', replies))
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(replies.length, 0)

  settings.set('scripts_enabled', true)
  await until(() => status(host, 'inactif.mjs') === 'running')
  settings.set('scripts_enabled', false)
  await until(() => status(host, 'inactif.mjs') === 'inactive')
})

test('arrêter, redémarrer et supprimer un script', async (t) => {
  const { host } = setup(t)
  await host.write('vie.mjs', "bot.on('message', () => {})\n")
  await until(() => status(host, 'vie.mjs') === 'running')
  host.setEnabled('vie.mjs', false)
  await until(() => status(host, 'vie.mjs') === 'stopped')
  host.setEnabled('vie.mjs', true)
  await until(() => status(host, 'vie.mjs') === 'running')
  host.remove('vie.mjs')
  assert.deepEqual(host.list(), [])
})
