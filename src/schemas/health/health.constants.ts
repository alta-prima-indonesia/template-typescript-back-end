// Mounted at the root (outside the API prefix), public (no x-api-key), logged at debug
export const HEALTH_BASE_PATH = '/health'

// `as const`: literal paths keep Hono RPC (hc) route types precise
export const HEALTH_ROUTES = {
	LIVENESS: '/',
	READINESS: '/ready',
} as const
