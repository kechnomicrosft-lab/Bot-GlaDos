import { api, getBot, setBot } from './api.js'
import { h, mount, toast } from './dom.js'
import { botsPage } from './pages/bots.js'
import { codePage } from './pages/code.js'
import { dashboardPage } from './pages/dashboard.js'
import { helpPage } from './pages/help.js'
import { logsPage } from './pages/logs.js'
import { memoryPage } from './pages/memory.js'
import { moderationPage } from './pages/moderation.js'
import { personalitiesPage } from './pages/personalities.js'
import { quickPage, settingsPage } from './pages/settings.js'

const pages = [dashboardPage, botsPage, quickPage, settingsPage, personalitiesPage, moderationPage, memoryPage, codePage, logsPage, helpPage]
const root = document.querySelector('#app')
let cleanup = null

function loginScreen() {
  const input = h('input', { type: 'password', placeholder: 'Jeton d’accès', autocomplete: 'current-password' })
  const submit = async () => {
    const response = await fetch('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: input.value }) })
    if (response.ok) location.reload()
    else toast((await response.json().catch(() => ({}))).error ?? 'Échec de la connexion.', true)
  }
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') submit() })
  mount(root, h('div', { class: 'card login stack' },
    h('h1', {}, 'Discord Bot Host'),
    h('p', { class: 'muted' }, 'Saisis le jeton d’accès affiché dans les journaux du conteneur au premier démarrage.'),
    input, h('button', { class: 'primary', onclick: submit }, 'Se connecter')))
}

const STATE_DOT = { online: '🟢', connecting: '🟡', idle: '⚪', 'needs-token': '🔴', error: '🔴' }

async function loadBots() {
  const { bots } = await api('bots')
  if (!bots.some((bot) => bot.id === getBot())) setBot('main')
  return bots
}

function botSelector(view) {
  const select = h('select', { class: 'bot-select', 'aria-label': 'Bot affiché' })
  const draw = async () => {
    const bots = await loadBots().catch(() => [])
    select.replaceChildren(...bots.map((bot) => h('option', { value: bot.id, selected: bot.id === getBot() }, (STATE_DOT[bot.state] ?? '⚪') + ' ' + bot.name)),
      h('option', { value: '__manage' }, '＋ Gérer les bots…'))
  }
  select.addEventListener('change', () => {
    if (select.value === '__manage') {
      location.hash = '#/bots'
      draw()
      return
    }
    setBot(select.value)
    route(view)
  })
  window.addEventListener('bots-changed', draw)
  draw()
  return select
}

function shell() {
  const content = h('main', { class: 'main' })
  const view = { content }
  const nav = h('nav', { class: 'nav' },
    h('div', { class: 'brand' }, h('div', { class: 'logo' }, '🤖'), h('span', {}, 'Bot Host')),
    botSelector(view),
    pages.map((page) => h('a', { href: '#/' + page.id, 'data-page': page.id }, h('span', {}, page.icon), page.label)))
  view.nav = nav
  mount(root, h('div', { class: 'shell' }, nav, content))
  return view
}

async function route(view) {
  const [id, ...params] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')
  const page = pages.find((entry) => entry.id === id) ?? dashboardPage
  for (const link of view.nav.querySelectorAll('a')) link.classList.toggle('active', link.dataset.page === page.id)
  cleanup?.()
  cleanup = null
  try {
    cleanup = await page.render(view.content, params)
  } catch (error) {
    if (error.status === 401) return loginScreen()
    mount(view.content, h('div', { class: 'alert error' }, 'Impossible de charger cette page : ' + error.message))
  }
}

async function start() {
  const auth = await fetch('api/auth').then((response) => response.json()).catch(() => null)
  if (auth && !auth.authenticated) return loginScreen()
  await api('bots').catch((error) => { if (error.status === 401) throw error })
  const view = shell()
  window.addEventListener('hashchange', () => route(view))
  await route(view)
}

start().catch(() => loginScreen())
