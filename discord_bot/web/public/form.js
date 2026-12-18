import { h } from './dom.js'

const LEVEL_LABELS = ['Très discret', 'Discret', 'Équilibré', 'Présent', 'Bavard']

export function visible(entry, values) {
  return !entry.showIf || Object.entries(entry.showIf).every(([key, expected]) => values[key] === expected)
}

function channelOptions(guilds) {
  const multiple = guilds.length > 1
  return guilds.flatMap((guild) => guild.channels.map((channel) => ({
    value: channel.id, label: (multiple ? guild.name + ' · ' : '') + '#' + channel.name,
  })))
}

function roleOptions(guilds) {
  const multiple = guilds.length > 1
  return guilds.flatMap((guild) => guild.roles.map((role) => ({ value: role.id, label: (multiple ? guild.name + ' · ' : '') + role.name })))
}

function multiPicker(entry, value, options, onChange) {
  const selected = new Set(String(value).split(/[\s,]+/).filter(Boolean))
  const known = new Set(options.map((option) => option.value))
  const extras = [...selected].filter((id) => !known.has(id)).map((id) => ({ value: id, label: id }))
  return h('div', { class: 'checks' }, [...options, ...extras].map((option) => h('label', {},
    h('input', {
      type: 'checkbox', checked: selected.has(option.value),
      onchange: (event) => {
        if (event.target.checked) selected.add(option.value)
        else selected.delete(option.value)
        onChange([...selected].join(','))
      },
    }), option.label)))
}

export function control(entry, value, ctx, onChange) {
  const guilds = ctx.guilds ?? []
  if (entry.picker && guilds.length) {
    if (entry.picker === 'channel') {
      const options = channelOptions(guilds)
      if (value && !options.some((option) => option.value === value)) options.push({ value, label: value })
      return h('select', { onchange: (event) => onChange(event.target.value) },
        h('option', { value: '', selected: !value }, '— Aucun —'),
        options.map((option) => h('option', { value: option.value, selected: option.value === value }, option.label)))
    }
    return multiPicker(entry, value, entry.picker === 'roles' ? roleOptions(guilds) : channelOptions(guilds), onChange)
  }

  switch (entry.type) {
    case 'bool':
      return h('label', { class: 'switch' },
        h('input', { type: 'checkbox', checked: Boolean(value), onchange: (event) => onChange(event.target.checked) }),
        h('span'))
    case 'int': {
      if (entry.max - entry.min <= 9) {
        const label = h('span', { class: 'small muted' }, entry.key === 'presence_level' ? value + ' · ' + LEVEL_LABELS[value - 1] : String(value))
        return h('div', {},
          h('input', {
            type: 'range', min: entry.min, max: entry.max, step: 1, value,
            oninput: (event) => {
              const next = Number(event.target.value)
              label.textContent = entry.key === 'presence_level' ? next + ' · ' + LEVEL_LABELS[next - 1] : String(next)
            },
            onchange: (event) => onChange(Number(event.target.value)),
          }),
          h('div', { class: 'level-labels' }, entry.key === 'presence_level' ? [h('span', {}, 'Discret'), label, h('span', {}, 'Bavard')] : [label]))
      }
      return h('input', { type: 'number', min: entry.min, max: entry.max, value, onchange: (event) => onChange(Number(event.target.value)) })
    }
    case 'select':
      return h('select', { onchange: (event) => onChange(event.target.value) },
        (entry.options ?? []).map((option) => h('option', { value: option.value, selected: option.value === value }, option.label)))
    case 'text':
      return h('textarea', { value, maxlength: entry.max, oninput: (event) => onChange(event.target.value) })
    case 'secret':
      return h('input', {
        type: 'password', value, autocomplete: 'new-password',
        placeholder: entry.hasValue ? 'Valeur enregistrée' : 'Non renseigné',
        oninput: (event) => onChange(event.target.value),
      })
    default:
      return h('input', { type: 'text', value, maxlength: entry.max, oninput: (event) => onChange(event.target.value) })
  }
}

export function settingRow(entry, state, ctx) {
  const row = h('div', { class: 'setting' })
  const render = () => {
    const error = ctx.errors?.[entry.key]
    row.replaceChildren(
      h('div', { class: 'info' },
        h('div', { class: 'field-head' }, h('span', { class: 'field-label' }, entry.label),
          entry.shared ? h('span', { class: 'pill', title: 'Ce réglage vaut pour tous les bots' }, 'Partagé') : null,
          entry.restart ? h('span', { class: 'pill info' }, 'Redémarrage') : null,
          entry.source === 'ui' ? h('span', { class: 'pill' }, 'Modifié ici') : null),
        entry.help ? h('div', { class: 'help' }, entry.help) : null,
        error ? h('div', { class: 'help', style: 'color: var(--err)' }, error) : null),
      h('div', { class: 'control' + (entry.type === 'bool' ? ' toggle' : '') },
        control(entry, state.values[entry.key], ctx, (value) => {
          state.values[entry.key] = value
          ctx.onChange?.(entry, value)
        })))
    row.hidden = !visible(entry, state.values)
  }
  render()
  return { element: row, refresh: () => { row.hidden = !visible(entry, state.values) }, rerender: render }
}
