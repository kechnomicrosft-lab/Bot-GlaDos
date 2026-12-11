import { api } from '../api.js'
import { h, mount, toast } from '../dom.js'
import { settingRow } from '../form.js'

async function load() {
  const [{ groups, settings }, { guilds }] = await Promise.all([api('settings'), api('guilds')])
  return { groups, settings, guilds }
}

export const settingsPage = {
  id: 'settings', label: 'Réglages', icon: '⚙️',
  async render(container, params) {
    const { groups, settings, guilds } = await load()
    const group = groups.find((entry) => entry.id === params[0]) ?? groups[0]
    const entries = settings.filter((entry) => entry.group === group.id)
    const state = { values: Object.fromEntries(settings.map((entry) => [entry.key, entry.value])) }
    const original = { ...state.values }
    const rows = []
    let errors = {}
    const bar = h('div', { class: 'savebar', hidden: true })
    const dirtyKeys = () => entries.filter((entry) => state.values[entry.key] !== original[entry.key]).map((entry) => entry.key)

    const refresh = () => {
      for (const row of rows) row.refresh()
      const dirty = dirtyKeys().length
      bar.hidden = !dirty
      mount(bar, h('div', { class: 'card' },
        h('span', { class: 'muted' }, dirty + ' modification' + (dirty > 1 ? 's' : '') + ' non enregistrée' + (dirty > 1 ? 's' : '')),
        h('button', { onclick: () => api('settings').then(() => location.reload()) }, 'Annuler'),
        h('button', { class: 'primary', onclick: save }, 'Enregistrer')))
    }
    const ctx = { guilds, get errors() { return errors }, onChange: refresh }

    async function save() {
      const values = Object.fromEntries(dirtyKeys().map((key) => [key, state.values[key]]))
      const result = await api('settings', { method: 'PUT', body: { values } }).catch((error) => ({ ok: false, errors: { _: error.message } }))
      if (!result.ok) {
        errors = result.errors ?? {}
        rows.forEach((row) => row.rerender())
        toast(errors._ ?? 'Certaines valeurs sont invalides.', true)
        return
      }
      Object.assign(original, values)
      errors = {}
      toast('Réglages enregistrés.' + (result.restartRequired ? ' Un redémarrage est nécessaire.' : ''))
      refresh()
    }

    for (const entry of entries) rows.push(settingRow(entry, state, ctx))
    mount(container,
      h('h1', {}, 'Réglages'),
      h('div', { class: 'sub' }, 'Toutes les options du bot. Les modifications sont conservées même après une mise à jour.'),
      h('div', { class: 'tabs' }, groups.map((entry) => h('a', { href: '#/settings/' + entry.id, class: entry.id === group.id ? 'active' : '' }, entry.label))),
      h('div', { class: 'card' }, rows.map((row) => row.element)),
      bar)
    refresh()
  },
}

export const quickPage = {
  id: 'quick', label: 'Réglages rapides', icon: '⚡',
  async render(container) {
    const { settings, guilds } = await load()
    const entries = settings.filter((entry) => entry.quick)
    const state = { values: Object.fromEntries(settings.map((entry) => [entry.key, entry.value])) }
    const rows = []
    let timer = null
    const pending = {}
    const ctx = {
      guilds,
      onChange(entry, value) {
        pending[entry.key] = value
        rows.forEach((row) => row.refresh())
        clearTimeout(timer)
        timer = setTimeout(async () => {
          const values = { ...pending }
          for (const key of Object.keys(pending)) delete pending[key]
          const result = await api('settings', { method: 'PUT', body: { values } }).catch((error) => ({ ok: false, errors: { _: error.message } }))
          if (result.ok) toast('Enregistré.' + (result.restartRequired ? ' Redémarrage nécessaire pour appliquer.' : ''))
          else toast(Object.values(result.errors ?? {})[0] ?? 'Valeur refusée.', true)
        }, 350)
      },
    }
    for (const entry of entries) rows.push(settingRow(entry, state, ctx))
    mount(container,
      h('h1', {}, 'Réglages rapides'),
      h('div', { class: 'sub' }, 'Les réglages les plus utiles, appliqués immédiatement.'),
      h('div', { class: 'card' }, rows.map((row) => row.element)),
      h('p', { class: 'help', style: 'margin-top:14px' }, 'Pour tout le reste (clés d’API, voix, salons, modération…), ouvre ',
        h('a', { href: '#/settings/general' }, 'Réglages'), '.'))
  },
}
