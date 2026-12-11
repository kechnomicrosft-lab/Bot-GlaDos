import { pathToFileURL } from 'node:url'

const [scriptPath, scriptName] = process.argv.slice(2)
const handlers = { message: [], ready: [] }
const commands = new Map()
const pending = new Map()
let sequence = 0

const send = (message) => { if (process.connected) process.send(message) }

function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('Délai dépassé pour ' + method))
    }, 20_000)
    pending.set(id, { resolve, reject, timer })
    send({ type: 'rpc', id, method, params })
  })
}

const log = (...parts) => send({ type: 'log', level: 'info', text: parts.map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(' ').slice(0, 500) })

function wrapMessage(payload) {
  return Object.freeze({
    ...payload,
    reply: (text) => rpc('reply', { messageId: payload.id, text: String(text) }),
    react: (emoji) => rpc('react', { messageId: payload.id, emoji: String(emoji) }),
    send: (text) => rpc('send', { channelId: payload.channelId, text: String(text) }),
  })
}

const bot = Object.freeze({
  name: scriptName,
  on(event, handler) {
    if (!handlers[event]) throw new Error('Événement inconnu : ' + event + ' (message, ready)')
    if (typeof handler !== 'function') throw new TypeError('Le gestionnaire doit être une fonction.')
    handlers[event].push(handler)
  },
  command(name, description, handler, options = {}) {
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error('Nom de commande invalide : minuscules, chiffres, - et _ (32 max).')
    if (typeof handler !== 'function') throw new TypeError('Le gestionnaire doit être une fonction.')
    commands.set(name, { description: String(description).slice(0, 100), handler, option: options.option ?? null })
  },
  ai: Object.freeze({ ask: (prompt) => rpc('ai.ask', { prompt: String(prompt) }) }),
  store: Object.freeze({
    get: (key) => rpc('store.get', { key }),
    set: (key, value) => rpc('store.set', { key, value }),
    delete: (key) => rpc('store.delete', { key }),
  }),
  log,
})
globalThis.bot = bot

process.on('message', async (message) => {
  if (message.type === 'rpc-result') {
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.ok) entry.resolve(message.value)
    else entry.reject(new Error(message.error))
    return
  }
  if (message.type === 'event') {
    for (const handler of handlers[message.event] ?? []) {
      try {
        await handler(message.event === 'message' ? wrapMessage(message.payload) : message.payload)
      } catch (error) {
        send({ type: 'log', level: 'error', text: ('Erreur dans le gestionnaire : ' + (error?.message ?? error)).slice(0, 500) })
      }
    }
    send({ type: 'ack' })
    return
  }
  if (message.type === 'command') {
    const command = commands.get(message.name)
    if (!command) return
    const context = Object.freeze({
      user: message.user, channelId: message.channelId, guildId: message.guildId, text: message.text,
      reply: (text) => rpc('command-reply', { interactionId: message.interactionId, text: String(text) }),
    })
    try {
      await command.handler(context)
    } catch (error) {
      send({ type: 'log', level: 'error', text: ('Erreur dans la commande /' + message.name + ' : ' + (error?.message ?? error)).slice(0, 500) })
      await rpc('command-reply', { interactionId: message.interactionId, text: 'La commande a échoué.' }).catch(() => {})
    }
  }
})

process.on('uncaughtException', (error) => {
  send({ type: 'fatal', message: String(error?.message ?? error).slice(0, 300) })
  setTimeout(() => process.exit(1), 50)
})
process.on('unhandledRejection', (error) => send({ type: 'log', level: 'error', text: ('Promesse rejetée : ' + (error?.message ?? error)).slice(0, 500) }))

setInterval(() => send({ type: 'heartbeat' }), 2000)

try {
  await import(pathToFileURL(scriptPath).href)
  send({
    type: 'hello',
    events: Object.entries(handlers).filter(([, list]) => list.length).map(([event]) => event),
    commands: [...commands].map(([name, command]) => ({ name, description: command.description, option: command.option })),
  })
  for (const handler of handlers.ready) await Promise.resolve(handler({})).catch(() => {})
} catch (error) {
  send({ type: 'fatal', message: String(error?.message ?? error).slice(0, 300) })
  setTimeout(() => process.exit(1), 50)
}
