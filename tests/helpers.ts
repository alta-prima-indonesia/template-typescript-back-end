import { deepEquals } from 'bun'
import { getDotPath, safeParse } from 'valibot'

import { app } from '@/app'
import { env } from '@/env'
import { Prisma } from '@/generated/prisma/client'
import { prisma } from '@/prisma'

import type { GenericSchema } from 'valibot'
import type { ApiResponse } from '@/core/types/app.types'

type RequestOptions = {
	// null = send no x-api-key header
	apiKey?: null | string
	// string = raw body (e.g. malformed JSON); anything else is JSON-encoded
	body?: unknown
	// Extra headers, e.g. x-client-ip for rateLimitGuard
	headers?: Record<string, string>
}

// Empties every table of the Prisma schema. Static model names only (no user input), so the raw statement is safe
export const resetDb = async (): Promise<void> => {
	const tables = Object.values<string>(Prisma.ModelName).map((name) => `"${name}"`)

	// A schema without models has nothing to truncate (TRUNCATE with no table is a syntax error)
	if (tables.length === 0) {
		return
	}

	await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.join(', ')} CASCADE`)
}

// Goes through the full app (middleware, guards, validators, exceptionFilter) without a network socket
export const request = async <T = unknown>(method: string, path: string, options: RequestOptions = {}) => {
	const headers = new Headers(options.headers)

	if (options.apiKey !== null) {
		headers.set('x-api-key', options.apiKey ?? env.API_KEY)
	}

	const { body: rawBody } = options
	const body = typeof rawBody === 'string' || rawBody === undefined ? rawBody : JSON.stringify(rawBody)

	if (body !== undefined) {
		headers.set('content-type', 'application/json')
	}

	const res = await app.request(path, {
		body: body ?? null,
		headers,
		method,
	})
	const json = (await res.json()) as ApiResponse<T>

	return {
		body: json,
		headers: res.headers,
		status: res.status,
	}
}

// Runtime contract check of a success body (response schemas are compile-time only in the server). Expect
// CONTRACT_OK: the data parses with its response schema and comes out unchanged. Object schemas
// strip unknown keys, so an extra field (a leak through a widened select) fails as well as a missing or malformed one
export const CONTRACT_OK = {
	issues: [],
	isUnchanged: true,
}

export const checkContract = (schema: GenericSchema, data: unknown) => {
	const result = safeParse(schema, data)

	return {
		issues: result.issues?.map((issue) => `${getDotPath(issue) ?? '(root)'}: ${issue.message}`) ?? [],
		isUnchanged: result.success && deepEquals(result.output, data, true),
	}
}
