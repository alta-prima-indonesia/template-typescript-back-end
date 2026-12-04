import { isIP } from 'node:net'

import type { Context } from 'hono'
import type { AppEnv } from '@/core/types/app.types'

// Set by the trusted caller (e.g. a BFF) from the end user's address. Trusted only because apiKeyGuard runs first: no other caller reaches here
export const CLIENT_IP_HEADER = 'x-client-ip'

// The end user's address, or null when the header is missing or invalid. A zone ID is dropped: isIP accepts
// `fe80::1%eth0`, PostgreSQL's inet rejects it
export const getClientIp = (c: Context<AppEnv>): null | string => {
	const clientIp = c.req.header(CLIENT_IP_HEADER)?.trim() ?? ''

	if (isIP(clientIp) === 0) {
		return null
	}

	const [address = null] = clientIp.split('%')

	return address
}
