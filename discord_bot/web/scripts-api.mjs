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

export function createScriptsRoutes({ scripts, settings }) {
  return [
    {
      method: 'GET', path: '/api/scripts',
      handler: () => ({
        enabled: settings.get('scripts_enabled'), supported: scripts.supported, scripts: scripts.list(),
        templates: TEMPLATES.map(({ id, name, description }) => ({ id, name, description })),
      }),
    },
    { method: 'GET', path: '/api/scripts-sdk', handler: () => ({ types: SDK_TYPES }) },
    { method: 'GET', path: '/api/scripts-templates/:id', handler: ({ params }) => {
      const template = TEMPLATES.find((entry) => entry.id === params.id)
      if (!template) throw new HttpError(404, 'Modèle introuvable.')
      return { content: template.content }
    } },
    { method: 'GET', path: '/api/scripts/:name', handler: ({ params }) => ({ name: params.name, content: guard(() => scripts.read(params.name)) }) },
    {
      method: 'PUT', path: '/api/scripts/:name',
      handler: async ({ params, body }) => {
        try {
          return await scripts.write(params.name, body.content)
        } catch (error) {
          throw new HttpError(400, error.message)
        }
      },
    },
    { method: 'DELETE', path: '/api/scripts/:name', handler: ({ params }) => { guard(() => scripts.remove(params.name)); return { ok: true } } },
    { method: 'POST', path: '/api/scripts/:name/enable', handler: ({ params }) => { guard(() => scripts.setEnabled(params.name, true)); return { ok: true } } },
    { method: 'POST', path: '/api/scripts/:name/disable', handler: ({ params }) => { guard(() => scripts.setEnabled(params.name, false)); return { ok: true } } },
    { method: 'POST', path: '/api/scripts/:name/restart', handler: ({ params }) => { guard(() => scripts.restart(params.name)); return { ok: true } } },
    { method: 'GET', path: '/api/scripts/:name/logs', handler: ({ params }) => ({ logs: scripts.logs(params.name) }) },
  ]
}
