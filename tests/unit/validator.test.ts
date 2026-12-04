import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { email as vEmail, minLength as vMinLength, object as vObject, pipe as vPipe, string as vString } from 'valibot'

import { exceptionFilter } from '@/core/errors/exception.filter'
import { validate } from '@/core/http/validator'

import type { ApiResponse, AppEnv } from '@/core/types/app.types'

const BodySchema = vObject({
	email: vPipe(vString(), vEmail('invalid email')),
	profile: vObject({
		name: vPipe(vString(), vMinLength(2, 'name too short')),
	}),
})

const app = new Hono<AppEnv>().post('/echo', validate('json', BodySchema), (c) => c.json(c.req.valid('json')))

app.onError(exceptionFilter)

const post = async (body: unknown) => {
	const res = await app.request('/echo', {
		body: JSON.stringify(body),
		headers: {
			'content-type': 'application/json',
		},
		method: 'POST',
	})

	return {
		body: (await res.json()) as ApiResponse<null>,
		status: res.status,
	}
}

describe('validate()', () => {
	test('invalid input -> 400 envelope with one { errors, name: path } per issue', async () => {
		const { body, status } = await post({
			email: 'nope',
			profile: {
				name: 'a',
			},
		})

		expect(status).toBe(400)
		expect(body.code).toBe('VALIDATION_ERROR')
		expect(body.message).toBe('Validation failed')
		expect(body.error).toEqual([
			{
				errors: [
					'invalid email',
				],
				name: [
					'email',
				],
			},
			{
				errors: [
					'name too short',
				],
				name: [
					'profile',
					'name',
				],
			},
		])
	})

	test('valid input reaches the handler with unknown keys stripped', async () => {
		const { body, status } = await post({
			email: 'a@example.com',
			extra: true,
			profile: {
				name: 'Ann',
			},
		})

		expect(status).toBe(200)
		expect(body).toEqual({
			email: 'a@example.com',
			profile: {
				name: 'Ann',
			},
		} as never)
	})
})
