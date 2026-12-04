import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { UnauthorizedError } from '@/core/errors/app-error'
import { exceptionFilter } from '@/core/errors/exception.filter'
import { rateLimitGuard } from '@/core/guards/rate-limit.guard'
import { CLIENT_IP_HEADER } from '@/core/http/get-client-ip'

import type { AppEnv } from '@/core/types/app.types'

const LIMIT = 2

// A fresh guard per app: its counters live in the closure
const buildApp = () =>
	new Hono<AppEnv>()
		.post(
			'/attempt',
			rateLimitGuard({
				failureStatuses: [
					401,
				],
				limit: LIMIT,
				windowMs: 60_000,
			}),
			async (c) => {
				const { isValid } = await c.req.json<{
					isValid: boolean
				}>()

				if (!isValid) {
					throw new UnauthorizedError('Invalid credentials')
				}

				return c.json({
					ok: true,
				})
			},
		)
		.onError(exceptionFilter)

const attempt = (app: ReturnType<typeof buildApp>, ip: string | null, isValid: boolean) =>
	app.request('/attempt', {
		body: JSON.stringify({
			isValid,
		}),
		headers: ip
			? {
					[CLIENT_IP_HEADER]: ip,
				}
			: {},
		method: 'POST',
	})

describe('rateLimitGuard', () => {
	test('blocks a client after `limit` failed attempts -> 429 with Retry-After', async () => {
		const app = buildApp()

		for (let i = 0; i < LIMIT; i += 1) {
			expect((await attempt(app, '203.0.113.7', false)).status).toBe(401)
		}

		const blocked = await attempt(app, '203.0.113.7', true)
		const body = (await blocked.json()) as {
			code: string
		}

		expect(blocked.status).toBe(429)
		expect(body.code).toBe('TOO_MANY_REQUESTS')
		expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
	})

	test('successful attempts are not counted', async () => {
		const app = buildApp()

		for (let i = 0; i < LIMIT + 2; i += 1) {
			expect((await attempt(app, '203.0.113.7', true)).status).toBe(200)
		}
	})

	test('clients are counted apart; IPv6 addresses share their /64 bucket', async () => {
		const app = buildApp()

		await attempt(app, '2001:db8:1:2::1', false)
		await attempt(app, '2001:db8:1:2::ffff', false)

		expect((await attempt(app, '2001:db8:1:2:aaaa::', true)).status).toBe(429)
		expect((await attempt(app, '2001:db8:1:3::1', true)).status).toBe(200)
		expect((await attempt(app, '203.0.113.8', true)).status).toBe(200)
	})

	test('an IPv4-mapped IPv6 address counts as its IPv4 client', async () => {
		const app = buildApp()

		await attempt(app, '203.0.113.9', false)
		await attempt(app, '::ffff:203.0.113.9', false)

		expect((await attempt(app, '::ffff:cb00:7109', true)).status).toBe(429)
	})

	test('requests without a valid x-client-ip are never limited', async () => {
		const app = buildApp()

		for (let i = 0; i < LIMIT + 1; i += 1) {
			expect((await attempt(app, null, false)).status).toBe(401)
		}
	})
})
