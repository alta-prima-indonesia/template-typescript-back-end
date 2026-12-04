import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { logger } from '@/core/logger/logger'
import { hashRefreshToken } from '@/modules/auth/utils/hash-refresh-token'
import { prisma } from '@/prisma'
import { RefreshSessionResponseSchema } from '@/schemas/auth/auth.schemas'
import { CONTRACT_OK, checkContract, createUser, decodeJwtPayload, loginTokens, request, resetDb } from '../helpers'

import type { Mock } from 'bun:test'
import type { RefreshSessionResponseType } from '@/schemas/auth/auth.types'

// Past the 30 s grace window of refresh-session.action.ts
const OUTSIDE_GRACE_MS = 60_000

beforeEach(resetDb)

const refresh = (refreshToken: string) =>
	request<RefreshSessionResponseType>('POST', '/v1/auth/refresh', {
		body: {
			refreshToken,
		},
	})

const sessionIdOf = (accessToken: string): string => String(decodeJwtPayload(accessToken)['sid'])

// Moves a rotated token's revokedAt out of the grace window, as if it were replayed later
const ageRotation = (refreshToken: string) =>
	prisma.refreshToken.update({
		data: {
			revokedAt: new Date(Date.now() - OUTSIDE_GRACE_MS),
		},
		where: {
			tokenHash: hashRefreshToken(refreshToken),
		},
	})

const activeSessions = (credentialId: string) =>
	prisma.session.count({
		where: {
			credentialId,
			revokedAt: null,
		},
	})

