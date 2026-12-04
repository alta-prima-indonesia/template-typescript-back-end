import { beforeEach, describe, expect, test } from 'bun:test'

import { CLIENT_IP_HEADER } from '@/core/http/get-client-ip'
import { CLIENT_TIMEZONE_HEADER } from '@/core/http/get-client-timezone'
import { env } from '@/env'
import { hashRefreshToken } from '@/modules/auth/utils/hash-refresh-token'
import { prisma } from '@/prisma'
import { LoginResponseSchema } from '@/schemas/auth/auth.schemas'
import { CONTRACT_OK, checkContract, createUser, decodeJwtPayload, request, resetDb } from '../helpers'

import type { LoginResponseType } from '@/schemas/auth/auth.types'

type LoginData = LoginResponseType

// 32 random bytes, base64url without padding
const REFRESH_TOKEN_REGEX = /^[\w-]{43}$/

beforeEach(resetDb)

describe('POST /v1/auth/login', () => {
	test('returns a token pair; the access token carries only { exp, iat, sid }', async () => {
		const user = await createUser()
		const { body, status } = await request<LoginData>('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
		})

		expect(status).toBe(200)
		expect(body.message).toBe('Login successful')
		expect(checkContract(LoginResponseSchema, body.data)).toEqual(CONTRACT_OK)

		const payload = decodeJwtPayload(body.data?.accessToken ?? '')

		expect(payload).toContainAllKeys([
			'exp',
			'iat',
			'sid',
		])
		expect(body.data?.refreshToken).toMatch(REFRESH_TOKEN_REGEX)

		const session = await prisma.session.findUnique({
			include: {
				refreshTokens: true,
			},
			where: {
				id: String(payload['sid']),
			},
		})

		expect(session?.credentialId).toBe(user.credentialId)
		expect(session?.revokedAt).toBeNull()
		// Only the hash is stored; the session expires with its refresh token
		expect(session?.refreshTokens).toHaveLength(1)
		expect(session?.refreshTokens[0]?.tokenHash).toBe(hashRefreshToken(body.data?.refreshToken ?? ''))
		expect(session?.expiresAt.toISOString()).toBe(body.data?.refreshTokenExpiresAt ?? '')
	})

	test.each([
		[
			'IPv4',
			'203.0.113.7',
			'203.0.113.7',
		],
		[
			'IPv4 with surrounding spaces',
			' 203.0.113.7 ',
			'203.0.113.7',
		],
		[
			'IPv6',
			'2001:db8::1',
			'2001:db8::1',
		],
		// isIP accepts a zone ID, inet does not
		[
			'IPv6 with a zone ID',
			'fe80::1%eth0',
			'fe80::1',
		],
	])('stores the session IP from x-client-ip: %s', async (_label, header, stored) => {
		const user = await createUser()
		const { status } = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
			headers: {
				[CLIENT_IP_HEADER]: header,
			},
		})
		const session = await prisma.session.findFirstOrThrow({
			where: {
				credentialId: user.credentialId,
			},
		})

		expect(status).toBe(200)
		expect(session.ipAddress).toBe(stored)
	})

	test.each([
		[
			'missing',
			undefined,
		],
		[
			'blank',
			'   ',
		],
		[
			'invalid',
			'not-an-ip',
		],
		[
			'an IP with a prefix length',
			'203.0.113.7/24',
		],
	])('stores a null session IP and still signs in when x-client-ip is %s', async (_label, header) => {
		const user = await createUser()
		const { status } = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
			...(header === undefined
				? {}
				: {
						headers: {
							[CLIENT_IP_HEADER]: header,
						},
					}),
		})
		const session = await prisma.session.findFirstOrThrow({
			where: {
				credentialId: user.credentialId,
			},
		})

		expect(status).toBe(200)
		expect(session.ipAddress).toBeNull()
	})

	test.each([
		'Asia/Jakarta',
		'America/Port-au-Prince',
		'Etc/GMT+7',
	])('stores the session timezone from x-client-timezone: %s', async (timezone) => {
		const user = await createUser()
		const { status } = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
			headers: {
				[CLIENT_TIMEZONE_HEADER]: timezone,
			},
		})
		const session = await prisma.session.findFirstOrThrow({
			where: {
				credentialId: user.credentialId,
			},
		})

		expect(status).toBe(200)
		expect(session.timezone).toBe(timezone)
	})

	test.each([
		[
			'missing',
			undefined,
		],
		[
			'blank',
			'   ',
		],
		[
			'longer than the column',
			'A'.repeat(65),
		],
		[
			'with a forbidden character',
			'Asia/Jakarta;',
		],
	])('stores a null session timezone and still signs in when x-client-timezone is %s', async (_label, header) => {
		const user = await createUser()
		const { status } = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
			...(header === undefined
				? {}
				: {
						headers: {
							[CLIENT_TIMEZONE_HEADER]: header,
						},
					}),
		})
		const session = await prisma.session.findFirstOrThrow({
			where: {
				credentialId: user.credentialId,
			},
		})

		expect(status).toBe(200)
		expect(session.timezone).toBeNull()
	})

	test('access token lifetime is AUTH_ACCESS_TOKEN_TTL_SEC, refresh token outlives it', async () => {
		const user = await createUser()
		const { body } = await request<LoginData>('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
		})
		const accessExpiresAt = Date.parse(body.data?.accessTokenExpiresAt ?? '')
		const refreshExpiresAt = Date.parse(body.data?.refreshTokenExpiresAt ?? '')

		expect(accessExpiresAt - Date.now()).toBeLessThanOrEqual(env.AUTH_ACCESS_TOKEN_TTL_SEC * 1000)
		expect(refreshExpiresAt).toBeGreaterThan(accessExpiresAt)
	})

	test('normalizes email case and surrounding spaces', async () => {
		const user = await createUser({
			email: 'mixed@example.com',
		})
		const { status } = await request('POST', '/v1/auth/login', {
			body: {
				email: '  MIXED@Example.com ',
				password: user.password,
			},
		})

		expect(status).toBe(200)
	})

	test('reports isPasswordChangeRequired', async () => {
		const user = await createUser({
			isPasswordChangeRequired: true,
		})
		const { body } = await request<LoginData>('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
		})

		expect(body.data?.isPasswordChangeRequired).toBe(true)
	})

	test('unknown email and wrong password return the same 401', async () => {
		const user = await createUser()
		const unknown = await request('POST', '/v1/auth/login', {
			body: {
				email: 'ghost@example.com',
				password: 'whatever123',
			},
		})
		const wrong = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: 'wrongpass123',
			},
		})

		expect(unknown.status).toBe(401)
		expect(wrong.status).toBe(401)
		expect(unknown.body).toEqual(wrong.body)
		expect(wrong.body.code).toBe('UNAUTHORIZED')
	})

	test('suspension is revealed only after a correct password', async () => {
		const user = await createUser({
			suspendedAt: new Date(),
			suspendReason: 'policy violation',
		})
		const wrong = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: 'wrongpass123',
			},
		})
		const right = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
		})

		expect(wrong.status).toBe(401)
		expect(right.status).toBe(403)
		expect(right.body.message).toBe('Account is suspended: policy violation')
		expect(await prisma.session.count()).toBe(0)
	})

	test('malformed JSON -> 400', async () => {
		const { body, status } = await request('POST', '/v1/auth/login', {
			body: '{"email":',
		})

		expect(status).toBe(400)
		expect(body.code).toBe('VALIDATION_ERROR')
		expect(body.message).toBe('Malformed JSON in request body')
	})

	test('invalid body -> 400 with field issues', async () => {
		const { body, status } = await request('POST', '/v1/auth/login', {
			body: {
				email: 'not-an-email',
			},
		})

		expect(status).toBe(400)
		expect(body.message).toBe('Validation failed')
		expect(JSON.stringify(body.error)).toContain('email')
		expect(JSON.stringify(body.error)).toContain('password')
	})
})
