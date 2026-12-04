import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import { env as bunEnv, spawnSync } from 'bun'

import { app } from '@/app'
import { CLIENT_IP_HEADER } from '@/core/http/get-client-ip'
import { logger } from '@/core/logger/logger'
import { env } from '@/env'
import { GetInfoResponseSchema } from '@/schemas/system/system.schemas'
import { CONTRACT_OK, checkContract, request } from '../helpers'

import type { Mock } from 'bun:test'

describe('GET /health and /health/ready', () => {
	test('liveness is public and never needs the database', async () => {
		const { body, status } = await request('GET', '/health', {
			apiKey: null,
		})

		expect(status).toBe(200)
		expect(body.data).toEqual({
			status: 'ok',
		})
	})

	test('readiness is public and checks the database', async () => {
		const { body, status } = await request('GET', '/health/ready', {
			apiKey: null,
		})

		expect(status).toBe(200)
		expect(body.data).toEqual({
			db: 'up',
			status: 'ok',
		})
	})
})

describe('GET /system/info', () => {
	test('missing or wrong API key -> 403', async () => {
		const missing = await request('GET', '/system/info', {
			apiKey: null,
		})
		const wrong = await request('GET', '/system/info', {
			apiKey: 'wrong-api-key',
		})

		expect(missing.status).toBe(403)
		expect(wrong.status).toBe(403)
		expect(wrong.body.code).toBe('FORBIDDEN')
		expect(wrong.body.error).toEqual([
			'Invalid or missing API key',
		])
	})

	test('valid API key -> 200 with host details', async () => {
		const { body, status } = await request<{
			maxCpu: number
			version: string
		}>('GET', '/system/info')

		expect(status).toBe(200)
		expect(body.data?.maxCpu).toBeGreaterThan(0)
		expect(body.data?.version).toBe(env.APP_VERSION)
		expect(checkContract(GetInfoResponseSchema, body.data)).toEqual(CONTRACT_OK)
	})
})

describe('apiKeyGuard logging', () => {
	const childBindings = mock()
	let childSpy: Mock<typeof logger.child>

	beforeEach(() => {
		childBindings.mockClear()
		// requestLogger binds the request logger through logger.child(); record what the guard binds on top of it
		const fake = {
			child: (bindings: object) => {
				childBindings(bindings)

				return fake
			},
			debug: () => undefined,
			error: () => undefined,
			info: () => undefined,
			warn: () => undefined,
		}

		childSpy = spyOn(logger, 'child').mockImplementation((() => fake) as unknown as typeof logger.child)
	})

	afterEach(() => {
		childSpy.mockRestore()
	})

	test('binds a valid x-client-ip to the request logger', async () => {
		await request('GET', '/system/info', {
			headers: {
				[CLIENT_IP_HEADER]: ' 203.0.113.7 ',
			},
		})

		expect(childBindings).toHaveBeenCalledWith({
			clientIp: '203.0.113.7',
		})
	})

	test('skips an invalid x-client-ip and any request without the API key', async () => {
		await request('GET', '/system/info', {
			headers: {
				[CLIENT_IP_HEADER]: 'not-an-ip',
			},
		})
		await request('GET', '/system/info', {
			apiKey: null,
			headers: {
				[CLIENT_IP_HEADER]: '203.0.113.7',
			},
		})

		expect(childBindings).not.toHaveBeenCalledWith(
			expect.objectContaining({
				clientIp: expect.anything(),
			}),
		)
	})
})

