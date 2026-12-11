import { api } from '../api.js'
import { formatTime, h, mount, toast } from '../dom.js'

const STATUS = {
  running: ['ok', 'En cours'], starting: ['warn', 'Démarrage'], stopped: ['', 'Arrêté'], crashed: ['err', 'Erreur'], inactive: ['', 'Inactif'],
}

let monacoPromise = null

function loadMonaco() {
  if (monacoPromise) return monacoPromise
  monacoPromise = (async () => {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'vendor/monaco/vs/loader.js'
      script.onload = resolve
      script.onerror = () => reject(new Error('Éditeur indisponible'))
      document.head.append(script)
    })
    const base = new URL('vendor/monaco/', location.href).href
    window.MonacoEnvironment = {
      getWorkerUrl: () => URL.createObjectURL(new Blob(
        ["self.MonacoEnvironment = { baseUrl: '" + base + "' }; importScripts('" + base + "vs/base/worker/workerMain.js');"], { type: 'text/javascript' })),
    }
    window.require.config({ paths: { vs: base + 'vs' } })
    return new Promise((resolve) => window.require(['vs/editor/editor.main'], () => resolve(window.monaco)))
  })()
  monacoPromise.catch(() => { monacoPromise = null })
  return monacoPromise
}

async function createEditor(host, value, types) {
  try {
    const monaco = await loadMonaco()
    const javascript = monaco.languages.typescript.javascriptDefaults
    javascript.setCompilerOptions({ allowNonTsExtensions: true, target: monaco.languages.typescript.ScriptTarget.ESNext, module: monaco.languages.typescript.ModuleKind.ESNext })
    javascript.addExtraLib(types, 'ts:bot-sdk.d.ts')
    const editor = monaco.editor.create(host, {
      value, language: 'javascript', automaticLayout: true, minimap: { enabled: false }, fontSize: 14, scrollBeyondLastLine: false,
      theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'vs-dark' : 'vs', tabSize: 2,
    })
    return {
      get: () => editor.getValue(),
      set: (text) => editor.setValue(text),
      onChange: (callback) => editor.onDidChangeModelContent(callback),
      onSave: (callback) => editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, callback),
      mark(line, message) {
        monaco.editor.setModelMarkers(editor.getModel(), 'syntaxe', line ? [{ startLineNumber: line, endLineNumber: line, startColumn: 1, endColumn: 200, message, severity: monaco.MarkerSeverity.Error }] : [])
      },
      dispose: () => editor.dispose(),
    }
  } catch {
    const area = h('textarea', { style: 'width:100%;height:100%;font-family:monospace;font-size:14px;resize:none' })
    area.value = value
    host.replaceChildren(area)
    return {
      get: () => area.value, set: (text) => { area.value = text }, onChange: (callback) => area.addEventListener('input', callback),
      onSave: (callback) => area.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key === 's') { event.preventDefault(); callback() } }),
      mark: () => {}, dispose: () => {},
    }
  }
}

