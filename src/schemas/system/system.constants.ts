// Mounted at the root (no /api prefix), behind apiKeyGuard
export const SYSTEM_BASE_PATH = '/system'

// `as const`: literal paths keep Hono RPC (hc) route types precise
export const SYSTEM_ROUTES = {
	INFO: '/info',
} as const
