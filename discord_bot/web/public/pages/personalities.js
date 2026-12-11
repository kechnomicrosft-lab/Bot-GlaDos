import { api } from '../api.js'
import { h, mount, toast } from '../dom.js'

export const personalitiesPage = {
  id: 'personalities', label: 'Personnalités', icon: '🎭',
  async render(container) {
    const draw = async (editing = null) => {
      const [{ profiles, active }, { settings }] = await Promise.all([api('personalities'), api('settings')])
      const current = settings.find((entry) => entry.key === 'personality_profile').value
      const custom = settings.find((entry) => entry.key === 'personality').value
      const nameInput = h('input', { type: 'text', maxlength: 60, value: editing?.name ?? '', placeholder: 'Nom du profil' })
      const promptInput = h('textarea', { maxlength: 1000, placeholder: 'Décris le caractère : ton, humour, manières de parler…' }, editing?.prompt ?? '')
      promptInput.value = editing?.prompt ?? ''

      const save = async () => {
        const body = { name: nameInput.value, prompt: promptInput.value }
        const result = await api(editing?.id ? 'personalities/' + editing.id : 'personalities', { method: editing?.id ? 'PUT' : 'POST', body }).catch((error) => ({ error: error.message }))
        if (result.error) return toast(result.error, true)
        toast('Profil enregistré.')
        draw()
      }
      const use = async (id) => {
        await api('settings', { method: 'PUT', body: { values: { personality_profile: id } } })
        toast('Profil activé.')
        draw()
      }
      const remove = async (profile) => {
        if (!confirm('Supprimer le profil « ' + profile.name + ' » ?')) return
        const result = await api('personalities/' + profile.id, { method: 'DELETE' }).catch((error) => ({ error: error.message }))
        if (result.error) return toast(result.error, true)
        draw()
      }

      mount(container,
        h('h1', {}, 'Personnalités'),
        h('div', { class: 'sub' }, 'Le caractère du bot. Le profil actif guide toutes ses réponses, y compris ses décisions de modération.'),
        custom ? h('div', { class: 'alert warn' }, h('span', {}, 'Une personnalité personnalisée est définie dans les réglages : elle remplace le profil choisi.'),
          h('a', { href: '#/settings/general' }, 'Modifier')) : null,
        h('div', { class: 'stack' }, profiles.map((profile) => h('div', { class: 'card' },
          h('div', { class: 'row between' },
            h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, profile.name),
              profile.builtin ? h('span', { class: 'pill' }, 'Intégré') : null,
              profile.id === active ? h('span', { class: 'pill ok' }, 'Actif') : null),
            h('div', { class: 'row' },
              profile.id !== current ? h('button', { onclick: () => use(profile.id) }, 'Utiliser') : null,
              profile.builtin ? h('button', { onclick: () => draw({ name: profile.name + ' (copie)', prompt: profile.prompt }) }, 'Dupliquer')
                : [h('button', { onclick: () => draw(profile) }, 'Modifier'), h('button', { class: 'danger', onclick: () => remove(profile) }, 'Supprimer')])),
          h('p', { class: 'muted', style: 'margin:8px 0 0' }, profile.prompt)))),
        h('div', { class: 'card', style: 'margin-top:16px' },
          h('h2', {}, editing?.id ? 'Modifier le profil' : editing ? 'Nouveau profil (copie)' : 'Créer un profil'),
          h('div', { class: 'stack' }, nameInput, promptInput,
            h('div', { class: 'row' }, h('button', { class: 'primary', onclick: save }, 'Enregistrer'),
              editing ? h('button', { onclick: () => draw() }, 'Annuler') : null))))
    }
    await draw()
  },
}
