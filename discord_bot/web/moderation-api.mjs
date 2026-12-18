export function createModerationRoutes({ resolve }) {
  const act = (verb) => async ({ query, params }) => resolve(query).moderation[verb](Number(params.id), 'interface web')
  return [
    {
      method: 'GET', path: '/api/moderation/actions',
      handler: ({ query }) => {
        const { moderation } = resolve(query)
        return {
          actions: moderation.list({ status: query.status || undefined, limit: Math.min(Number(query.limit) || 100, 300) }),
          counts: moderation.counts(),
        }
      },
    },
    {
      method: 'GET', path: '/api/trials',
      handler: ({ query }) => {
        const { tribunal } = resolve(query)
        return { trials: tribunal?.list(50) ?? [], active: tribunal?.activeCount() ?? 0 }
      },
    },
    { method: 'POST', path: '/api/moderation/actions/:id/apply', handler: act('apply') },
    { method: 'POST', path: '/api/moderation/actions/:id/dismiss', handler: act('dismiss') },
    { method: 'POST', path: '/api/moderation/actions/:id/revert', handler: act('revert') },
  ]
}
