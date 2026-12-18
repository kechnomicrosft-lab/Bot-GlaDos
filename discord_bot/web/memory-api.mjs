import { HttpError } from './server.mjs'

export function createMemoryRoutes({ resolve }) {
  return [
    {
      method: 'GET', path: '/api/memory',
      handler: ({ query }) => {
        const { memory, settings } = resolve(query)
        return {
          enabled: settings.get('memory_enabled'),
          consent: settings.get('memory_consent'),
          retentionDays: settings.get('memory_retention_days'),
          totals: memory.totals(),
          members: memory.members(),
        }
      },
    },
    {
      method: 'DELETE', path: '/api/memory/:guild/:user',
      handler: ({ query, params }) => {
        if (!/^\d{5,25}$/.test(params.guild) || !/^\d{5,25}$/.test(params.user)) throw new HttpError(400, 'Identifiant invalide.')
        return { ok: true, erased: resolve(query).memory.forget(params.guild, params.user) }
      },
    },
  ]
}
