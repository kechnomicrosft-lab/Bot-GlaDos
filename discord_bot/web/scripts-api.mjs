import { SDK_TYPES } from '../sandbox/sdk-types.mjs'
import { TEMPLATES } from '../sandbox/templates.mjs'
import { HttpError } from './server.mjs'

const guard = (action) => {
  try {
    return action()
  } catch (error) {
    throw new HttpError(400, error.message)
  }
}

export function createScriptsRoutes({ resolve }) {
  const scriptsOf = (query) => resolve(query).scripts
  return [
    {
      method: 'GET', path: '/api/scripts',
      handler: ({ query }) => {
        const { scripts, settings } = resolve(query)
        return {
          enabled: settings.get('scripts_enabled'), supported: scripts.supported, scripts: scripts.list(),
          templates: TEMPLATES.map(({ id, name, description }) => ({ id, name, description })),
        }
      },
    },
    { method: 'GET', path: '/api/scripts-sdk', handler: () => ({ types: SDK_TYPES }) },
    {
      method: 'GET', path: '/api/scripts-templates/:id',
      handler: ({ params }) => {
        const template = TEMPLATES.find((entry) => entry.id === params.id)
        if (!template) throw new HttpError(404, 'Modèle introuvable.')
        return { content: template.content }
      },
    },
    { method: 'GET', path: '/api/scripts/:name', handler: ({ query, params }) => ({ name: params.name, content: guard(() => scriptsOf(query).read(params.name)) }) },
    {
      method: 'PUT', path: '/api/scripts/:name',
      handler: async ({ query, params, body }) => {
        try {
          return await scriptsOf(query).write(params.name, body.content)
        } catch (error) {
          throw new HttpError(400, error.message)
        }
      },
    },
    { method: 'DELETE', path: '/api/scripts/:name', handler: ({ query, params }) => { guard(() => scriptsOf(query).remove(params.name)); return { ok: true } } },
    { method: 'POST', path: '/api/scripts/:name/enable', handler: ({ query, params }) => { guard(() => scriptsOf(query).setEnabled(params.name, true)); return { ok: true } } },
    { method: 'POST', path: '/api/scripts/:name/disable', handler: ({ query, params }) => { guard(() => scriptsOf(query).setEnabled(params.name, false)); return { ok: true } } },
    { method: 'POST', path: '/api/scripts/:name/restart', handler: ({ query, params }) => { guard(() => scriptsOf(query).restart(params.name)); return { ok: true } } },
    { method: 'GET', path: '/api/scripts/:name/logs', handler: ({ query, params }) => ({ logs: scriptsOf(query).logs(params.name) }) },
  ]
}
