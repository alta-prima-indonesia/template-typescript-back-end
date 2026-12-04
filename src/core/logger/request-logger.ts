import { getLogger, logger } from '@/core/logger/logger'

import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '@/core/types/app.types'

type RequestLoggerOptions = {
	// Exact paths logged at debug instead of info (health checks)
	debugPaths?: string[]
}

// Binds reqId to the request logger, then writes one line per request (method, path, status, duration).
// Runs after requestId(); errors are already turned into a response by exceptionFilter when next() returns.
export const requestLogger = (options: RequestLoggerOptions = {}): MiddlewareHandler<AppEnv> => {
	const debugPaths = options.debugPaths ?? []

	return async (c, next) => {
		const startedAt = performance.now()

		c.set(
			'logger',
			logger.child({
				reqId: c.get('requestId'),
			}),
		)
		await next()

		const level = debugPaths.includes(c.req.path) ? 'debug' : 'info'

		getLogger(c)[level](
			{
				durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
				method: c.req.method,
				path: c.req.path,
				status: c.res.status,
			},
			'request completed',
		)
	}
}
