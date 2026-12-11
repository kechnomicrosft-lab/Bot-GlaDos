export function createModerationRoutes(moderation, tribunal = null) {
  const act = (verb) => async ({ params }) => moderation[verb](Number(params.id), 'interface web')
  return [
    {
      method: 'GET', path: '/api/moderation/actions',
      handler: ({ query }) => ({
        actions: moderation.list({ status: query.status || undefined, limit: Math.min(Number(query.limit) || 100, 300) }),
        counts: moderation.counts(),
      }),
    },
    { method: 'GET', path: '/api/trials', handler: () => ({ trials: tribunal?.list(50) ?? [], active: tribunal?.activeCount() ?? 0 }) },
    { method: 'POST', path: '/api/moderation/actions/:id/apply', handler: act('apply') },
    { method: 'POST', path: '/api/moderation/actions/:id/dismiss', handler: act('dismiss') },
    { method: 'POST', path: '/api/moderation/actions/:id/revert', handler: act('revert') },
  ]
}
