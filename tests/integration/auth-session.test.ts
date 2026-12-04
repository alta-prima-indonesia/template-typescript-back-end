import { beforeEach, describe, expect, test } from 'bun:test'
import { sign } from 'hono/jwt'

import { ACCESS_TOKEN_KEY } from '@/core/auth/access-token-key'
import { JWT_ALGORITHM } from '@/core/auth/jwt'
import { prisma } from '@/prisma'
import { GetUserdataResponseSchema } from '@/schemas/auth/auth.schemas'
import { CONTRACT_OK, checkContract, createUser, decodeJwtPayload, login, request, resetDb } from '../helpers'

beforeEach(resetDb)

const sessionIdOf = (token: string): string => String(decodeJwtPayload(token)['sid'])

describe('jwtGuard', () => {
	test('missing Authorization header -> 401', async () => {
		const { body, status } = await request('GET', '/v1/auth/verify')

		expect(status).toBe(401)
		expect(body.message).toBe('Unauthorized: Missing or invalid Authorization header')
	})

	test('tampered token -> 401', async () => {
		const user = await createUser()
		const token = await login(user.email)
		const { status } = await request('GET', '/v1/auth/verify', {
			token: `${token.slice(0, -2)}xx`,
		})

		expect(status).toBe(401)
	})

	test('a correctly signed token with an invalid payload -> 401', async () => {
		const now = Math.floor(Date.now() / 1000)
		const payloads = [
			{
				exp: now + 60,
				iat: now,
			},
			{
				exp: now + 60,
				iat: now,
				// UUIDv4: the guard accepts only a UUIDv7 session id
				sid: '3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b',
			},
		]

		for (const payload of payloads) {
			const { body, status } = await request('GET', '/v1/auth/verify', {
				token: await sign(payload, ACCESS_TOKEN_KEY, JWT_ALGORITHM),
			})

			expect(status).toBe(401)
			expect(body.message).toBe('Unauthorized: Invalid token payload')
		}
	})

	test('expired session -> 401 even if the JWT is still valid', async () => {
		const user = await createUser()
		const token = await login(user.email)

		await prisma.session.update({
			data: {
				expiresAt: new Date(Date.now() - 1000),
			},
			where: {
				id: sessionIdOf(token),
			},
		})

		const { body, status } = await request('GET', '/v1/auth/verify', {
			token,
		})

		expect(status).toBe(401)
		expect(body.message).toBe('Unauthorized: Session expired')
	})

	test('suspension applies immediately to existing sessions -> 403', async () => {
		const user = await createUser()
		const token = await login(user.email)

		await prisma.credential.update({
			data: {
				suspendedAt: new Date(),
			},
			where: {
				id: user.credentialId,
			},
		})

		const { status } = await request('GET', '/v1/auth/userdata', {
			token,
		})

		expect(status).toBe(403)
	})
})

describe('GET /v1/auth/verify and /userdata', () => {
	test('verify reports the session state', async () => {
		const user = await createUser()
		const token = await login(user.email)
		const { body, status } = await request('GET', '/v1/auth/verify', {
			token,
		})

		expect(status).toBe(200)
		expect(body.data).toEqual({
			isAuthenticated: true,
			isPasswordChangeRequired: false,
		})
	})

	// Only change-password and logout stay open while the flag is set
	test('a required password change -> 403 on verify and userdata, logout still works', async () => {
		const user = await createUser({
			isPasswordChangeRequired: true,
		})
		const token = await login(user.email)
		const verify = await request('GET', '/v1/auth/verify', {
			token,
		})
		const userdata = await request('GET', '/v1/auth/userdata', {
			token,
		})

		expect(verify.status).toBe(403)
		expect(verify.body.message).toBe('Password change required')
		expect(userdata.status).toBe(403)

		const logout = await request('POST', '/v1/auth/logout', {
			token,
		})

		expect(logout.status).toBe(200)
	})

	test('userdata returns the profile of the token owner', async () => {
		const user = await createUser({
			name: 'Jane Doe',
		})
		await createUser()
		const token = await login(user.email)
		const { body, status } = await request('GET', '/v1/auth/userdata', {
			token,
		})

		expect(status).toBe(200)
		expect(body.data).toEqual({
			email: user.email,
			id: user.id,
			name: 'Jane Doe',
		})
		expect(checkContract(GetUserdataResponseSchema, body.data)).toEqual(CONTRACT_OK)
	})
})

describe('POST /v1/auth/logout', () => {
	test('revokes the session: the same token is rejected afterwards', async () => {
		const user = await createUser()
		const token = await login(user.email)

		const logout = await request('POST', '/v1/auth/logout', {
			token,
		})
		const after = await request('GET', '/v1/auth/verify', {
			token,
		})
		const again = await request('POST', '/v1/auth/logout', {
			token,
		})

		expect(logout.status).toBe(200)
		expect(logout.body.data).toBeNull()
		expect(after.status).toBe(401)
		expect(after.body.message).toBe('Unauthorized: Session has been logged out or revoked')
		expect(again.status).toBe(401)
	})

	test('only the logged-out session is revoked', async () => {
		const user = await createUser()
		const first = await login(user.email)
		const second = await login(user.email)

		await request('POST', '/v1/auth/logout', {
			token: first,
		})

		const { status } = await request('GET', '/v1/auth/verify', {
			token: second,
		})

		expect(status).toBe(200)
	})
})
