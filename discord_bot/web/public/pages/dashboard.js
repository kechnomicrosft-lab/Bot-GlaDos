import { api } from '../api.js'
import { formatDuration, formatTime, h, mount, toast } from '../dom.js'

const STATES = {
  online: ['ok', 'En ligne'], connecting: ['warn', 'Connexion…'], idle: ['', 'Arrêté'],
  error: ['err', 'Erreur'], 'needs-token': ['err', 'Jeton manquant'],
}

function stat(title, value, detail) {
  return h('div', { class: 'card' }, h('div', { class: 'muted small' }, title), h('div', { class: 'big' }, value), detail ? h('div', { class: 'small muted' }, detail) : null)
}

export const dashboardPage = {
  id: 'dashboard', label: 'Tableau de bord', icon: '🏠',
  async render(container) {
    let alive = true
    const draw = async () => {
      const [status, { events }] = await Promise.all([api('status'), api('logs?limit=8')])
      if (!alive) return
      const [tone, label] = STATES[status.discord.state] ?? ['', status.discord.state]
      const guilds = status.discord.guilds

      mount(container,
        h('div', { class: 'row between' },
          h('div', {}, h('h1', {}, status.botName), h('div', { class: 'sub' }, 'Version ' + status.version + ' · actif depuis ' + formatDuration(status.uptimeSeconds))),
          h('span', { class: 'pill ' + tone }, label)),
        status.warnings.map((warning) => h('div', { class: 'alert ' + warning.level },
          h('span', {}, warning.message),
          warning.link ? h('a', { href: warning.link }, 'Corriger') : null,
          warning.action === 'restart' ? h('button', { onclick: restart }, 'Redémarrer ce bot') : null)),
        h('div', { class: 'grid' },
          stat('Compte Discord', status.discord.tag ?? '—', guilds.length + ' serveur' + (guilds.length > 1 ? 's' : '')),
          stat('Intelligence artificielle', status.ai.available ? 'Prête' : 'Non configurée', 'Fournisseur : ' + status.ai.provider),
          stat('Vocal', status.voice.enabled ? (status.voice.stt && status.voice.tts ? 'Prêt' : 'Incomplet') : 'Désactivé',
            status.voice.sessions + ' session' + (status.voice.sessions > 1 ? 's' : '') + ' en cours'),
          stat('Discussion', status.conversation.humanMode ? 'Naturelle' : 'Sur mention', 'Niveau de présence : ' + status.conversation.presenceLevel + '/5')),
        h('div', { class: 'card', style: 'margin-bottom:16px' },
          h('div', { class: 'row between' }, h('h2', {}, 'Vérifier la configuration'),
            h('button', { onclick: testAi }, 'Tester l’IA')),
          h('div', { class: 'muted small', id: 'test-result' }, 'Envoie une requête de test au fournisseur d’IA choisi.')),
        h('div', { class: 'card', style: 'margin-bottom:16px' }, h('h2', {}, 'Serveurs'),
          guilds.length ? guilds.map((guild) => h('div', { class: 'guild', style: 'margin-bottom:8px' },
            guild.icon ? h('img', { src: guild.icon, alt: '' }) : h('div', { class: 'ph' }, guild.name[0]),
            h('div', {}, h('div', {}, guild.name), h('div', { class: 'small muted' }, guild.members + ' membres'))))
            : h('div', { class: 'empty' }, 'Aucun serveur. Invite le bot grâce à la page Aide.')),
        h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h2', {}, 'Activité récente'), h('a', { href: '#/logs' }, 'Tout voir')),
          events.length ? h('table', {}, events.map((event) => h('tr', {},
            h('td', { class: 'muted small', style: 'white-space:nowrap' }, formatTime(event.at)),
            h('td', {}, h('span', { class: 'pill ' + (event.level === 'error' ? 'err' : event.level === 'warn' ? 'warn' : '') }, event.kind)),
            h('td', {}, event.message)))) : h('div', { class: 'empty' }, 'Rien pour le moment.')))
    }

    async function testAi() {
      const target = container.querySelector('#test-result')
      target.textContent = 'Test en cours…'
      const result = await api('test-ai', { method: 'POST' }).catch((error) => ({ ok: false, message: error.message }))
      target.textContent = result.ok ? 'Réponse reçue en ' + result.milliseconds + ' ms (' + result.provider + ').' : result.message
      target.style.color = result.ok ? 'var(--ok)' : 'var(--err)'
    }

    async function restart() {
      const { botId } = await api('status')
      await api('bots/' + botId + '/restart', { method: 'POST' }).catch((error) => toast(error.message, true))
      toast('Redémarrage du bot…')
      setTimeout(() => draw().catch(() => {}), 1500)
    }

    await draw()
    const timer = setInterval(() => draw().catch(() => {}), 10000)
    return () => { alive = false; clearInterval(timer) }
  },
}
