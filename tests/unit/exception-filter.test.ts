import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { BusinessRuleError, ConflictError, ReferenceNotFoundError, TooManyRequestsError, UnauthorizedError } from '@/core/errors/app-error'
import { exceptionFilter } from '@/core/errors/exception.filter'
import { logger } from '@/core/logger/logger'
import { Prisma } from '@/generated/prisma/client'

import type { Mock } from 'bun:test'
import type { ApiResponse, AppEnv } from '@/core/types/app.types'

const CLIENT_VERSION = '7.10.1'

// Minimal app whose only route throws the given error
const respondWith = async (error: unknown) => {
	const app = new Hono<AppEnv>().get('/boom', () => {
		throw error
	})

	app.onError(exceptionFilter)

	const res = await app.request('/boom')

	return {
		body: (await res.json()) as ApiResponse<null>,
		status: res.status,
	}
}

const knownError = (code: string, meta: Record<string, unknown> = {}) =>
	new Prisma.PrismaClientKnownRequestError('internal prisma details: SELECT * FROM "User"', {
		clientVersion: CLIENT_VERSION,
		code,
		meta,
	})

describe('exceptionFilter', () => {
	let logError: Mock<typeof logger.error>
	let logWarn: Mock<typeof logger.warn>

	beforeEach(() => {
		logError = spyOn(logger, 'error')
		logWarn = spyOn(logger, 'warn')
	})

	afterEach(() => {
		logError.mockRestore()
		logWarn.mockRestore()
	})

	test('AppError keeps its status, message and code', async () => {
		const { body, status } = await respondWith(new UnauthorizedError('Unauthorized: nope'))

		expect(status).toBe(401)
		expect(body).toEqual({
			code: 'UNAUTHORIZED',
			data: null,
			error: [
				'Unauthorized: nope',
			],
			message: 'Unauthorized: nope',
			meta: null,
			statusCode: 401,
		})
		expect(logError).not.toHaveBeenCalled()
		expect(logWarn).not.toHaveBeenCalled()
	})

	test('BusinessRuleError -> 422 with the rule ID as code', async () => {
		const { body, status } = await respondWith(new BusinessRuleError('BR-ORD-01', 'An order needs at least one item'))

		expect(status).toBe(422)
		expect(body.code).toBe('BR-ORD-01')
		expect(body.message).toBe('An order needs at least one item')
	})

	test('TooManyRequestsError -> 429 TOO_MANY_REQUESTS', async () => {
		const { body, status } = await respondWith(new TooManyRequestsError('Too many failed attempts, try again later'))

		expect(status).toBe(429)
		expect(body.code).toBe('TOO_MANY_REQUESTS')
	})

	test('ReferenceNotFoundError -> 422 REFERENCE_NOT_FOUND naming the field', async () => {
		const { body, status } = await respondWith(new ReferenceNotFoundError('customerId'))

		expect(status).toBe(422)
		expect(body.code).toBe('REFERENCE_NOT_FOUND')
		expect(body.error).toEqual([
			{
				errors: [
					'Referenced record does not exist',
				],
				name: [
					'customerId',
				],
			},
		])
	})

	test('an AppError with an event is logged at warn (security events)', async () => {
		await respondWith(
			new UnauthorizedError('Invalid email or password', {
				event: 'auth.sign_in_failed',
			}),
		)

		expect(logWarn).toHaveBeenCalledTimes(1)
		expect(logError).not.toHaveBeenCalled()
	})

	test('P2002 maps the pg index name to field names', async () => {
		const meta = {
			driverAdapterError: {
				cause: {
					constraint: {
						index: 'User_email_key',
					},
				},
			},
			modelName: 'User',
		}
		const { body, status } = await respondWith(knownError('P2002', meta))

		expect(status).toBe(409)
		expect(body.code).toBe('DUPLICATE_VALUE')
		expect(body.error).toEqual([
			'Field [email] must be unique',
		])
	})

	test('P2002 on a composite unique index lists every field', async () => {
		const meta = {
			driverAdapterError: {
				cause: {
					constraint: {
						index: 'UserRole_userId_roleId_key',
					},
				},
			},
			modelName: 'UserRole',
		}
		const { body } = await respondWith(knownError('P2002', meta))

		expect(body.error).toEqual([
			'Field [userId.roleId] must be unique',
		])
	})

	test('P2003 -> 422 REFERENCE_NOT_FOUND naming the field from the fkey name', async () => {
		const meta = {
			driverAdapterError: {
				cause: {
					constraint: {
						index: 'User_createdById_fkey',
					},
				},
			},
			modelName: 'User',
		}
		const { body, status } = await respondWith(knownError('P2003', meta))

		expect(status).toBe(422)
		expect(body.code).toBe('REFERENCE_NOT_FOUND')
		expect(body.error).toEqual([
			{
				errors: [
					'Referenced record does not exist',
				],
				name: [
					'createdById',
				],
			},
		])
	})

	test('a custom-named constraint never reaches the client', async () => {
		const meta = {
			driverAdapterError: {
				cause: {
					constraint: {
						index: 'fk_custom_customer',
					},
				},
			},
			modelName: 'Product',
		}
		const { body } = await respondWith(knownError('P2003', meta))

		expect(body.error).toEqual([
			'Referenced record does not exist',
		])
		expect(JSON.stringify(body)).not.toContain('fk_custom_customer')
	})

	test('P2003 / P2025 never echo the Prisma message', async () => {
		const fk = await respondWith(knownError('P2003'))
		const notFound = await respondWith(knownError('P2025'))

		expect(fk.status).toBe(422)
		expect(JSON.stringify(fk.body)).not.toContain('SELECT')
		expect(notFound.status).toBe(404)
		expect(notFound.body.code).toBe('NOT_FOUND')
		expect(notFound.body.error).toEqual([
			'Record not found',
		])
	})

	test('unmapped Prisma code -> generic 500, logged', async () => {
		const { body, status } = await respondWith(knownError('P2000'))

		expect(status).toBe(500)
		expect(body.error).toEqual([
			'Internal server error',
		])
		expect(logError).toHaveBeenCalledTimes(1)
	})

	test('unknown errors -> generic 500 without leaking the message', async () => {
		const { body, status } = await respondWith(new ReferenceError('secretVariable is not defined'))

		expect(status).toBe(500)
		expect(body).toEqual({
			code: 'INTERNAL_ERROR',
			data: null,
			error: [
				'Internal server error',
			],
			message: 'Internal server error',
			meta: null,
			statusCode: 500,
		})
		expect(JSON.stringify(body)).not.toContain('secretVariable')
		expect(logError).toHaveBeenCalledTimes(1)
	})

	test('4xx errors without an event are not logged', async () => {
		await respondWith(new ConflictError('dup'))

		expect(logError).not.toHaveBeenCalled()
		expect(logWarn).not.toHaveBeenCalled()
	})
})
