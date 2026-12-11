import { HttpError } from './server.mjs'

export function createMemoryRoutes(memory, settings) {
  return [
    {
      method: 'GET', path: '/api/memory',
      handler: () => ({
        enabled: settings.get('memory_enabled'),
        consent: settings.get('memory_consent'),
        retentionDays: settings.get('memory_retention_days'),
        totals: memory.totals(),
        members: memory.members(),
      }),
    },
    {
      method: 'DELETE', path: '/api/memory/:guild/:user',
      handler: ({ params }) => {
        if (!/^\d{5,25}$/.test(params.guild) || !/^\d{5,25}$/.test(params.user)) throw new HttpError(400, 'Identifiant invalide.')
        return { ok: true, erased: memory.forget(params.guild, params.user) }
      },
    },
  ]
}