describe('app-level middleware', () => {
	test('every response sends Cache-Control: no-store', async () => {
		const health = await request('GET', '/health')
		const forbidden = await request('GET', '/system/info', {
			apiKey: null,
		})
		const missing = await request('GET', '/v1/does-not-exist')

		for (const { headers } of [
			health,
			forbidden,
			missing,
		]) {
			expect(headers.get('cache-control')).toBe('no-store')
		}
	})

	test('unknown routes return the standard 404 envelope', async () => {
		const { body, status } = await request('GET', '/v1/does-not-exist')

		expect(status).toBe(404)
		expect(body).toEqual({
			code: 'NOT_FOUND',
			data: null,
			error: [
				'Route not found',
			],
			message: 'Route not found',
			meta: null,
			statusCode: 404,
		})
	})

	test('bodies over 1MB -> 413', async () => {
		const { body, status } = await request('POST', '/v1/does-not-exist', {
			body: {
				payload: 'x'.repeat(1_100_000),
			},
		})

		expect(status).toBe(413)
		expect(body.code).toBe('PAYLOAD_TOO_LARGE')
	})

	test('malformed JSON in the body never reaches a 500', async () => {
		const { status } = await request('POST', '/v1/does-not-exist', {
			body: '{"broken": ',
		})

		expect(status).toBe(404)
	})

	test('every response carries an x-request-id header', async () => {
		const { headers } = await request('GET', '/system/info')

		expect(headers.get('x-request-id')).toBeTruthy()
	})

	test('an incoming x-request-id is kept', async () => {
		const res = await app.request('/health', {
			headers: {
				'x-request-id': 'trace-123',
			},
		})

		expect(res.headers.get('x-request-id')).toBe('trace-123')
	})
})

describe('GET /openapi.json', () => {
	test('missing API key -> 403', async () => {
		const { status } = await request('GET', '/openapi.json', {
			apiKey: null,
		})

		expect(status).toBe(403)
	})

	test('documents every route with its access level, and not itself', async () => {
		const { body, status } = await request('GET', '/openapi.json')
		// The raw document, not the envelope
		const spec = body as unknown as {
			openapi: string
			paths: Partial<
				Record<
					string,
					{
						get?: {
							security: unknown[]
						}
						post?: {
							security: unknown[]
						}
					}
				>
			>
		}

		expect(status).toBe(200)
		expect(spec.openapi).toStartWith('3.1')
		expect(Object.keys(spec.paths).toSorted((a, b) => a.localeCompare(b))).toEqual([
			'/health',
			'/health/ready',
			'/system/info',
			'/v1/auth/change-password',
			'/v1/auth/login',
			'/v1/auth/logout',
			'/v1/auth/refresh',
			'/v1/auth/userdata',
			'/v1/auth/verify',
		])
		expect(spec.paths['/health']?.get?.security).toEqual([])
		expect(spec.paths['/system/info']?.get?.security).toEqual([
			{
				apiKey: [],
			},
		])
		expect(spec.paths['/v1/auth/login']?.post?.security).toEqual([
			{
				apiKey: [],
			},
		])
		expect(spec.paths['/v1/auth/verify']?.get?.security).toEqual([
			{
				apiKey: [],
				bearerAuth: [],
			},
		])
	})
})

describe('GET /docs', () => {
	test('serves the API reference without the API key, with the document embedded', async () => {
		const res = await app.request('/docs')
		const html = await res.text()

		expect(res.status).toBe(200)
		expect(res.headers.get('content-type')).toStartWith('text/html')
		expect(html).toContain('/system/info')
		expect(html).not.toContain(env.API_KEY)
	})

	// A child process: API_DOCS_ENABLED is read once, when src/app.ts loads. No .env loading, so the env is exactly `childEnv`
	const probeDocsStatus = (childEnv: Record<string, string | undefined>) =>
		spawnSync(
			[
				'bun',
				'--no-env-file',
				'-e',
				"const { app } = await import('@/app'); const res = await app.request('/docs', { headers: { 'x-api-key': Bun.env.API_KEY } }); console.log(res.status)",
			],
			{
				env: {
					...childEnv,
					LOG_LEVEL: 'silent',
				},
				stderr: 'pipe',
				stdout: 'pipe',
			},
		)
			.stdout.toString()
			.trim()

	test('is not registered in production', () => {
		expect(
			probeDocsStatus({
				...bunEnv,
				DB_SSL: 'true',
				NODE_ENV: 'production',
			}),
		).toBe('404')
	})

	test('is not registered when NODE_ENV is unset (fails closed)', () => {
		const { NODE_ENV: _nodeEnv, ...envWithoutNodeEnv } = bunEnv

		expect(probeDocsStatus(envWithoutNodeEnv)).toBe('404')
	})
})
