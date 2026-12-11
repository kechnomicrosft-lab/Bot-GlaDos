export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') element.className = value
    else if (key.startsWith('on') && typeof value === 'function') element.addEventListener(key.slice(2).toLowerCase(), value)
    else if (key === 'value' || key === 'checked' || key === 'disabled' || key === 'selected') element[key] = value
    else element.setAttribute(key, value === true ? '' : value)
  }
  append(element, children)
  return element
}

function append(element, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    element.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
}

export function mount(container, ...children) {
  container.replaceChildren()
  append(container, children)
}

export function toast(message, error = false) {
  let zone = document.querySelector('.toast-zone')
  if (!zone) {
    zone = h('div', { class: 'toast-zone' })
    document.body.append(zone)
  }
  const item = h('div', { class: 'toast' + (error ? ' err' : '') }, message)
  zone.append(item)
  setTimeout(() => item.remove(), error ? 6000 : 3000)
}

export function formatDuration(seconds) {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days) return days + ' j ' + hours + ' h'
  if (hours) return hours + ' h ' + minutes + ' min'
  return Math.max(1, minutes) + ' min'
}

export function formatTime(timestamp) {
  return new Date(timestamp).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
