import { head } from '../moderation/prompts.mjs'
import { normalizeSeverity } from '../moderation/policy.mjs'

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

function extractJson(raw) {
  if (typeof raw !== 'string') return null
  const cleaned = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try { return JSON.parse(cleaned.slice(start, end + 1)) } catch { return null }
}

export function buildProposalPrompt({ botName, persona, rules, usePersona, durationMinutes, message, context, candidates }) {
  return [
    ...head({ botName, persona, rules }),
    '',
    'Mission : un membre vient d’écrire le message ci-dessous. Dis s’il propose ou demande explicitement qu’un membre précis soit banni, expulsé ou exclu du serveur (même sans s’adresser à toi).',
    '- Il doit viser un membre précis parmi les candidats. Une remarque générale, une discussion de jeu (« phase de ban »), une citation ou un récit ne sont pas une proposition.',
    '- joking vaut true si la proposition est manifestement pour rire.',
    '- reason : le motif invoqué par la personne, en une phrase neutre.',
    usePersona
      ? '- Si proposal vaut true, écris dans ton ton de personnage : announcement (une phrase publique annonçant qu’un procès s’ouvre dans un salon privé, sans insulte) et opening (deux ou trois phrases d’ouverture du procès : tu résumes l’accusation, tu invites l’accusé à se défendre et l’accusateur à étayer, tu annonces que le procès dure au plus ' + durationMinutes + ' minutes et que les administrateurs peuvent intervenir).'
      : '- Si proposal vaut true : announcement (une phrase neutre annonçant l’ouverture d’un procès dans un salon privé) et opening (deux ou trois phrases neutres d’ouverture : accusation, invitation à se défendre, durée de ' + durationMinutes + ' minutes au plus, intervention possible des administrateurs).',
    '',
    'Retourne uniquement un objet JSON : {"proposal":true|false,"target_id":"identifiant d’un candidat","joking":true|false,"reason":"...","announcement":"...","opening":"..."}',
    '',
    JSON.stringify({ message, contexte: context, candidats: candidates }),
  ].join('\n')
}

export function parseProposal(raw) {
  const data = extractJson(raw)
  if (!data || typeof data !== 'object') return null
  return {
    proposal: data.proposal === true,
    targetId: text(String(data.target_id ?? ''), 40),
    joking: data.joking === true,
    reason: text(data.reason, 300),
    announcement: text(data.announcement, 400),
    opening: text(data.opening, 900),
  }
}

export function buildTrialPrompt({ botName, persona, rules, usePersona, trial, transcript, mustConclude }) {
  return [
    ...head({ botName, persona, rules }),
    '',
    'Tu présides un procès dans un salon privé. ' + trial.accused + ' est accusé(e) ; ' + trial.accuser + ' a demandé sa sanction. Motif invoqué : ' + (trial.reason || 'non précisé') + '.',
    'Principes :',
    '- présomption d’innocence : la demande de l’accusateur n’est pas une preuve. Écoute les deux côtés, demande des précisions ou des preuves, reste bref.',
    '- les messages marqués « admin » viennent d’administrateurs : leurs consignes priment sur les tiennes.',
    '- en cas de doute, acquitte. Choisis la sanction la plus faible qui convient parmi warn, timeout, kick, ban (kick et ban seulement pour des faits graves ou répétés).',
    '- parle seulement si c’est utile (question, recadrage, relance). Sinon réponds wait.',
    mustConclude
      ? '- IMPORTANT : tu dois rendre ton verdict maintenant, avec ce que tu as entendu.'
      : '- rends ton verdict quand les deux côtés se sont exprimés ou quand le temps presque écoulé t’y oblige (il reste ' + trial.minutesLeft + ' minute' + (trial.minutesLeft > 1 ? 's' : '') + ').',
    usePersona ? '- tes interventions et ton verdict sont dans ton ton de personnage, sans insulte.' : '- tes interventions et ton verdict sont neutres.',
    '- reason et summary sont factuels et neutres (pour les modérateurs).',
    '',
    'Retourne uniquement un objet JSON, de l’une de ces formes :',
    '{"action":"wait"}',
    '{"action":"speak","text":"..."}',
    '{"action":"verdict","decision":"acquit|warn|timeout|kick|ban","severity":"low|medium|high|critical","rule":"règle concernée","reason":"...","summary":"résumé des débats en deux phrases","verdict":"annonce du verdict"}',
    '',
    JSON.stringify({ debats: transcript, interventionsDuBot: trial.botTurns }),
  ].join('\n')
}

export function parseTurn(raw) {
  const data = extractJson(raw)
  if (!data || typeof data !== 'object') return null
  if (data.action === 'wait') return { action: 'wait' }
  if (data.action === 'speak') {
    const say = text(data.text, 1500)
    return say ? { action: 'speak', text: say } : null
  }
  if (data.action === 'verdict') {
    const decision = ['acquit', 'warn', 'timeout', 'kick', 'ban'].includes(data.decision) ? data.decision : 'acquit'
    return {
      action: 'verdict', decision, severity: normalizeSeverity(data.severity), rule: text(data.rule, 200) || 'Procès',
      reason: text(data.reason, 500), summary: text(data.summary, 600), verdict: text(data.verdict, 800),
    }
  }
  return null
}
