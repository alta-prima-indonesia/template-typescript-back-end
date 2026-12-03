import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { exceptionFilter } from '@/core/errors/exception.filter'
import { apiKeyGuard } from '@/core/guards/api-key.guard'
import { env } from '@/env'

import type { AppEnv } from '@/core/types/app.types'

const PUBLIC_PATH = '/public'

// Minimal app: the guard in front of one protected and one skipped route
const app = new Hono<AppEnv>()
	.use(
		apiKeyGuard({
			skipPaths: [
				PUBLIC_PATH,
			],
		}),
	)
	.get('/protected', (c) => c.text('ok'))
	.get(PUBLIC_PATH, (c) => c.text('ok'))

app.onError(exceptionFilter)

const statusWith = async (apiKey: string | null, path = '/protected') => {
	const headers = new Headers()

	if (apiKey !== null) {
		headers.set('x-api-key', apiKey)
	}

	const res = await app.request(path, {
		headers,
	})

	return res.status
}

describe('apiKeyGuard', () => {
	test('accepts the configured key', async () => {
		expect(await statusWith(env.API_KEY)).toBe(200)
	})

	test('rejects a wrong key of the same length', async () => {
		const lastChar = env.API_KEY.at(-1) === 'a' ? 'b' : 'a'

		expect(await statusWith(`${env.API_KEY.slice(0, -1)}${lastChar}`)).toBe(403)
	})

	test('rejects keys of a different length (prefix, extension, empty)', async () => {
		expect(await statusWith(env.API_KEY.slice(0, -1))).toBe(403)
		expect(await statusWith(`${env.API_KEY}x`)).toBe(403)
		expect(await statusWith('')).toBe(403)
	})

	test('rejects a request without the header', async () => {
		expect(await statusWith(null)).toBe(403)
	})

	test('lets skipped paths through without a key', async () => {
		expect(await statusWith(null, PUBLIC_PATH)).toBe(200)
	})
})
