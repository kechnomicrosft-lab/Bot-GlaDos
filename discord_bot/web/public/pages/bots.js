import { api, getBot, setBot } from '../api.js'
import { h, mount, toast } from '../dom.js'

const STATES = {
  online: ['ok', 'En ligne'], connecting: ['warn', 'Connexion…'], idle: ['', 'Arrêté'], error: ['err', 'Erreur'], 'needs-token': ['err', 'Jeton manquant'],
}

export const botsPage = {
  id: 'bots', label: 'Bots', icon: '🤖',
  async render(container) {
    let alive = true
    const draw = async () => {
      const { bots } = await api('bots')
      if (!alive) return
      const nameInput = h('input', { type: 'text', maxlength: 32, placeholder: 'Nom du nouveau bot (par exemple Wheatley)' })
      const copySelect = h('select', {}, h('option', { value: '' }, 'Réglages par défaut'),
        bots.map((bot) => h('option', { value: bot.id }, 'Copier les réglages de ' + bot.name)))

      const act = async (bot, verb) => {
        const result = await api('bots/' + bot.id + '/' + verb, { method: 'POST' }).catch((error) => ({ error: error.message }))
        if (result.error) toast(result.error, true)
        else toast(verb === 'stop' ? 'Bot arrêté.' : 'Bot démarré.')
        window.dispatchEvent(new Event('bots-changed'))
        setTimeout(draw, 800)
      }
      const open = (bot, hash) => {
        setBot(bot.id)
        window.dispatchEvent(new Event('bots-changed'))
        location.hash = hash
      }
      const remove = async (bot) => {
        if (!confirm('Supprimer « ' + bot.name + ' » ? Ses réglages, sa mémoire, ses décisions de modération et ses scripts seront effacés.')) return
        const result = await api('bots/' + bot.id, { method: 'DELETE' }).catch((error) => ({ error: error.message }))
        if (result.error) return toast(result.error, true)
        if (getBot() === bot.id) setBot('main')
        window.dispatchEvent(new Event('bots-changed'))
        toast('Bot supprimé.')
        draw()
      }
      const create = async () => {
        const result = await api('bots', { method: 'POST', body: { name: nameInput.value, copyFrom: copySelect.value } }).catch((error) => ({ error: error.message }))
        if (result.error) return toast(result.error, true)
        setBot(result.id)
        window.dispatchEvent(new Event('bots-changed'))
        toast('Bot créé. Renseigne maintenant son jeton Discord.')
        location.hash = '#/settings/general'
      }
      const restartApp = async () => {
        if (!confirm('Redémarrer toute l’application ? Tous les bots seront interrompus quelques secondes.')) return
        await api('restart', { method: 'POST' })
        toast('Redémarrage en cours… Si l’app ne revient pas dans une minute, relance-la depuis Home Assistant.')
      }

      mount(container,
        h('h1', {}, 'Bots'),
        h('div', { class: 'sub' }, 'Héberge plusieurs bots Discord dans la même application. Chacun a son jeton, son nom, sa personnalité et ses réglages ; les moteurs d’IA et de voix sont partagés.'),
        h('div', { class: 'stack' }, bots.map((bot) => {
          const [tone, label] = STATES[bot.state] ?? ['', bot.state]
          const running = bot.state === 'online' || bot.state === 'connecting'
          return h('div', { class: 'card' },
            h('div', { class: 'row between' },
              h('div', {}, h('h2', { style: 'margin:0' }, bot.name + (bot.id === getBot() ? ' · affiché' : '')),
                h('div', { class: 'small muted' }, (bot.tag ?? 'non connecté') + ' · ' + bot.guilds + ' serveur' + (bot.guilds > 1 ? 's' : '') +
                  (bot.humanMode ? ' · discussion naturelle' : '') + (bot.moderation ? ' · modération' : ''))),
              h('div', { class: 'row' }, bot.restartRequired ? h('span', { class: 'pill info' }, 'Redémarrage requis') : null, h('span', { class: 'pill ' + tone }, label))),
            h('div', { class: 'row', style: 'margin-top:12px' },
              h('button', { class: 'primary', onclick: () => open(bot, '#/dashboard') }, 'Ouvrir'),
              h('button', { onclick: () => open(bot, '#/settings/general') }, 'Réglages'),
              running ? h('button', { onclick: () => act(bot, 'stop') }, 'Arrêter') : (bot.hasToken ? h('button', { onclick: () => act(bot, 'start') }, 'Démarrer') : null),
              running ? h('button', { onclick: () => act(bot, 'restart') }, 'Redémarrer') : null,
              bot.id !== 'main' ? h('button', { class: 'danger', onclick: () => remove(bot) }, 'Supprimer') : null))
        })),
        h('div', { class: 'card', style: 'margin-top:16px' },
          h('h2', {}, 'Ajouter un bot'),
          h('p', { class: 'muted small' }, 'Chaque bot est une application Discord distincte : crée-la sur le portail développeur Discord, active Message Content Intent, puis colle son jeton dans les réglages du nouveau bot. Les personnalités se choisissent par bot dans la page Personnalités.'),
          h('div', { class: 'stack' }, nameInput, copySelect, h('div', {}, h('button', { class: 'primary', onclick: create }, 'Créer le bot')))),
        h('div', { class: 'row', style: 'margin-top:16px' }, h('button', { class: 'danger', onclick: restartApp }, 'Redémarrer toute l’application')))
    }
    await draw()
    const timer = setInterval(() => draw().catch(() => {}), 6000)
    return () => { alive = false; clearInterval(timer) }
  },
}
