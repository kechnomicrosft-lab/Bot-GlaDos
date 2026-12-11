import { api } from '../api.js'
import { formatTime, h, mount, toast } from '../dom.js'

const ACTIONS = {
  warn: ['⚠️', 'Avertissement'], timeout: ['⏳', 'Exclusion temporaire'], kick: ['🚪', 'Expulsion'], ban: ['🔨', 'Bannissement'],
  unban: ['🕊️', 'Déban'], lift: ['✅', 'Levée de sanction'],
}
const STATUS = {
  pending: ['warn', 'À valider'], applied: ['ok', 'Appliqué'], dismissed: ['', 'Rejeté'], reverted: ['info', 'Annulé'], failed: ['err', 'Échec'],
}
const SOURCES = { ai: 'Analyse IA', rule: 'Règle automatique', report: 'Signalement', appeal: 'Appel', review: 'Réexamen', human: 'Modérateur' }
const FLAGS = { invite: 'invitation', 'mass-mention': 'mentions de masse', flood: 'flood', repeat: 'répétition', caps: 'majuscules', keyword: 'mot surveillé' }
const TABS = [['pending', 'À valider'], ['', 'Historique'], ['failed', 'Échecs'], ['trials', 'Procès']]
const TRIAL_STATUS = { open: ['warn', 'En cours'], judged: ['ok', 'Jugé'], cancelled: ['', 'Annulé'], deleted: ['', 'Terminé'], interrupted: ['err', 'Interrompu'] }

function trialCard(trial) {
  const [tone, label] = TRIAL_STATUS[trial.status] ?? ['', trial.status]
  return h('div', { class: 'card' },
    h('div', { class: 'row between' },
      h('div', {}, h('div', {}, h('strong', {}, 'Procès de ' + (trial.accused_name ?? trial.accused_id)), ' · demandé par ' + (trial.accuser_name ?? trial.accuser_id)),
        h('div', { class: 'small muted' }, formatTime(trial.opened_at) + ' · #' + trial.id)),
      h('span', { class: 'pill ' + tone }, label)),
    trial.reason ? h('p', { style: 'margin:10px 0 0' }, h('span', { class: 'muted' }, 'Motif invoqué : '), trial.reason) : null,
    trial.outcome ? h('p', { style: 'margin:4px 0 0' }, h('span', { class: 'muted' }, 'Issue : '), trial.outcome) : null)
}

function card(action, run) {
  const [icon, label] = ACTIONS[action.action] ?? ['•', action.action]
  const [tone, statusLabel] = STATUS[action.status] ?? ['', action.status]
  const buttons = action.status === 'pending'
    ? [h('button', { class: 'primary', onclick: () => run(action, 'apply') }, 'Appliquer'), h('button', { onclick: () => run(action, 'dismiss') }, 'Rejeter')]
    : action.status === 'applied' ? [h('button', { class: 'danger', onclick: () => run(action, 'revert') }, 'Annuler')] : []
  return h('div', { class: 'card' },
    h('div', { class: 'row between' },
      h('div', { class: 'row' }, h('span', { class: 'big' }, icon), h('div', {},
        h('div', {}, h('strong', {}, label), ' · ', action.user_name ?? action.user_id),
        h('div', { class: 'small muted' }, formatTime(action.at) + ' · ' + (SOURCES[action.source] ?? action.source) + ' · #' + action.id))),
      h('div', { class: 'row' }, action.severity ? h('span', { class: 'pill' }, 'gravité ' + action.severity) : null,
        action.duration_minutes ? h('span', { class: 'pill' }, action.duration_minutes + ' min') : null,
        h('span', { class: 'pill ' + tone }, statusLabel))),
    action.rule ? h('p', { style: 'margin:10px 0 0' }, h('span', { class: 'muted' }, 'Règle : '), action.rule) : null,
    action.reason ? h('p', { style: 'margin:4px 0 0' }, h('span', { class: 'muted' }, 'Raison : '), action.reason) : null,
    action.flags?.length ? h('p', { class: 'small muted', style: 'margin:4px 0 0' }, 'Signaux : ' + action.flags.map((flag) => FLAGS[flag] ?? flag).join(', ')) : null,
    action.excerpt ? h('p', { class: 'small', style: 'margin:8px 0 0; padding:8px 12px; border-left:3px solid var(--line); color:var(--muted)' }, action.excerpt) : null,
    action.verdict ? h('p', { style: 'margin:8px 0 0; font-style:italic' }, '« ' + action.verdict + ' »') : null,
    action.error ? h('p', { class: 'small', style: 'margin:8px 0 0; color:var(--err)' }, action.error) : null,
    buttons.length ? h('div', { class: 'row', style: 'margin-top:12px' }, buttons) : null)
}

export const moderationPage = {
  id: 'moderation', label: 'Modération', icon: '🛡️',
  async render(container) {
    let alive = true
    let tab = 'pending'
    const draw = async () => {
      const isTrials = tab === 'trials'
      const [{ actions, counts }, { settings }, trialData] = await Promise.all([api('moderation/actions' + (tab && !isTrials ? '?status=' + tab : '')), api('settings'), api('trials')])
      if (!alive) return
      const mode = settings.find((entry) => entry.key === 'moderation_mode')
      const run = async (action, verb) => {
        const result = await api('moderation/actions/' + action.id + '/' + verb, { method: 'POST' }).catch((error) => ({ ok: false, error: error.message }))
        toast(result.ok ? 'Fait.' : result.error, !result.ok)
        draw()
      }
      mount(container,
        h('div', { class: 'row between' },
          h('div', {}, h('h1', {}, 'Modération'), h('div', { class: 'sub' }, 'Décisions prises ou proposées par l’IA, dans le ton du bot. Rien n’est caché : tout est annulable.')),
          h('div', { class: 'row' }, h('span', { class: 'pill ' + (mode.value === 'off' ? '' : 'ok') }, mode.options.find((option) => option.value === mode.value)?.label ?? mode.value),
            h('a', { class: 'btn', href: '#/settings/moderation' }, 'Réglages'))),
        mode.value === 'off' ? h('div', { class: 'alert info' }, h('span', {}, 'La modération par IA est désactivée. Active le mode « suggestions » pour commencer en gardant la main sur chaque sanction.'),
          h('a', { href: '#/settings/moderation' }, 'Configurer')) : null,
        h('div', { class: 'tabs' }, TABS.map(([value, label]) => h('a', {
          href: '#/moderation', class: value === tab ? 'active' : '',
          onclick: (event) => { event.preventDefault(); tab = value; draw() },
        }, label + (value && counts[value] ? ' (' + counts[value] + ')' : '')))),
        isTrials ? (trialData.trials.length ? h('div', { class: 'stack' }, trialData.trials.map(trialCard)) : h('div', { class: 'card empty' }, 'Aucun procès pour le moment.'))
          : actions.length ? h('div', { class: 'stack' }, actions.map((action) => card(action, run)))
          : h('div', { class: 'card empty' }, tab === 'pending' ? 'Aucune décision en attente.' : 'Aucune décision.'))
    }
    await draw()
    const timer = setInterval(() => draw().catch(() => {}), 10000)
    return () => { alive = false; clearInterval(timer) }
  },
}