export const codePage = {
  id: 'code', label: 'Code', icon: '👩‍💻',
  async render(container) {
    let alive = true
    let current = null
    let dirty = false
    let editor = null
    let logTimer = null
    let state = await api('scripts')
    const { types } = await api('scripts-sdk')

    const editorHost = h('div', { style: 'height:48vh; border:1px solid var(--line); border-radius:9px; overflow:hidden' })
    const consoleBox = h('div', { class: 'card small', style: 'height:150px; overflow-y:auto; font-family:monospace; white-space:pre-wrap' }, 'Console du script')
    const title = h('strong', {}, 'Aucun script ouvert')
    const toolbar = h('div', { class: 'row' })
    const list = h('div', { class: 'stack', style: 'gap:8px' })
    const banner = h('div')

    const confirmLeave = () => !dirty || confirm('Des modifications ne sont pas enregistrées. Continuer ?')

    async function refresh() {
      state = await api('scripts')
      if (!alive) return
      drawList()
      drawBanner()
      drawToolbar()
    }

    function drawBanner() {
      mount(banner,
        !state.supported ? h('div', { class: 'alert error' }, 'Cette version de Node.js ne propose pas le modèle de permissions nécessaire : les scripts sont désactivés par sécurité.') : null,
        state.supported && !state.enabled ? h('div', { class: 'alert warn' },
          h('span', {}, 'Les scripts sont désactivés. Active-les pour exécuter ton code : chaque script tourne dans un processus isolé, sans accès au jeton Discord, aux fichiers ni aux sous-processus. Il garde cependant un accès au réseau : n’exécute que du code de confiance.'),
          h('button', { class: 'primary', onclick: async () => { await api('settings', { method: 'PUT', body: { values: { scripts_enabled: true } } }); toast('Scripts activés. Un redémarrage peut être nécessaire pour lire les messages.'); refresh() } }, 'Activer')) : null)
    }

    function drawList() {
      const templates = state.templates
      const nameInput = h('input', { type: 'text', placeholder: 'nom-du-script', style: 'margin-bottom:8px' })
      const templateSelect = h('select', { style: 'margin-bottom:8px' }, templates.map((template) => h('option', { value: template.id }, template.name)))
      mount(list,
        state.scripts.length ? state.scripts.map((script) => {
          const [tone, label] = STATUS[script.status] ?? ['', script.status]
          return h('a', {
            href: '#/code', class: 'card', style: 'display:block; padding:12px; color:inherit; text-decoration:none; ' + (script.name === current ? 'border-color:var(--accent)' : ''),
            onclick: (event) => { event.preventDefault(); open(script.name) },
          }, h('div', { class: 'row between' }, h('strong', {}, script.name), h('span', { class: 'pill ' + tone }, label)),
          script.error ? h('div', { class: 'small', style: 'color:var(--err); margin-top:4px' }, script.error) : null,
          script.commands.length ? h('div', { class: 'small muted' }, script.commands.map((name) => '/' + name).join(' ')) : null)
        }) : h('div', { class: 'muted small' }, 'Aucun script pour le moment.'),
        h('div', { class: 'card', style: 'padding:12px' }, h('h3', {}, 'Nouveau script'), nameInput, templateSelect,
          h('button', {
            class: 'primary',
            onclick: async () => {
              if (!confirmLeave()) return
              const name = nameInput.value.trim().toLowerCase().replace(/\.mjs$/, '') + '.mjs'
              if (!/^[a-z0-9][a-z0-9_-]{0,40}\.mjs$/.test(name)) return toast('Nom invalide : minuscules, chiffres, - et _.', true)
              const { content } = await api('scripts-templates/' + templateSelect.value)
              await openNew(name, content)
            },
          }, 'Créer')))
    }

    function drawToolbar() {
      const script = state.scripts.find((entry) => entry.name === current)
      mount(toolbar,
        h('button', { class: 'primary', disabled: !current, onclick: save }, 'Enregistrer'),
        script ? (script.status === 'running' || script.status === 'starting'
          ? h('button', { onclick: () => act('disable') }, 'Arrêter') : h('button', { onclick: () => act('enable') }, 'Démarrer')) : null,
        script ? h('button', { onclick: () => act('restart') }, 'Redémarrer') : null,
        script ? h('button', { class: 'danger', onclick: remove }, 'Supprimer') : null)
      title.textContent = current ? current + (dirty ? ' •' : '') : 'Aucun script ouvert'
    }

    async function ensureEditor(content) {
      if (!editor) {
        editor = await createEditor(editorHost, content, types)
        editor.onChange(() => { if (!dirty) { dirty = true; drawToolbar() } })
        editor.onSave(() => save())
      } else {
        editor.set(content)
      }
      editor.mark(null)
      dirty = false
    }

    async function open(name) {
      if (name !== current && !confirmLeave()) return
      const { content } = await api('scripts/' + name)
      current = name
      await ensureEditor(content)
      drawList()
      drawToolbar()
      pollLogs()
    }

    async function openNew(name, content) {
      current = name
      await ensureEditor(content)
      dirty = true
      drawList()
      drawToolbar()
      consoleBox.textContent = 'Nouveau script : enregistre-le pour le démarrer.'
    }

    async function save() {
      if (!current) return
      const result = await api('scripts/' + current, { method: 'PUT', body: { content: editor.get() } }).catch((error) => ({ ok: false, error: error.message }))
      if (!result.ok) {
        editor.mark(result.line, result.error)
        toast(result.error + (result.line ? ' (ligne ' + result.line + ')' : ''), true)
        return
      }
      editor.mark(null)
      dirty = false
      toast('Script enregistré.')
      await refresh()
      pollLogs()
    }

    async function act(verb) {
      await api('scripts/' + current + '/' + verb, { method: 'POST' }).catch((error) => toast(error.message, true))
      setTimeout(refresh, 600)
    }

    async function remove() {
      if (!confirm('Supprimer « ' + current + ' » et ses données ?')) return
      await api('scripts/' + current, { method: 'DELETE' }).catch((error) => toast(error.message, true))
      current = null
      dirty = false
      editor?.set('')
      consoleBox.textContent = 'Console du script'
      await refresh()
    }

    async function pollLogs() {
      clearTimeout(logTimer)
      if (!alive || !current) return
      const { logs } = await api('scripts/' + current + '/logs').catch(() => ({ logs: [] }))
      if (alive && current) {
        consoleBox.textContent = logs.length ? logs.map((line) => formatTime(line.at).slice(-8) + '  ' + (line.level === 'error' ? '✖ ' : '') + line.text).join('\n') : 'Aucune sortie pour le moment.'
        consoleBox.scrollTop = consoleBox.scrollHeight
      }
      logTimer = setTimeout(pollLogs, 2000)
    }

    mount(container,
      h('h1', {}, 'Code'),
      h('div', { class: 'sub' }, 'Écris tes propres fonctions pour le bot en JavaScript. Chaque script tourne isolé ; l’API est décrite dans l’éditeur (objet bot).'),
      banner,
      h('div', { style: 'display:grid; grid-template-columns: 260px 1fr; gap:16px; align-items:start' },
        list,
        h('div', { class: 'stack', style: 'gap:10px' }, h('div', { class: 'row between' }, title, toolbar), editorHost, consoleBox)))
    drawList()
    drawBanner()
    drawToolbar()
    const refreshTimer = setInterval(() => refresh().catch(() => {}), 5000)

    return () => { alive = false; clearInterval(refreshTimer); clearTimeout(logTimer); editor?.dispose() }
  },
}
