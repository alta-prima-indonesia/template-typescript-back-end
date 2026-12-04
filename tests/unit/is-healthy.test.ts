import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { serve } from 'bun'

import { isHealthy } from '@/shared/utils/is-healthy'

const SLOW_MS = 1000

const stub = serve({
	fetch: async (req) => {
		const { pathname } = new URL(req.url)

		if (pathname === '/slow') {
			await Bun.sleep(SLOW_MS)
		}

		return new Response(null, {
			status: pathname === '/down' ? 503 : 200,
		})
	},
	port: 0,
})

// Bound and released before the tests, so nothing listens on it
let closedPort = 0

beforeAll(async () => {
	const probe = serve({
		fetch: () => new Response(null),
		port: 0,
	})

	closedPort = probe.port ?? 0
	await probe.stop(true)
})

afterAll(async () => {
	await stub.stop(true)
})

describe('isHealthy (the --healthcheck probe)', () => {
	test('a 2xx answer is healthy', async () => {
		expect(await isHealthy(`${stub.url.origin}/ready`, 500)).toBe(true)
	})

	test('a 503 answer is unhealthy', async () => {
		expect(await isHealthy(`${stub.url.origin}/down`, 500)).toBe(false)
	})

	test('a refused connection is unhealthy', async () => {
		expect(await isHealthy(`http://127.0.0.1:${closedPort}/ready`, 500)).toBe(false)
	})

	test('no answer within the deadline is unhealthy', async () => {
		const started = performance.now()

		expect(await isHealthy(`${stub.url.origin}/slow`, 50)).toBe(false)
		expect(performance.now() - started).toBeLessThan(SLOW_MS)
	})
})
