import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createPersonalities } from '../personality.mjs'
import { openDatabase } from '../storage/db.mjs'
import { runLegacyMigrations } from '../storage/migrations.mjs'
import { createSettings, SECRET_MASK } from '../storage/settings.mjs'

test('la base applique les migrations et conserve le stockage clé-valeur', () => {
  const db = openDatabase(':memory:')
  db.kv.set('script', 'compteur', { n: 3 })
  assert.deepEqual(db.kv.get('script', 'compteur'), { n: 3 })
  assert.equal(db.kv.get('script', 'absent', 'défaut'), 'défaut')
  db.kv.delete('script', 'compteur')
  assert.equal(db.kv.get('script', 'compteur'), null)
  assert.equal(db.get('SELECT MAX(version) AS v FROM schema_version').v, 2)
})

test('le journal d’événements est limité et lisible du plus récent au plus ancien', () => {
  const db = openDatabase(':memory:')
  for (let i = 0; i < 5; i++) db.log('discord', i === 4 ? 'error' : 'info', 'événement ' + i)
  const events = db.events(10)
  assert.equal(events[0].message, 'événement 4')
  assert.equal(db.events(10, { level: 'error' }).length, 1)
})

test('la transaction annule tout en cas d’erreur', () => {
  const db = openDatabase(':memory:')
  assert.throws(() => db.transaction(() => {
    db.run('INSERT INTO kv (scope, key, value) VALUES (?, ?, ?)', 'a', 'b', '1')
    throw new Error('échec')
  }))
  assert.equal(db.all('SELECT * FROM kv').length, 0)
})

test('les réglages suivent l’ordre interface > environnement > options HA > défaut', () => {
  const db = openDatabase(':memory:')
  const settings = createSettings({ db, options: { bot_name: 'DepuisOptions', presence_level: 2 }, env: { BOT_BOT_NAME: 'DepuisEnv' } })
  assert.equal(settings.get('presence_level'), 2)
  assert.equal(settings.get('bot_name'), 'DepuisEnv')
  settings.set('bot_name', 'DepuisUI')
  assert.equal(settings.get('bot_name'), 'DepuisUI')
  assert.equal(settings.get('human_mode'), false)
  settings.reset('bot_name')
  assert.equal(settings.get('bot_name'), 'DepuisEnv')
})

