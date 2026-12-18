export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const STORAGE_KEY = 'bothost.bot'
let currentBot = localStorage.getItem(STORAGE_KEY) || 'main'

export const getBot = () => currentBot

export function setBot(id) {
  currentBot = id || 'main'
  localStorage.setItem(STORAGE_KEY, currentBot)
}

export async function api(path, { method = 'GET', body } = {}) {
  const scoped = path.startsWith('auth') || path.startsWith('bots') ? path : path + (path.includes('?') ? '&' : '?') + 'bot=' + encodeURIComponent(currentBot)
  const response = await fetch('api/' + scoped, {
    method,
    headers: { 'X-Requested-With': 'bot-ui', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Erreur ' + response.status)
  return data
}
