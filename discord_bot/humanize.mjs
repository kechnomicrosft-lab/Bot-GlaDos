const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function jitter(min, max, random = Math.random) {
  return Math.round(min + random() * (max - min))
}

export function readingDelay(text = '', random = Math.random) {
  const base = 500 + Math.min(text.length, 200) * 12
  return Math.round(base * (0.7 + random() * 0.8))
}

export function typingDelay(text = '', random = Math.random) {
  const base = clamp(400 + text.length * 38, 700, 7000)
  return Math.round(base * (0.75 + random() * 0.5))
}

export function cleanMessages(raw, { botName = '', maxMessages = 3, maxLength = 1900 } = {}) {
  const list = Array.isArray(raw) ? raw : [raw]
  const prefix = botName ? new RegExp('^\\s*' + botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*', 'iu') : null
  return list
    .filter((item) => typeof item === 'string')
    .map((item) => (prefix ? item.replace(prefix, '') : item).trim().slice(0, maxLength))
    .filter(Boolean)
    .slice(0, maxMessages)
}
