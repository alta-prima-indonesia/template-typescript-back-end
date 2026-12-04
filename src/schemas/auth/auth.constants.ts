// Mounted under API_PREFIX
export const AUTH_BASE_PATH = '/auth'

// `as const`: literal paths keep Hono RPC (hc) route types precise
export const AUTH_ROUTES = {
	CHANGE_PASSWORD: '/change-password',
	LOGIN: '/login',
	LOGOUT: '/logout',
	REFRESH: '/refresh',
	USERDATA: '/userdata',
	VERIFY: '/verify',
} as const
