import { pino } from 'pino'

import { env } from '@/env'

import type { Context } from 'hono'
import type { AppEnv } from '@/core/types/app.types'

// Overridden by LOG_LEVEL; test is silent so expected failures do not flood `bun test`
const DEFAULT_LEVEL = {
	development: 'debug',
	production: 'info',
	test: 'silent',
} satisfies Record<typeof env.NODE_ENV, pino.LevelWithSilent>

// Secrets never reach a log line, at the top level or one object deep (`*.x`)
const SECRET_KEYS = [
	'accessToken',
	'authorization',
	'confirmNewPassword',
	'confirmPassword',
	'cookie',
	'newPassword',
	'oldPassword',
	'password',
	'passwordHash',
	'refreshToken',
	'x-api-key',
]

// One JSON object per line on stdout; `bun run dev` pipes it through pino-pretty
export const logger: pino.Logger = pino({
	// No pid/hostname: one container per app, the platform already labels its output
	base: null,
	formatters: {
		level: (label) => ({
			level: label,
		}),
	},
	level: env.LOG_LEVEL ?? DEFAULT_LEVEL[env.NODE_ENV],
	redact: {
		censor: '[REDACTED]',
		paths: SECRET_KEYS.flatMap((key) => [
			`["${key}"]`,
			`*["${key}"]`,
		]),
	},
	timestamp: pino.stdTimeFunctions.isoTime,
})

// Request-scoped logger (reqId, then clientIp) set by requestLogger and apiKeyGuard; the root logger outside a request
export const getLogger = (c: Context<AppEnv>): pino.Logger => c.get('logger') ?? logger