test('les réglages modifiés dans l’interface survivent à un redémarrage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-'))
  try {
    const first = openDatabase(join(dir, 'bot.db'))
    createSettings({ db: first }).set('presence_level', 5)
    first.close()
    const second = openDatabase(join(dir, 'bot.db'))
    assert.equal(createSettings({ db: second }).get('presence_level'), 5)
    second.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('les valeurs invalides sont refusées avec un message clair', () => {
  const settings = createSettings({ db: openDatabase(':memory:') })
  assert.throws(() => settings.set('presence_level', 9), /maximum 5/)
  assert.throws(() => settings.set('ai_provider', 'inconnu'), /choix inconnu/)
  assert.throws(() => settings.set('human_mode', 'peut-être'), /booléenne/)
  assert.throws(() => settings.get('nexiste_pas'), /inconnu/)
  const result = settings.update({ presence_level: 99, human_mode: true })
  assert.equal(result.ok, false)
  assert.ok(result.errors.presence_level)
  assert.equal(settings.get('human_mode'), false, 'rien n’est appliqué si une valeur est invalide')
})

test('les secrets sont masqués et le masque ne remplace jamais la vraie valeur', () => {
  const settings = createSettings({ db: openDatabase(':memory:') })
  settings.set('openai_api_key', 'sk-secret')
  const entry = settings.describe().find((item) => item.key === 'openai_api_key')
  assert.equal(entry.value, SECRET_MASK)
  assert.equal(entry.hasValue, true)
  assert.ok(!JSON.stringify(settings.describe()).includes('sk-secret'))
  settings.update({ openai_api_key: SECRET_MASK })
  assert.equal(settings.get('openai_api_key'), 'sk-secret')
})

test('les écouteurs reçoivent les changements sans exposer les secrets', () => {
  const settings = createSettings({ db: openDatabase(':memory:') })
  const seen = []
  settings.onChange((key, value) => seen.push([key, value]))
  settings.set('presence_level', 4)
  settings.set('discord_token', 'abc')
  assert.deepEqual(seen, [['presence_level', 4], ['discord_token', undefined]])
  assert.equal(settings.view.presence_level, 4)
  assert.equal(settings.view.inconnu, undefined)
})

test('les profils de personnalité : résolution automatique, personnalisée et par salon', () => {
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  const personalities = createPersonalities({ db, settings })
  assert.equal(personalities.resolve().id, 'ami', 'profil neutre par défaut, quel que soit le nom du bot')
  settings.set('bot_name', 'Marcel')
  assert.equal(personalities.resolve().id, 'ami')
  settings.set('personality_profile', 'profil-supprime')
  assert.equal(personalities.resolve().id, 'ami', 'un profil introuvable retombe sur le profil neutre')

  settings.set('personality_profile', 'pro')
  assert.equal(personalities.resolve().id, 'pro')

  settings.set('personality', 'Un pirate bavard.')
  assert.equal(personalities.resolve().prompt, 'Un pirate bavard.')

  const id = personalities.save({ name: 'Sarcastique léger', prompt: 'Ironique mais gentil.' })
  assert.equal(id, 'sarcastique-leger')
  settings.set('channel_personalities', '123=' + id + '\n456=inconnu')
  assert.equal(personalities.resolve('123').id, id)
  assert.equal(personalities.resolve('456').prompt, 'Un pirate bavard.')
})

test('les profils intégrés sont protégés et les profils personnels gérables', () => {
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  const personalities = createPersonalities({ db, settings })
  assert.throws(() => personalities.save({ id: 'ami', name: 'x', prompt: 'y' }), /intégré/)
  assert.throws(() => personalities.remove('ami'), /intégré/)
  const id = personalities.save({ name: 'Mon profil', prompt: 'Calme.' })
  personalities.save({ id, name: 'Mon profil 2', prompt: 'Très calme.' })
  assert.equal(personalities.get(id).name, 'Mon profil 2')
  settings.set('personality_profile', id)
  personalities.remove(id)
  assert.equal(settings.get('personality_profile'), 'ami')
  assert.equal(personalities.get(id), null)
})

test('aucun profil ni réglage ne dépend d’un personnage précis : seuls les profils génériques sont intégrés', () => {
  const db = openDatabase(':memory:')
  const settings = createSettings({ db })
  const personalities = createPersonalities({ db, settings })
  assert.deepEqual(personalities.list().filter((profile) => profile.builtin).map((profile) => profile.id).sort(), ['ami', 'gamer', 'mentor', 'pro'])
  assert.equal(settings.get('bot_name'), 'Bot')
  assert.equal(settings.get('tts_voice'), '')
})

test('migration : un ancien profil intégré devient un profil personnel et reste actif pour un bot qui portait ce nom', () => {
  const db = openDatabase(':memory:')
  db.run("INSERT INTO personalities (id, name, prompt, builtin, created_at) VALUES ('glados', 'Ancien profil', 'Sarcastique.', 1, 0)")
  const settings = createSettings({ db, options: { bot_name: 'GLaDOS' } })
  const personalities = createPersonalities({ db, settings })
  assert.equal(personalities.get('glados').builtin, false, 'devenu modifiable et supprimable')
  runLegacyMigrations({ db, settings, personalities })
  assert.equal(settings.get('personality_profile'), 'glados')
  assert.equal(personalities.resolve().prompt, 'Sarcastique.')

  settings.set('personality_profile', 'pro')
  runLegacyMigrations({ db, settings, personalities })
  assert.equal(settings.get('personality_profile'), 'pro', 'la migration ne s’exécute qu’une fois')
})

test('migration : un autre nom de bot ou un choix explicite ne sont pas modifiés', () => {
  const other = openDatabase(':memory:')
  const otherSettings = createSettings({ db: other, options: { bot_name: 'Marcel' } })
  runLegacyMigrations({ db: other, settings: otherSettings, personalities: createPersonalities({ db: other, settings: otherSettings }) })
  assert.equal(otherSettings.get('personality_profile'), 'ami')

  const explicit = openDatabase(':memory:')
  explicit.run("INSERT INTO personalities (id, name, prompt, builtin, created_at) VALUES ('glados', 'Ancien profil', 'x', 1, 0)")
  const explicitSettings = createSettings({ db: explicit, options: { bot_name: 'GLaDOS' } })
  explicitSettings.set('personality_profile', 'mentor')
  runLegacyMigrations({ db: explicit, settings: explicitSettings, personalities: createPersonalities({ db: explicit, settings: explicitSettings }) })
  assert.equal(explicitSettings.get('personality_profile'), 'mentor')
})
