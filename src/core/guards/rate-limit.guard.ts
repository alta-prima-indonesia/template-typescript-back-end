import { isIP } from 'node:net'

import { TooManyRequestsError } from '@/core/errors/app-error'
import { CLIENT_IP_HEADER, getClientIp } from '@/core/http/get-client-ip'
import { getLogger } from '@/core/logger/logger'

import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '@/core/types/app.types'

// One IPv6 subscriber usually holds a whole /64, so its addresses share one bucket
const IPV6_PREFIX_HEXTETS = 4

const IPV6_HEXTETS = 8

const BYTE = 256

// `::ffff:0:0/96`: five zero hextets, then ffff
const IPV4_MAPPED_PREFIX = [
	0,
	0,
	0,
	0,
	0,
	0xff_ff,
]

type RateLimitGuardOptions = {
	// Response statuses that count as a failed attempt (for login: 401)
	failureStatuses: number[]
	// Failed attempts allowed per client within one window
	limit: number
	windowMs: number
}

type Attempts = {
	count: number
	resetAt: number
}

// One group of a valid IPv6 address as hextets; an embedded IPv4 group (`64:ff9b::1.2.3.4`) fills two
const toHextets = (part: string): number[] =>
	part === ''
		? []
		: part.split(':').flatMap((group) => {
				if (!group.includes('.')) {
					return [
						Number.parseInt(group, 16),
					]
				}

				const [a = 0, b = 0, c = 0, d = 0] = group.split('.').map(Number)

				return [
					a * BYTE + b,
					c * BYTE + d,
				]
			})

// Bucket key: an IPv4 address as is, an IPv6 address as its /64 prefix. Parsed to numbers, so the written form (case,
// `::` or not, dotted or hex IPv4-mapped) never splits or merges buckets; getClientIp already dropped any zone ID
const toClientKey = (ip: string): string => {
	if (isIP(ip) === 4) {
		return ip
	}

	const [head = '', tail] = ip.split('::')
	const headHextets = toHextets(head)
	const tailHextets = toHextets(tail ?? '')
	const hextets = [
		...headHextets,
		...Array.from(
			{
				length: IPV6_HEXTETS - headHextets.length - tailHextets.length,
			},
			() => 0,
		),
		...tailHextets,
	]

	// An IPv4-mapped address is that IPv4 client
	if (IPV4_MAPPED_PREFIX.every((hextet, index) => hextets[index] === hextet)) {
		const [high = 0, low = 0] = hextets.slice(IPV4_MAPPED_PREFIX.length)

		return [
			Math.floor(high / BYTE),
			high % BYTE,
			Math.floor(low / BYTE),
			low % BYTE,
		].join('.')
	}

	return `${hextets
		.slice(0, IPV6_PREFIX_HEXTETS)
		.map((hextet) => hextet.toString(16))
		.join(':')}::/64`
}

// Lazy sweep (no timer to stop on shutdown) keeps memory bounded by the clients that failed within one window
const sweepExpired = (attemptsByClient: Map<string, Attempts>, now: number): void => {
	for (const [key, entry] of attemptsByClient) {
		if (entry.resetAt <= now) {
			attemptsByClient.delete(key)
		}
	}
}

// Undoes the pre-count of a request that did not fail; only failures are kept, so successes and 400s from many
// addresses do not grow the map
const release = (attemptsByClient: Map<string, Attempts>, clientKey: string, attempts: Attempts): void => {
	attempts.count -= 1

	if (attempts.count === 0 && attemptsByClient.get(clientKey) === attempts) {
		attemptsByClient.delete(clientKey)
	}
}

/**
 * Per route, before validate(): limits failed attempts per client, keyed by IPv4 address or IPv6 /64. State
 * lives in this process (move it to a shared store such as Redis when that matters), so a restart clears it and each replica counts on its own.
 * Without a valid `x-client-ip` the request is not limited: behind a BFF every request comes from its address, so one shared
 * bucket would lock every user out.
 */
export const rateLimitGuard = (options: RateLimitGuardOptions): MiddlewareHandler<AppEnv> => {
	const attemptsByClient = new Map<string, Attempts>()
	let nextSweepAt = 0

	return async (c, next) => {
		const clientIp = getClientIp(c)

		if (clientIp === null) {
			getLogger(c).warn(
				{
					event: 'rate_limit.no_client_ip',
				},
				`Missing or invalid ${CLIENT_IP_HEADER}; rate limit not applied`,
			)

			return await next()
		}

		const clientKey = toClientKey(clientIp)
		const now = Date.now()

		if (now >= nextSweepAt) {
			sweepExpired(attemptsByClient, now)
			nextSweepAt = now + options.windowMs
		}

		const current = attemptsByClient.get(clientKey)
		const attempts =
			current && current.resetAt > now
				? current
				: {
						count: 0,
						resetAt: now + options.windowMs,
					}

		if (attempts.count >= options.limit) {
			c.header('Retry-After', String(Math.ceil((attempts.resetAt - now) / 1000)))

			throw new TooManyRequestsError('Too many failed attempts, try again later', {
				event: 'rate_limit.blocked',
			})
		}

		// Counted before the handler runs, so parallel requests cannot all pass the check; undone unless it failed
		attempts.count += 1
		attemptsByClient.set(clientKey, attempts)

		let isFailure = false

		try {
			await next()
			// An AppError thrown downstream is already rendered by exceptionFilter here, so its status is readable
			isFailure = options.failureStatuses.includes(c.res.status)
		} finally {
			// Also runs when next() rethrows (a non-Error throw skips onError): that request is not a failed attempt
			if (!isFailure) {
				release(attemptsByClient, clientKey, attempts)
			}
		}
	}
}
