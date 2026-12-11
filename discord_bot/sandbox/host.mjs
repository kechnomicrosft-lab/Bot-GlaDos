import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const NAME = /^[a-z0-9][a-z0-9_-]{0,40}\.mjs$/
const MAX_SCRIPT_BYTES = 200 * 1024
const MAX_STORE_VALUE = 50_000
const MAX_STORE_KEYS = 200
const LOG_LIMIT = 200
const clip = (text, max) => String(text ?? '').slice(0, max)

export function createScriptHost({
  settings, db, assist, scriptsDir, appDir, runnerPath, reserved = () => [], onCommandsChanged = () => {},
  timings = {}, now = Date.now,
}) {
  const heartbeatTimeout = timings.heartbeatTimeout ?? 10_000
  const watchdogInterval = timings.watchdogInterval ?? 2_000
  const restartDelay = timings.restartDelay ?? 1_000
  const procs = new Map()
  const messages = new Map()
  const interactions = new Map()
  let client = null
  let watchdog = null
  const supported = process.allowedNodeEnvironmentFlags.has('--permission')

  mkdirSync(scriptsDir, { recursive: true })
  const manifest = join(scriptsDir, 'package.json')
  if (!existsSync(manifest)) writeFileSync(manifest, '{"type":"module","private":true}\n')

  const enabledFlag = (name) => db.kv.get('scripts', 'enabled:' + name, true)
  const active = () => settings.get('scripts_enabled') && supported

  function pushLog(proc, level, text) {
    proc.logs.push({ at: now(), level, text: clip(text, 500) })
    if (proc.logs.length > LOG_LIMIT) proc.logs.shift()
    const minute = Math.floor(now() / 60_000)
    if (proc.logMinute !== minute) { proc.logMinute = minute; proc.logCount = 0 }
    if (++proc.logCount <= 30 && level !== 'stdout') db.log('script', level === 'error' ? 'error' : 'info', proc.name + ' : ' + clip(text, 300))
  }

  function limit(proc, kind, max, windowMs) {
    const t = now()
    const bucket = (proc.buckets[kind] ??= [])
    while (bucket.length && t - bucket[0] > windowMs) bucket.shift()
    if (bucket.length >= max) throw new Error('Trop d’actions en peu de temps : ralentis.')
    bucket.push(t)
  }

  async function handleRpc(proc, message) {
    const respond = (ok, payload) => {
      if (proc.child?.connected) proc.child.send({ type: 'rpc-result', id: message.id, ok, ...(ok ? { value: payload } : { error: payload }) })
    }
    const params = message.params ?? {}
    try {
      switch (message.method) {
        case 'reply': {
          limit(proc, 'send', 10, 10_000)
          const target = messages.get(params.messageId)
          if (!target) throw new Error('Message trop ancien pour répondre.')
          const sent = await target.reply({ content: clip(params.text, 2000), allowedMentions: { parse: [], repliedUser: false } })
          return respond(true, sent.id)
        }
        case 'send': {
          limit(proc, 'send', 10, 10_000)
          const channel = client?.channels.cache.get(String(params.channelId))
          if (!channel?.send || !channel.guildId) throw new Error('Salon introuvable.')
          const sent = await channel.send({ content: clip(params.text, 2000), allowedMentions: { parse: [] } })
          return respond(true, sent.id)
        }
        case 'react': {
          limit(proc, 'send', 10, 10_000)
          const target = messages.get(params.messageId)
          if (!target) throw new Error('Message trop ancien pour réagir.')
          await target.react(clip(params.emoji, 64))
          return respond(true, true)
        }
        case 'ai.ask': {
          limit(proc, 'ai', 3, 10_000)
          if (!assist.available) throw new Error('Aucun fournisseur d’IA configuré.')
          return respond(true, clip(await assist.generateText(clip(params.prompt, 4000), 'Script ' + proc.name), 4000))
        }
        case 'store.get':
          return respond(true, db.kv.get('script:' + proc.name, clip(params.key, 64), null))
        case 'store.set': {
          const key = String(params.key ?? '')
          if (!/^[\w.-]{1,64}$/.test(key)) throw new Error('Clé invalide (64 caractères : lettres, chiffres, _ . -).')
          const serialized = JSON.stringify(params.value ?? null)
          if (serialized.length > MAX_STORE_VALUE) throw new Error('Valeur trop volumineuse.')
          const scope = 'script:' + proc.name
          if (db.kv.get(scope, key, undefined) === undefined && db.kv.list(scope).length >= MAX_STORE_KEYS) throw new Error('Trop de clés enregistrées.')
          db.kv.set(scope, key, params.value ?? null)
          return respond(true, true)
        }
        case 'store.delete':
          db.kv.delete('script:' + proc.name, clip(params.key, 64))
          return respond(true, true)
        case 'command-reply': {
          const entry = interactions.get(params.interactionId)
          if (!entry) throw new Error('La commande a expiré.')
          const content = clip(params.text, 2000)
          if (!entry.replied) { entry.replied = true; await entry.interaction.editReply({ content, allowedMentions: { parse: [] } }) }
          else await entry.interaction.followUp({ content, allowedMentions: { parse: [] } })
          return respond(true, true)
        }
        default:
          throw new Error('Méthode inconnue.')
      }
    } catch (error) {
      respond(false, error.message)
    }
  }

  function onChildMessage(proc, message) {
    switch (message.type) {
      case 'hello': {
        proc.status = 'running'
        proc.error = null
        proc.events = new Set(message.events ?? [])
        const before = JSON.stringify(proc.commands)
        proc.commands = (message.commands ?? []).filter((command) => !reserved().includes(command.name))
        if (JSON.stringify(proc.commands) !== before) onCommandsChanged()
        return
      }
      case 'heartbeat': proc.lastBeat = now(); return
      case 'ack': proc.inflight = Math.max(0, proc.inflight - 1); return
      case 'log': pushLog(proc, message.level === 'error' ? 'error' : 'info', message.text); return
      case 'fatal':
        proc.status = 'crashed'
        proc.error = clip(message.message, 300)
        pushLog(proc, 'error', 'Arrêt : ' + proc.error)
        return
      case 'rpc': void handleRpc(proc, message); return
      default:
    }
  }

  function start(name) {
    if (!supported || !NAME.test(name) || procs.get(name)?.child) return false
    const file = join(scriptsDir, name)
    if (!existsSync(file)) return false
    const previous = procs.get(name)
    const proc = {
      name, status: 'starting', error: null, child: null, lastBeat: now(), events: new Set(), commands: previous?.commands ?? [],
      logs: previous?.logs ?? [], buckets: {}, inflight: 0, crashes: previous?.crashes ?? [], stopping: false, logCount: 0, logMinute: 0,
    }
    procs.set(name, proc)
    const env = { NODE_NO_WARNINGS: '1' }
    if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
    const child = spawn(process.execPath, [
      '--permission', '--allow-fs-read=' + appDir, '--allow-fs-read=' + scriptsDir, '--max-old-space-size=96', runnerPath, file, name,
    ], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true })
    proc.child = child
    child.on('message', (message) => onChildMessage(proc, message))
    for (const [stream, level] of [[child.stdout, 'stdout'], [child.stderr, 'error']]) {
      let buffer = ''
      stream.on('data', (chunk) => {
        buffer += chunk
        const lines = buffer.split('\n')
        buffer = lines.pop()
        for (const line of lines.slice(0, 20)) if (line.trim()) pushLog(proc, level, line)
      })
    }
    child.on('exit', (code) => {
      proc.child = null
      if (proc.stopping) { proc.status = 'stopped'; return }
      const t = now()
      proc.crashes = [...proc.crashes.filter((at) => t - at < 5 * 60_000), t]
      if (proc.status !== 'crashed') { proc.status = 'crashed'; proc.error = proc.error ?? 'Le script s’est arrêté (code ' + code + ').' }
      if (proc.crashes.length >= 4) {
        proc.error = 'Arrêté après plusieurs plantages. Corrige le script puis redémarre-le.'
        pushLog(proc, 'error', proc.error)
        return
      }
      if (active() && enabledFlag(name)) {
        const delay = restartDelay * 2 ** (proc.crashes.length - 1)
        const timer = setTimeout(() => { if (procs.get(name) === proc && !proc.child && active() && enabledFlag(name)) start(name) }, delay)
        timer.unref?.()
      }
    })
    return true
  }

  function stop(name) {
    const proc = procs.get(name)
    if (!proc?.child) return
    proc.stopping = true
    proc.child.kill('SIGKILL')
    if (proc.commands.length) { proc.commands = []; onCommandsChanged() }
  }

  function restart(name) {
    const proc = procs.get(name)
    if (proc) proc.crashes = []
    stop(name)
    const attempt = () => { if (active() && enabledFlag(name)) start(name) }
    if (proc?.child) proc.child.once('exit', () => setTimeout(attempt, 50))
    else attempt()
  }

  function startAll() {
    if (!active()) return
    for (const entry of readdirSync(scriptsDir)) if (NAME.test(entry) && enabledFlag(entry)) start(entry)
    clearInterval(watchdog)
    watchdog = setInterval(() => {
      for (const proc of procs.values()) {
        if (proc.child && proc.status === 'running' && now() - proc.lastBeat > heartbeatTimeout) {
          proc.error = 'Script bloqué (boucle infinie ?) : arrêté.'
          proc.status = 'crashed'
          pushLog(proc, 'error', proc.error)
          proc.child.kill('SIGKILL')
        }
      }
    }, watchdogInterval)
    watchdog.unref?.()
  }

  function stopAll() {
    clearInterval(watchdog)
    for (const name of procs.keys()) stop(name)
  }

  settings.onChange((key) => {
    if (key !== 'scripts_enabled') return
    if (settings.get('scripts_enabled')) startAll()
    else stopAll()
    onCommandsChanged()
  })

  function checkSyntax(content) {
    return new Promise((resolve) => {
      const temporary = join(scriptsDir, '.check-' + Math.random().toString(36).slice(2) + '.mjs')
      writeFileSync(temporary, content)
      execFile(process.execPath, ['--check', temporary], { timeout: 10_000, windowsHide: true }, (error, _stdout, stderr) => {
        rmSync(temporary, { force: true })
        if (!error) return resolve(null)
        const lines = String(stderr).split(/\r?\n/)
        const line = Number(/:(\d+)\s*$/.exec(lines[0] ?? '')?.[1]) || null
        const message = lines.find((entry) => /Error:/.test(entry)) ?? 'Erreur de syntaxe.'
        resolve({ line, message: clip(message, 300) })
      })
    })
  }

  const api = {
    supported,
    list() {
      return readdirSync(scriptsDir).filter((entry) => NAME.test(entry)).sort().map((name) => {
        const proc = procs.get(name)
        const enabled = enabledFlag(name)
        return {
          name, enabled, size: statSync(join(scriptsDir, name)).size,
          status: !active() ? 'inactive' : !enabled ? 'stopped' : proc?.status ?? 'stopped',
          error: proc?.error ?? null,
          commands: proc?.commands.map((command) => command.name) ?? [],
        }
      })
    },

    read(name) {
      if (!NAME.test(name) || !existsSync(join(scriptsDir, name))) throw new Error('Script introuvable.')
      return readFileSync(join(scriptsDir, name), 'utf8')
    },

    async write(name, content) {
      if (!NAME.test(name)) throw new Error('Nom invalide : minuscules, chiffres, - et _, extension .mjs.')
      if (typeof content !== 'string') throw new Error('Contenu invalide.')
      if (Buffer.byteLength(content) > MAX_SCRIPT_BYTES) throw new Error('Script trop volumineux (200 Ko maximum).')
      const problem = await checkSyntax(content)
      if (problem) return { ok: false, error: problem.message, line: problem.line }
      writeFileSync(join(scriptsDir, name), content)
      db.log('script', 'info', name + ' enregistré.')
      if (procs.get(name)?.child) restart(name)
      else if (active() && enabledFlag(name)) start(name)
      return { ok: true }
    },

    remove(name) {
      if (!NAME.test(name)) throw new Error('Script introuvable.')
      stop(name)
      procs.delete(name)
      rmSync(join(scriptsDir, name), { force: true })
      db.kv.delete('scripts', 'enabled:' + name)
      for (const entry of db.kv.list('script:' + name)) db.kv.delete('script:' + name, entry.key)
      onCommandsChanged()
    },

    setEnabled(name, enabled) {
      if (!NAME.test(name) || !existsSync(join(scriptsDir, name))) throw new Error('Script introuvable.')
      db.kv.set('scripts', 'enabled:' + name, Boolean(enabled))
      if (enabled) restart(name)
      else stop(name)
    },

    restart(name) {
      if (!NAME.test(name) || !existsSync(join(scriptsDir, name))) throw new Error('Script introuvable.')
      db.kv.set('scripts', 'enabled:' + name, true)
      restart(name)
    },

    logs: (name) => procs.get(name)?.logs ?? [],
    startAll,
    stopAll,

    hook: {
      commands() {
        if (!active()) return []
        const seen = new Set(reserved())
        const result = []
        for (const proc of procs.values()) {
          for (const command of proc.commands) {
            if (seen.has(command.name)) continue
            seen.add(command.name)
            result.push({
              name: command.name, description: command.description || 'Commande personnalisée', dm_permission: false,
              ...(command.option ? { options: [{ type: 3, name: /^[a-z0-9_-]{1,32}$/.test(command.option.name ?? '') ? command.option.name : 'texte', description: clip(command.option.description ?? 'Texte', 100), required: false, max_length: 500 }] } : {}),
            })
          }
        }
        return result
      },

      onReady(readyClient) {
        client = readyClient
        startAll()
      },

      onMessage(message) {
        if (!active() || !message.guildId || message.author.bot || message.webhookId || message.system) return
        let cached = false
        for (const proc of procs.values()) {
          if (!proc.child || proc.status !== 'running' || !proc.events.has('message') || proc.inflight >= 100) continue
          if (!cached) {
            messages.set(message.id, message)
            if (messages.size > 300) messages.delete(messages.keys().next().value)
            cached = true
          }
          proc.inflight++
          proc.child.send({
            type: 'event', event: 'message',
            payload: {
              id: message.id, content: clip(message.content, 2000), channelId: message.channelId, guildId: message.guildId,
              author: { id: message.author.id, name: message.member?.displayName ?? message.author.displayName },
              mentionsBot: Boolean(client?.user && message.mentions?.users?.has(client.user.id)),
              attachments: message.attachments?.size ?? 0, createdAt: message.createdTimestamp,
            },
          })
        }
      },

      async onInteraction(interaction) {
        if (!interaction.isChatInputCommand?.() || !active()) return false
        const proc = [...procs.values()].find((entry) => entry.child && entry.commands.some((command) => command.name === interaction.commandName))
        if (!proc) return false
        await interaction.deferReply()
        const interactionId = interaction.id
        const entry = { interaction, replied: false }
        interactions.set(interactionId, entry)
        const timer = setTimeout(() => {
          interactions.delete(interactionId)
          if (!entry.replied) interaction.editReply('Le script n’a pas répondu à temps.').catch(() => {})
        }, 15_000)
        timer.unref?.()
        const option = proc.commands.find((command) => command.name === interaction.commandName)?.option
        proc.child.send({
          type: 'command', name: interaction.commandName, interactionId,
          text: interaction.options?.getString?.(/^[a-z0-9_-]{1,32}$/.test(option?.name ?? '') ? option.name : 'texte') ?? '',
          user: { id: interaction.user.id, name: interaction.member?.displayName ?? interaction.user.username },
          channelId: interaction.channelId, guildId: interaction.guildId,
        })
        return true
      },
    },
  }
  return api
}
