import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const INGRESS_ADDRESSES = new Set(['172.30.32.2', '::ffff:172.30.32.2'])
const MAX_BODY = 1024 * 1024
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json',
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const digest = (text) => createHash('sha256').update(text).digest()
const same = (a, b) => timingSafeEqual(digest(a), digest(b))

function parseCookies(header = '') {
  const cookies = {}
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim()
  }
  return cookies
}

export function resolveAuth({ env = process.env, db }) {
  const requested = env.WEB_AUTH
  const mode = requested || (env.SUPERVISOR_TOKEN ? 'ingress' : 'token')
  if (mode !== 'token') return { mode }
  let token = env.WEB_TOKEN || db?.kv.get('web', 'token')
  let generated = false
  if (!token) {
    token = randomBytes(18).toString('base64url')
    db?.kv.set('web', 'token', token)
    generated = true
  }
  return { mode, token, generated }
}

export function createWebServer({ routes = [], auth = { mode: 'none' }, staticDirs = [join(here, 'public')], log = () => {} }) {
  const table = [...routes]
  const failures = new Map()
  const sessionValue = auth.token ? digest('ui-session:' + auth.token).toString('hex') : null

  function authorized(req) {
    if (auth.mode === 'none') return true
    if (auth.mode === 'ingress') return INGRESS_ADDRESSES.has(req.socket.remoteAddress)
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (bearer && same(bearer, auth.token)) return true
    const cookie = parseCookies(req.headers.cookie).session
    return Boolean(cookie && sessionValue && same(cookie, sessionValue))
  }

  function match(method, pathname) {
    for (const route of table) {
      if (route.method !== method) continue
      const names = []
      const regex = new RegExp('^' + route.path.replace(/:[A-Za-z]+/g, (token) => { names.push(token.slice(1)); return '([^/]+)' }) + '$')
      const found = regex.exec(pathname)
      if (found) return { route, params: Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(found[index + 1])])) }
    }
    return null
  }

  async function readBody(req) {
    const chunks = []
    let length = 0
    for await (const chunk of req) {
      length += chunk.length
      if (length > MAX_BODY) throw new HttpError(413, 'Corps de requête trop volumineux.')
      chunks.push(chunk)
    }
    if (!length) return {}
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new HttpError(400, 'JSON invalide.') }
  }

  function send(res, status, body, headers = {}) {
    const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
    res.writeHead(status, {
      'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers,
    })
    res.end(payload)
  }

  async function serveStatic(res, pathname) {
    for (const entry of staticDirs) {
      const root = typeof entry === 'string' ? entry : entry.dir
      const prefix = typeof entry === 'string' ? '' : entry.prefix
      if (prefix && !pathname.startsWith(prefix + '/')) continue
      const relative = normalize(pathname === '/' ? '/index.html' : pathname.slice(prefix.length)).replace(/^[/\\]+/, '')
      const file = join(root, relative)
      if (file !== root && !file.startsWith(root + sep)) continue
      try {
        const info = await stat(file)
        if (!info.isFile()) continue
        const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
        const csp = type.startsWith('text/html')
          ? { 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.discordapp.com; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'self'" }
          : {}
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...csp })
        res.end(await readFile(file))
        return true
      } catch { /* fichier absent : on essaie le dossier suivant */ }
    }
    return false
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local')
      const pathname = url.pathname

      if (req.method === 'POST' && pathname === '/login' && auth.mode === 'token') {
        const ip = req.socket.remoteAddress
        const recent = (failures.get(ip) ?? []).filter((at) => Date.now() - at < 60_000)
        if (recent.length >= 10) throw new HttpError(429, 'Trop de tentatives. Réessaie dans une minute.')
        const body = await readBody(req)
        if (typeof body.token !== 'string' || !same(body.token, auth.token)) {
          failures.set(ip, [...recent, Date.now()])
          throw new HttpError(401, 'Jeton incorrect.')
        }
        send(res, 200, { ok: true }, { 'Set-Cookie': 'session=' + sessionValue + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000' })
        return
      }

      if (pathname === '/api/auth') {
        send(res, 200, { mode: auth.mode, authenticated: authorized(req) }, { 'Cache-Control': 'no-store' })
        return
      }

      if (!authorized(req)) {
        if (pathname.startsWith('/api/')) throw new HttpError(401, 'Authentification requise.')
        if (auth.mode === 'token' && await serveStatic(res, pathname === '/' ? '/index.html' : pathname)) return
        throw new HttpError(403, 'Accès refusé.')
      }

      if (pathname.startsWith('/api/')) {
        const found = match(req.method, pathname)
        if (!found) throw new HttpError(404, 'Route inconnue.')
        if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'bot-ui') throw new HttpError(403, 'En-tête de sécurité manquant.')
        const body = req.method === 'GET' ? {} : await readBody(req)
        const result = await found.route.handler({ req, url, params: found.params, body, query: Object.fromEntries(url.searchParams) })
        send(res, 200, result ?? { ok: true }, { 'Cache-Control': 'no-store' })
        return
      }

      if (req.method === 'GET' && await serveStatic(res, pathname)) return
      throw new HttpError(404, 'Introuvable.')
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500
      if (status === 500) log('Erreur interne du serveur web.')
      send(res, status, { error: status === 500 ? 'Erreur interne.' : error.message }, { 'Cache-Control': 'no-store' })
    }
  })

  return {
    route(method, path, handler) { table.push({ method, path, handler }) },
    listen(port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => resolve(server.address()))
      })
    },
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()) }),
  }
}
