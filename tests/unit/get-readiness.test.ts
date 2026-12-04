import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { exceptionFilter } from '@/core/errors/exception.filter'
import { logger } from '@/core/logger/logger'
import { healthRoutes } from '@/modules/health/health.routes'

import type { Mock } from 'bun:test'
import type { ApiResponse, AppEnv } from '@/core/types/app.types'
import type { PrismaClient } from '@/generated/prisma/client'

// The Prisma client is a proxy (spyOn cannot patch it), so the router gets a fake client through context
const appWith = (prisma: Pick<PrismaClient, '$queryRaw'>) =>
	new Hono<AppEnv>()
		.use(async (c, next) => {
			c.set('prisma', prisma as PrismaClient)
			await next()
		})
		.route('/', healthRoutes)
		.onError(exceptionFilter)

const unreachable = appWith({
	$queryRaw: (() => Promise.reject(new Error('connection refused'))) as unknown as PrismaClient['$queryRaw'],
})

describe('health routes with the database down', () => {
	let logError: Mock<typeof logger.error>

	beforeEach(() => {
		logError = spyOn(logger, 'error')
	})

	afterEach(() => {
		logError.mockRestore()
	})

	test('GET /health/ready -> 503 envelope, logged once', async () => {
		const res = await unreachable.request('/health/ready')

		expect(res.status).toBe(503)
		expect((await res.json()) as ApiResponse).toEqual({
			code: 'SERVICE_UNAVAILABLE',
			data: null,
			error: [
				'Database unreachable',
			],
			message: 'Database unreachable',
			meta: null,
			statusCode: 503,
		})
		expect(logError).toHaveBeenCalledTimes(1)
	})

	test('GET /health stays 200: liveness never touches the database', async () => {
		const res = await unreachable.request('/health')

		expect(res.status).toBe(200)
		expect(((await res.json()) as ApiResponse).data).toEqual({
			status: 'ok',
		})
	})
})