describe('POST /v1/auth/refresh', () => {
	test('rotates: a new pair for the same session, the used token is revoked', async () => {
		const user = await createUser()
		const first = await loginTokens(user.email)
		const { body, status } = await refresh(first.refreshToken)

		expect(status).toBe(200)
		expect(body.message).toBe('Token refreshed successfully')
		expect(checkContract(RefreshSessionResponseSchema, body.data)).toEqual(CONTRACT_OK)
		expect(body.data?.refreshToken).not.toBe(first.refreshToken)
		expect(sessionIdOf(body.data?.accessToken ?? '')).toBe(sessionIdOf(first.accessToken))

		const used = await prisma.refreshToken.findUnique({
			where: {
				tokenHash: hashRefreshToken(first.refreshToken),
			},
		})

		expect(used?.revokedAt).not.toBeNull()

		const verify = await request('GET', '/v1/auth/verify', {
			token: body.data?.accessToken ?? '',
		})

		expect(verify.status).toBe(200)
	})

	test('slides the session expiry to the new refresh token', async () => {
		const user = await createUser()
		const first = await loginTokens(user.email)
		const sessionId = sessionIdOf(first.accessToken)

		await prisma.session.update({
			data: {
				expiresAt: new Date(Date.now() + 60_000),
			},
			where: {
				id: sessionId,
			},
		})

		const { body } = await refresh(first.refreshToken)
		const session = await prisma.session.findUniqueOrThrow({
			where: {
				id: sessionId,
			},
		})

		expect(session.expiresAt.toISOString()).toBe(body.data?.refreshTokenExpiresAt ?? '')
	})

	test('reuse of a rotated token after the grace window -> 401 and every session of the account is revoked', async () => {
		const user = await createUser()
		const stolen = await loginTokens(user.email)
		const otherDevice = await loginTokens(user.email)

		await refresh(stolen.refreshToken)
		await ageRotation(stolen.refreshToken)

		const reuse = await refresh(stolen.refreshToken)

		expect(reuse.status).toBe(401)
		expect(reuse.body.code).toBe('UNAUTHORIZED')
		expect(reuse.body.message).toBe('Refresh token reuse detected: all sessions revoked')
		expect(await activeSessions(user.credentialId)).toBe(0)

		const otherVerify = await request('GET', '/v1/auth/verify', {
			token: otherDevice.accessToken,
		})

		expect(otherVerify.status).toBe(401)
	})

	test('a token of a logged-out session -> 401 without revoking other sessions', async () => {
		const user = await createUser()
		const loggedOut = await loginTokens(user.email)
		const otherDevice = await loginTokens(user.email)

		await request('POST', '/v1/auth/logout', {
			token: loggedOut.accessToken,
		})

		const { body, status } = await refresh(loggedOut.refreshToken)
		const otherVerify = await request('GET', '/v1/auth/verify', {
			token: otherDevice.accessToken,
		})

		expect(status).toBe(401)
		expect(body.message).toBe('Session has been logged out or revoked')
		expect(otherVerify.status).toBe(200)
	})

	test('expired refresh token -> 401', async () => {
		const user = await createUser()
		const tokens = await loginTokens(user.email)

		await prisma.refreshToken.update({
			data: {
				expiresAt: new Date(Date.now() - 1000),
			},
			where: {
				tokenHash: hashRefreshToken(tokens.refreshToken),
			},
		})

		const { body, status } = await refresh(tokens.refreshToken)

		expect(status).toBe(401)
		expect(body.message).toBe('Refresh token expired')
	})

	test('suspended account -> 403', async () => {
		const user = await createUser()
		const tokens = await loginTokens(user.email)

		await prisma.credential.update({
			data: {
				suspendedAt: new Date(),
			},
			where: {
				id: user.credentialId,
			},
		})

		const { status } = await refresh(tokens.refreshToken)

		expect(status).toBe(403)
	})

	test('unknown token -> 401; missing token -> 400', async () => {
		const unknown = await refresh('not-a-real-token')
		const missing = await request('POST', '/v1/auth/refresh', {
			body: {},
		})

		expect(unknown.status).toBe(401)
		expect(unknown.body.message).toBe('Invalid refresh token')
		expect(missing.status).toBe(400)
		expect(missing.body.code).toBe('VALIDATION_ERROR')
	})

	test('deletes the account’s expired refresh tokens', async () => {
		const user = await createUser()
		const old = await loginTokens(user.email)
		const current = await loginTokens(user.email)

		await prisma.refreshToken.update({
			data: {
				expiresAt: new Date(Date.now() - 1000),
			},
			where: {
				tokenHash: hashRefreshToken(old.refreshToken),
			},
		})
		await refresh(current.refreshToken)

		expect(
			await prisma.refreshToken.count({
				where: {
					tokenHash: hashRefreshToken(old.refreshToken),
				},
			}),
		).toBe(0)
	})

	test('a token rotated within the grace window -> 401 without revoking anything', async () => {
		const user = await createUser()
		const tokens = await loginTokens(user.email)

		await refresh(tokens.refreshToken)

		const again = await refresh(tokens.refreshToken)

		expect(again.status).toBe(401)
		expect(again.body.message).toBe('Refresh token already used')
		expect(await activeSessions(user.credentialId)).toBe(1)
	})

	test('parallel refreshes with one token: one pair is issued, the other gets 401, the session survives', async () => {
		const user = await createUser()
		const tokens = await loginTokens(user.email)
		const results = await Promise.all([
			refresh(tokens.refreshToken),
			refresh(tokens.refreshToken),
		])
		const statuses = results.map((result) => result.status).toSorted()

		expect(statuses).toEqual([
			200,
			401,
		])
		expect(results.find((result) => result.status === 401)?.body.message).toBe('Refresh token already used')
		expect(await activeSessions(user.credentialId)).toBe(1)
	})
})

describe('POST /v1/auth/refresh logging', () => {
	const warn = mock()
	let childSpy: Mock<typeof logger.child>

	beforeEach(() => {
		warn.mockClear()
		// requestLogger binds the request logger through logger.child(); route its warn lines to the mock
		const fake = {
			child: () => fake,
			debug: () => undefined,
			error: () => undefined,
			info: () => undefined,
			warn,
		}

		childSpy = spyOn(logger, 'child').mockImplementation((() => fake) as unknown as typeof logger.child)
	})

	afterEach(() => {
		childSpy.mockRestore()
	})

	test('reuse after the grace window is logged at warn as auth.refresh_token_reuse', async () => {
		const user = await createUser()
		const tokens = await loginTokens(user.email)

		await refresh(tokens.refreshToken)
		await ageRotation(tokens.refreshToken)
		await refresh(tokens.refreshToken)

		expect(warn).toHaveBeenCalledWith(
			expect.objectContaining({
				event: 'auth.refresh_token_reuse',
			}),
			'Refresh token reuse detected: all sessions revoked',
		)
	})
})
