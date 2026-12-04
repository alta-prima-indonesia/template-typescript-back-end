// Failed logins (401) per client IP per window before 429
export const LOGIN_RATE_LIMIT = {
	limit: 10,
	windowMs: 15 * 60 * 1000,
} as const

// OpenAPI tag of every route in this module (describeApi)
export const AUTH_TAG = 'Auth'
