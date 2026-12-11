import { api } from '../api.js'
import { formatTime, h, mount, toast } from '../dom.js'

export const memoryPage = {
  id: 'memory', label: 'Mémoire', icon: '🧠',
  async render(container) {
    let alive = true
    const draw = async () => {
      const state = await api('memory')
      if (!alive) return
      const totals = state.totals ?? {}
      const forget = async (member) => {
        if (!confirm('Effacer tous les souvenirs de ' + member.user_name + ' ?')) return
        await api('memory/' + member.guild_id + '/' + member.user_id, { method: 'DELETE' }).catch((error) => toast(error.message, true))
        toast('Souvenirs effacés.')
        draw()
      }
      mount(container,
        h('div', { class: 'row between' },
          h('div', {}, h('h1', {}, 'Mémoire'), h('div', { class: 'sub' }, 'Ce que le bot retient durablement sur les membres, avec leur accord.')),
          h('div', { class: 'row' }, h('span', { class: 'pill ' + (state.enabled ? 'ok' : '') }, state.enabled ? 'Active' : 'Désactivée'),
            h('a', { class: 'btn', href: '#/settings/memory' }, 'Réglages'))),
        !state.enabled ? h('div', { class: 'alert info' }, h('span', {}, 'La mémoire à long terme est désactivée. Active-la dans les réglages rapides.'), h('a', { href: '#/quick' }, 'Activer')) : null,
        h('div', { class: 'grid' },
          h('div', { class: 'card' }, h('div', { class: 'muted small' }, 'Membres concernés'), h('div', { class: 'big' }, String(totals.members ?? 0))),
          h('div', { class: 'card' }, h('div', { class: 'muted small' }, 'Souvenirs conservés'), h('div', { class: 'big' }, String(totals.facts ?? 0))),
          h('div', { class: 'card' }, h('div', { class: 'muted small' }, 'Consentement'), h('div', { class: 'big' }, state.consent === 'opt-in' ? 'Sur demande' : 'Par défaut'),
            h('div', { class: 'small muted' }, state.consent === 'opt-in' ? 'Chaque membre active avec /memoire activer' : 'Actif, chaque membre peut refuser')),
          h('div', { class: 'card' }, h('div', { class: 'muted small' }, 'Conservation'), h('div', { class: 'big' }, state.retentionDays + ' j'),
            h('div', { class: 'small muted' }, 'Un souvenir non confirmé est oublié'))),
        h('div', { class: 'card' },
          h('h2', {}, 'Membres'),
          h('p', { class: 'muted small' }, 'Pour protéger la vie privée, le contenu des souvenirs n’est visible que par le membre lui-même (/memoire voir). Tu peux seulement effacer.'),
          state.members.length ? h('table', {},
            h('tr', {}, h('th', {}, 'Membre'), h('th', {}, 'Souvenirs'), h('th', {}, 'Dernière mise à jour'), h('th', {}, '')),
            state.members.map((member) => h('tr', {},
              h('td', {}, member.user_name), h('td', {}, String(member.count)), h('td', { class: 'muted small' }, formatTime(member.updated_at)),
              h('td', {}, h('button', { class: 'danger', onclick: () => forget(member) }, 'Effacer')))))
            : h('div', { class: 'empty' }, 'Aucun souvenir pour le moment.')),
        h('div', { class: 'card', style: 'margin-top:16px' },
          h('h2', {}, 'Commandes des membres'),
          h('p', {}, h('code', {}, '/memoire voir'), ' affiche ses souvenirs, ', h('code', {}, '/memoire activer'), ' autorise la mémoire, ',
            h('code', {}, '/memoire retirer'), ' oublie un souvenir précis, ', h('code', {}, '/memoire desactiver'), ' efface tout et interdit la collecte.')))
    }
    await draw()
    const timer = setInterval(() => draw().catch(() => {}), 15000)
    return () => { alive = false; clearInterval(timer) }
  },
}
