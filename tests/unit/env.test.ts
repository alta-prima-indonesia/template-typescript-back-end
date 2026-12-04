import { describe, expect, test } from 'bun:test'
import { safeParse } from 'valibot'

import { EnvSchema } from '@/env'

const BASE = {
	API_KEY: 'k'.repeat(32),
	AUTH_ACCESS_TOKEN_SECRET: 's'.repeat(32),
	DATABASE_URL: 'postgresql://app@db.example.com:5432/app?schema=public',
	DB_SSL: 'true',
}

const PRODUCTION = {
	...BASE,
	NODE_ENV: 'production',
}

const parse = (input: Record<string, string>) => safeParse(EnvSchema, input)

const issueKeys = (input: Record<string, string>) => {
	const result = parse(input)

	return result.success ? [] : result.issues.map((issue) => issue.path?.[0]?.key)
}

describe('EnvSchema', () => {
	test('production with DB_SSL=true and a plain URL is valid', () => {
		expect(parse(PRODUCTION).success).toBe(true)
	})

	test('production requires DB_SSL=true', () => {
		expect(
			issueKeys({
				...PRODUCTION,
				DB_SSL: 'false',
			}),
		).toEqual([
			'DB_SSL',
		])
	})

	test('an API_KEY shorter than 32 characters is rejected', () => {
		expect(
			issueKeys({
				...BASE,
				API_KEY: 'short',
			}),
		).toEqual([
			'API_KEY',
		])
	})

	test('a AUTH_ACCESS_TOKEN_SECRET shorter than 32 characters is rejected', () => {
		expect(
			issueKeys({
				...BASE,
				AUTH_ACCESS_TOKEN_SECRET: 'short',
			}),
		).toEqual([
			'AUTH_ACCESS_TOKEN_SECRET',
		])
	})

	// pg applies these over the ssl option, so DB_SSL would not decide TLS
	test.each([
		'ssl=0',
		'ssl=no-verify',
		'sslmode=disable',
		'sslrootcert=/tmp/ca.pem',
		'sslcert=/tmp/client.pem',
		'sslkey=/tmp/client.key',
	])('DATABASE_URL with %s is rejected in every environment', (param) => {
		for (const input of [
			BASE,
			PRODUCTION,
		]) {
			expect(
				issueKeys({
					...input,
					DATABASE_URL: `${BASE.DATABASE_URL}&${param}`,
				}),
			).toEqual([
				'DATABASE_URL',
			])
		}
	})
})
