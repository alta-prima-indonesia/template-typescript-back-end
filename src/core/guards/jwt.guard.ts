import { verify } from 'hono/jwt'
import { safeParse as vSafeParse } from 'valibot'

import { ACCESS_TOKEN_KEY } from '@/core/auth/access-token-key'
import { JWT_ALGORITHM, JwtPayloadSchema } from '@/core/auth/jwt'
import { ForbiddenError, UnauthorizedError } from '@/core/errors/app-error'
import { getLogger } from '@/core/logger/logger'

import type { Context, MiddlewareHandler } from 'hono'
import type { AppEnv, AuthContext } from '@/core/types/app.types'

const BEARER_PREFIX = 'Bearer '

type JwtGuardOptions = {
	// Only change-password and logout stay reachable while the password must be changed
	allowPasswordChangeRequired?: boolean
}

// Per-route middleware (`.post(path, jwtGuard(), ...)`) so protection never depends on registration order
export const jwtGuard =
	({ allowPasswordChangeRequired = false }: JwtGuardOptions = {}): MiddlewareHandler<AppEnv> =>
	async (c, next) => {
		const authHeader = c.req.header('Authorization')

		if (!authHeader?.startsWith(BEARER_PREFIX)) {
			throw new UnauthorizedError('Unauthorized: Missing or invalid Authorization header')
		}

		const token = authHeader.slice(BEARER_PREFIX.length).trim()

		// Only verify() maps to 401; errors from next() must propagate to exceptionFilter
		const verified = await verify(token, ACCESS_TOKEN_KEY, JWT_ALGORITHM).catch((error: unknown) => {
			throw new UnauthorizedError('Unauthorized: Invalid or expired token', {
				cause: error,
			})
		})
		const payload = vSafeParse(JwtPayloadSchema, verified)

		if (!payload.success) {
			throw new UnauthorizedError('Unauthorized: Invalid token payload')
		}

		// Session is the source of truth: revocation, expiry, and suspension apply immediately
		const session = await c.get('prisma').session.findUnique({
			select: {
				credential: {
					select: {
						isPasswordChangeRequired: true,
						suspendedAt: true,
						userId: true,
					},
				},
				credentialId: true,
				expiresAt: true,
				id: true,
			},
			where: {
				id: payload.output.sid,
				revokedAt: null,
			},
		})

		if (session === null) {
			throw new UnauthorizedError('Unauthorized: Session has been logged out or revoked')
		}

		if (new Date() >= session.expiresAt) {
			throw new UnauthorizedError('Unauthorized: Session expired')
		}

		if (session.credential.suspendedAt) {
			throw new ForbiddenError('Account is suspended')
		}

		// The login response carries the flag, so the client can tell this 403 from a missing permission
		if (session.credential.isPasswordChangeRequired && !allowPasswordChangeRequired) {
			throw new ForbiddenError('Password change required')
		}

		c.set('auth', {
			credentialId: session.credentialId,
			isPasswordChangeRequired: session.credential.isPasswordChangeRequired,
			sessionId: session.id,
			userId: session.credential.userId,
		})
		// Every later log line of this request carries the user
		c.set(
			'logger',
			getLogger(c).child({
				userId: session.credential.userId,
			}),
		)
		await next()
	}

// For routes behind jwtGuard; throws if the guard did not run
export const getAuth = (c: Context<AppEnv>): AuthContext => {
	const auth = c.get('auth')

	if (!auth) {
		throw new UnauthorizedError('Unauthorized')
	}

	return auth
}
