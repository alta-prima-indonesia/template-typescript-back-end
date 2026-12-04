import { Hono } from 'hono'

import { getAuth, jwtGuard } from '@/core/guards/jwt.guard'
import { rateLimitGuard } from '@/core/guards/rate-limit.guard'
import { getClientIp } from '@/core/http/get-client-ip'
import { getClientTimezone } from '@/core/http/get-client-timezone'
import { describeApi } from '@/core/http/openapi'
import { ok } from '@/core/http/response'
import { BAD_REQUEST_STATUS, NOT_FOUND_STATUS, TOO_MANY_REQUESTS_STATUS, UNAUTHORIZED_STATUS } from '@/core/http/status'
import { validate } from '@/core/http/validator'
import { AUTH_TAG, LOGIN_RATE_LIMIT } from '@/modules/auth/auth.constants'
import { AUTH_BASE_PATH, AUTH_ROUTES } from '@/schemas/auth/auth.constants'
import {
	ChangePasswordBodySchema,
	ChangePasswordResponseSchema,
	GetUserdataResponseSchema,
	LoginBodySchema,
	LoginResponseSchema,
	LogoutResponseSchema,
	RefreshSessionBodySchema,
	RefreshSessionResponseSchema,
	VerifySessionResponseSchema,
} from '@/schemas/auth/auth.schemas'
import { changePassword } from './actions/change-password.action'
import { getUserdata } from './actions/get-userdata.action'
import { login } from './actions/login.action'
import { logout } from './actions/logout.action'
import { refreshSession } from './actions/refresh-session.action'
import { verifySession } from './actions/verify-session.action'

import type { AppEnv } from '@/core/types/app.types'

// Chained so `typeof authRoutes` carries every route for Hono RPC; jwtGuard is per route (order-independent)
export const authRoutes = new Hono<AppEnv>()
	.basePath(AUTH_BASE_PATH)
	.post(
		AUTH_ROUTES.LOGIN,
		describeApi({
			access: 'apiKey',
			data: LoginResponseSchema,
			errors: [
				BAD_REQUEST_STATUS,
				UNAUTHORIZED_STATUS,
				TOO_MANY_REQUESTS_STATUS,
			],
			summary: 'Sign in with email and password',
			tag: AUTH_TAG,
		}),
		// Only wrong credentials count: a suspended account (403) has proven its password
		rateLimitGuard({
			...LOGIN_RATE_LIMIT,
			failureStatuses: [
				UNAUTHORIZED_STATUS,
			],
		}),
		validate('json', LoginBodySchema),
		async (c) => {
			const data = await login(c.get('prisma'), {
				...c.req.valid('json'),
				ipAddress: getClientIp(c),
				timezone: getClientTimezone(c),
			})

			return ok(c, data, 'Login successful')
		},
	)
	// No jwtGuard: the access token is usually expired here; the refresh token authenticates
	.post(
		AUTH_ROUTES.REFRESH,
		describeApi({
			access: 'apiKey',
			data: RefreshSessionResponseSchema,
			errors: [
				BAD_REQUEST_STATUS,
				UNAUTHORIZED_STATUS,
			],
			summary: 'Rotate the refresh token and issue a new access token',
			tag: AUTH_TAG,
		}),
		validate('json', RefreshSessionBodySchema),
		async (c) => {
			const data = await refreshSession(c.get('prisma'), c.req.valid('json'))

			return ok(c, data, 'Token refreshed successfully')
		},
	)
	.get(
		AUTH_ROUTES.VERIFY,
		describeApi({
			access: 'bearer',
			data: VerifySessionResponseSchema,
			summary: 'Check the access token and its session',
			tag: AUTH_TAG,
		}),
		jwtGuard(),
		async (c) => {
			const data = await verifySession(c.get('prisma'), {
				isPasswordChangeRequired: getAuth(c).isPasswordChangeRequired,
			})

			return ok(c, data, 'Session is valid')
		},
	)
	.post(
		AUTH_ROUTES.CHANGE_PASSWORD,
		describeApi({
			access: 'bearer',
			data: ChangePasswordResponseSchema,
			errors: [
				BAD_REQUEST_STATUS,
			],
			summary: 'Change the password; revokes the other sessions',
			tag: AUTH_TAG,
		}),
		jwtGuard({
			allowPasswordChangeRequired: true,
		}),
		validate('json', ChangePasswordBodySchema),
		async (c) => {
			const auth = getAuth(c)
			const data = await changePassword(c.get('prisma'), {
				...c.req.valid('json'),
				sessionId: auth.sessionId,
				userId: auth.userId,
			})

			return ok(c, data, 'Password changed successfully')
		},
	)
	.post(
		AUTH_ROUTES.LOGOUT,
		describeApi({
			access: 'bearer',
			data: LogoutResponseSchema,
			summary: 'Revoke the current session',
			tag: AUTH_TAG,
		}),
		jwtGuard({
			allowPasswordChangeRequired: true,
		}),
		async (c) => {
			const data = await logout(c.get('prisma'), {
				sessionId: getAuth(c).sessionId,
			})

			return ok(c, data, 'Logout successful')
		},
	)
	.get(
		AUTH_ROUTES.USERDATA,
		describeApi({
			access: 'bearer',
			data: GetUserdataResponseSchema,
			errors: [
				NOT_FOUND_STATUS,
			],
			summary: 'Get the signed-in user',
			tag: AUTH_TAG,
		}),
		jwtGuard(),
		async (c) => {
			const data = await getUserdata(c.get('prisma'), {
				userId: getAuth(c).userId,
			})

			return ok(c, data, 'User data retrieved successfully')
		},
	)
