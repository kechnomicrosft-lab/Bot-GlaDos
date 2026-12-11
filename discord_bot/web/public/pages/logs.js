import { api } from '../api.js'
import { formatTime, h, mount } from '../dom.js'

export const logsPage = {
  id: 'logs', label: 'Journal', icon: '📜',
  async render(container) {
    let alive = true
    let level = ''
    const draw = async () => {
      const { events } = await api('logs?limit=200' + (level ? '&level=' + level : ''))
      if (!alive) return
      mount(container,
        h('div', { class: 'row between' }, h('div', {}, h('h1', {}, 'Journal'), h('div', { class: 'sub' }, 'Événements récents du bot (aucun contenu de message n’est enregistré).')),
          h('select', { style: 'width:auto', onchange: (event) => { level = event.target.value; draw() } },
            [['', 'Tous les niveaux'], ['error', 'Erreurs'], ['warn', 'Avertissements'], ['info', 'Informations']].map(([value, text]) => h('option', { value, selected: value === level }, text)))),
        h('div', { class: 'card' }, events.length ? h('table', {},
          h('tr', {}, h('th', {}, 'Heure'), h('th', {}, 'Module'), h('th', {}, 'Message')),
          events.map((event) => h('tr', {},
            h('td', { class: 'muted small', style: 'white-space:nowrap' }, formatTime(event.at)),
            h('td', {}, h('span', { class: 'pill ' + (event.level === 'error' ? 'err' : event.level === 'warn' ? 'warn' : '') }, event.kind)),
            h('td', {}, event.message)))) : h('div', { class: 'empty' }, 'Aucun événement.')))
    }
    await draw()
    const timer = setInterval(() => draw().catch(() => {}), 5000)
    return () => { alive = false; clearInterval(timer) }
  },
}
