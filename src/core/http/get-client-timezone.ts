import type { Context } from 'hono'
import type { AppEnv } from '@/core/types/app.types'

// Set by the trusted caller (e.g. a BFF) from the end user's browser, which can forge it: only recorded, never used for a decision
export const CLIENT_TIMEZONE_HEADER = 'x-client-timezone'

// IANA zone name characters; the length is bound by Session.timezone
const TIMEZONE_REGEX = /^[\w+/-]{1,64}$/

// The end user's IANA zone, or null when the header is missing or invalid
export const getClientTimezone = (c: Context<AppEnv>): null | string => {
	const timezone = c.req.header(CLIENT_TIMEZONE_HEADER)?.trim() ?? ''

	return TIMEZONE_REGEX.test(timezone) ? timezone : null
}
