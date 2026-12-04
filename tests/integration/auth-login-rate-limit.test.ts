import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'

import { CLIENT_IP_HEADER } from '@/core/http/get-client-ip'
import { LOGIN_RATE_LIMIT } from '@/modules/auth/auth.constants'
import { createUser, request, resetDb } from '../helpers'

// The guard's counters outlive a test (module state), so every test uses its own IP (TEST-NET-3, RFC 5737)
let ipSequence = 0

const nextClientIp = () => {
	ipSequence += 1

	return `203.0.113.${ipSequence}`
}

const attemptLogin = (email: string, password: string, clientIp?: string) =>
	request('POST', '/v1/auth/login', {
		body: {
			email,
			password,
		},
		...(clientIp === undefined
			? {}
			: {
					headers: {
						[CLIENT_IP_HEADER]: clientIp,
					},
				}),
	})

// Sequential on purpose: the guard counts each attempt before the next one starts
const loginStatuses = async (times: number, email: string, password: string, clientIp?: string) => {
	const statuses: number[] = []

	for (let i = 0; i < times; i += 1) {
		// Sequential on purpose: the counter depends on the order of attempts
		statuses.push((await attemptLogin(email, password, clientIp)).status)
	}

	return statuses
}

const repeat = (status: number, times: number) =>
	Array.from(
		{
			length: times,
		},
		() => status,
	)

beforeEach(resetDb)

afterEach(() => {
	setSystemTime()
})

describe('POST /v1/auth/login rate limit', () => {
	test('blocks a client IP after the failed-attempt limit, even with the right password', async () => {
		const user = await createUser()
		const clientIp = nextClientIp()

		expect(await loginStatuses(LOGIN_RATE_LIMIT.limit, user.email, 'wrong-password', clientIp)).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))

		const { body, headers, status } = await attemptLogin(user.email, user.password, clientIp)
		const retryAfter = Number(headers.get('retry-after'))

		expect(status).toBe(429)
		expect(body.code).toBe('TOO_MANY_REQUESTS')
		expect(retryAfter).toBeGreaterThan(0)
		expect(retryAfter).toBeLessThanOrEqual(LOGIN_RATE_LIMIT.windowMs / 1000)
	})

	test('counts per client IP', async () => {
		const user = await createUser()

		expect(await loginStatuses(LOGIN_RATE_LIMIT.limit, user.email, 'wrong-password', nextClientIp())).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))

		const { status } = await attemptLogin(user.email, user.password, nextClientIp())

		expect(status).toBe(200)
	})

	test('IPv6 addresses in one /64 share a bucket; another /64 does not', async () => {
		const user = await createUser()
		// IPv6 documentation prefix (RFC 3849); the third hextet keeps this test's /64 unique
		const prefix = `2001:db8:${ipSequence + 1}:1`

		ipSequence += 1

		expect(await loginStatuses(LOGIN_RATE_LIMIT.limit, user.email, 'wrong-password', `${prefix}::1`)).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))
		expect((await attemptLogin(user.email, user.password, `${prefix}:ffff:0:0:2`)).status).toBe(429)
		expect((await attemptLogin(user.email, user.password, `2001:db8:${ipSequence}:2::1`)).status).toBe(200)
	})

	test('a zone ID does not split an IPv6 bucket', async () => {
		const user = await createUser()
		const prefix = `2001:db8:${ipSequence + 1}:1`

		ipSequence += 1

		expect(await loginStatuses(LOGIN_RATE_LIMIT.limit, user.email, 'wrong-password', `${prefix}::1%eth0`)).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))
		expect((await attemptLogin(user.email, user.password, `${prefix}::1`)).status).toBe(429)
	})

	test('an IPv4-mapped IPv6 address counts as its IPv4 address, whatever its written form', async () => {
		const user = await createUser()
		const clientIp = nextClientIp()
		const [a = 0, b = 0, c = 0, d = 0] = clientIp.split('.').map(Number)
		const forms = [
			`::ffff:${clientIp}`,
			// Hex, as some stacks print it
			`::ffff:${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`,
			// Uncompressed, upper case
			`0:0:0:0:0:FFFF:${clientIp}`,
		]
		const statuses: number[] = []

		for (let i = 0; i < LOGIN_RATE_LIMIT.limit; i += 1) {
			statuses.push((await attemptLogin(user.email, 'wrong-password', forms[i % forms.length])).status)
		}

		expect(statuses).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))
		expect((await attemptLogin(user.email, user.password, clientIp)).status).toBe(429)
	})

	test('IPv4-mapped addresses of different IPv4 clients do not share a bucket', async () => {
		const user = await createUser()
		const blocked = nextClientIp()

		expect(await loginStatuses(LOGIN_RATE_LIMIT.limit, user.email, 'wrong-password', `::ffff:${blocked}`)).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))
		expect((await attemptLogin(user.email, user.password, `::ffff:${nextClientIp()}`)).status).toBe(200)
	})

	test('successful logins do not count', async () => {
		const user = await createUser()
		const clientIp = nextClientIp()

		const statuses = await loginStatuses(LOGIN_RATE_LIMIT.limit + 1, user.email, user.password, clientIp)

		expect(statuses).toEqual(repeat(200, LOGIN_RATE_LIMIT.limit + 1))
	})

	test('the block ends with the window', async () => {
		const user = await createUser()
		const clientIp = nextClientIp()

		expect(await loginStatuses(LOGIN_RATE_LIMIT.limit, user.email, 'wrong-password', clientIp)).toEqual(repeat(401, LOGIN_RATE_LIMIT.limit))
		expect((await attemptLogin(user.email, user.password, clientIp)).status).toBe(429)

		setSystemTime(new Date(Date.now() + LOGIN_RATE_LIMIT.windowMs))

		expect((await attemptLogin(user.email, user.password, clientIp)).status).toBe(200)
	})

	test(
		'a missing or invalid x-client-ip is not limited',
		async () => {
			const user = await createUser()

			const attempts = LOGIN_RATE_LIMIT.limit + 1
			const withoutHeader = await loginStatuses(attempts, user.email, 'wrong-password')
			const withInvalidHeader = await loginStatuses(attempts, user.email, 'wrong-password', 'not-an-ip')

			expect([
				...withoutHeader,
				...withInvalidHeader,
			]).not.toContain(429)
		},
		{
			// 22 sequential argon2 verifications take 3-5 s, at the edge of the 5 s default
			timeout: 15_000,
		},
	)
})
