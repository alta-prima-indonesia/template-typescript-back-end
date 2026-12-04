import { timingSafeEqual } from 'node:crypto'
import { CryptoHasher } from 'bun'

import { ForbiddenError } from '@/core/errors/app-error'
import { getClientIp } from '@/core/http/get-client-ip'
import { getLogger } from '@/core/logger/logger'
import { env } from '@/env'

import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '@/core/types/app.types'

type ApiKeyGuardOptions = {
	skipPaths?: string[]
}

// Global guard: only trusted callers (e.g. a BFF) hold the key; `skipPaths` are exact paths left public
export const apiKeyGuard = (options?: ApiKeyGuardOptions): MiddlewareHandler<AppEnv> => {
	const skipPaths = options?.skipPaths ?? []
	// The key is fixed for the process, so its digest is computed once, not per request. Fixed-length SHA-256 digests:
	// timingSafeEqual needs equal lengths, and comparing hashes hides the key's length
	const apiKeyDigest = CryptoHasher.hash('sha256', env.API_KEY)

	return async (c, next) => {
		// Skip validation if the current request path matches any of the skipPaths
		if (skipPaths.includes(c.req.path)) {
			return await next()
		}

		const apiKey = c.req.header('x-api-key')

		// Constant-time compare of SHA-256 digests (sync, one hash per request) so response timing does not leak the key
		if (!(apiKey && timingSafeEqual(CryptoHasher.hash('sha256', apiKey), apiKeyDigest))) {
			// No log event: scanners hit random paths without a key; the request line (403) already records it
			throw new ForbiddenError('Invalid or missing API key')
		}

		// Bound only after the key check: the trusted caller sets the header, anyone else could forge it
		const clientIp = getClientIp(c)

		if (clientIp !== null) {
			// Every later log line of this request, the request line included, carries the end user's IP
			c.set(
				'logger',
				getLogger(c).child({
					clientIp,
				}),
			)
		}

		await next()
	}
}
