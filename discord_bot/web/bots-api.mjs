import { HttpError } from './server.mjs'

async function wrap(action) {
  try {
    return await action()
  } catch (error) {
    throw new HttpError(error.status ?? 400, error.message)
  }
}

export function createBotsRoutes({ manager }) {
  return [
    { method: 'GET', path: '/api/bots', handler: () => ({ bots: manager.list() }) },
    {
      method: 'POST', path: '/api/bots',
      handler: ({ body }) => wrap(() => {
        const id = manager.create({ name: body.name, copyFrom: body.copyFrom || undefined })
        void manager.start(id).catch(() => {})
        return { ok: true, id }
      }),
    },
    { method: 'DELETE', path: '/api/bots/:id', handler: ({ params }) => wrap(async () => { await manager.remove(params.id); return { ok: true } }) },
    { method: 'POST', path: '/api/bots/:id/start', handler: ({ params }) => wrap(async () => ({ ok: await manager.start(params.id) })) },
    { method: 'POST', path: '/api/bots/:id/stop', handler: ({ params }) => wrap(async () => { await manager.stop(params.id); return { ok: true } }) },
    { method: 'POST', path: '/api/bots/:id/restart', handler: ({ params }) => wrap(async () => ({ ok: await manager.restart(params.id) })) },
  ]
}
