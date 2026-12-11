export const ACTIONS = ['none', 'warn', 'timeout', 'kick', 'ban']
export const SEVERITIES = ['low', 'medium', 'high', 'critical']

const SEVERITY_CAP = { low: 'warn', medium: 'timeout', high: 'kick', critical: 'ban' }
const MAX_TIMEOUT_MINUTES = 40320
const rank = (action) => Math.max(0, ACTIONS.indexOf(action))

export function normalizeAction(value) {
  return ACTIONS.includes(value) ? value : 'none'
}

export function normalizeSeverity(value) {
  return SEVERITIES.includes(value) ? value : 'low'
}

export function ladderFloor(strikes) {
  if (strikes >= 5) return 'kick'
  if (strikes >= 2) return 'timeout'
  return 'warn'
}

export function decideAction({ proposed, severity, strikes, maxAction }) {
  const reasons = []
  const wanted = normalizeAction(proposed)
  if (wanted === 'none') return { action: 'none', reasons }

  let level = rank(wanted)
  const cap = rank(SEVERITY_CAP[normalizeSeverity(severity)])
  if (level > cap) {
    level = cap
    reasons.push('Sanction ramenée au niveau « ' + SEVERITY_CAP[normalizeSeverity(severity)] + ' » prévu pour une gravité « ' + normalizeSeverity(severity) + ' ».')
  }
  const floor = rank(ladderFloor(strikes))
  if (level < floor) {
    level = floor
    reasons.push('Sanction relevée à « ' + ACTIONS[floor] + ' » : ' + strikes + ' sanction' + (strikes > 1 ? 's' : '') + ' récente' + (strikes > 1 ? 's' : '') + '.')
  }
  const limit = rank(normalizeAction(maxAction))
  if (level > limit) {
    level = limit
    reasons.push('Sanction plafonnée au maximum autorisé (« ' + ACTIONS[limit] + ' »).')
  }
  return { action: ACTIONS[level], reasons }
}

export function timeoutMinutes({ base, strikes, severity }) {
  const factor = severity === 'high' || severity === 'critical' ? 3 : severity === 'medium' ? 1.5 : 1
  return Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, Math.round(base * (1 + strikes) * factor)))
}

export function needsApproval({ mode }) {
  return mode === 'suggest'
}
