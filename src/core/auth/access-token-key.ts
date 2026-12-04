import { JWT_ALGORITHM } from '@/core/auth/jwt'
import { env } from '@/env'

// HS256 -> SHA-256: the key's own hash is what WebCrypto HMAC uses, so it must follow JWT_ALGORITHM
const HMAC_HASH = `SHA-${JWT_ALGORITHM.slice('HS'.length)}`

// Imported once, in its own module so jwt.ts (schema, algorithm) stays free of env and top-level await. hono/jwt runs
// crypto.subtle.importKey on every sign/verify when given the raw string secret, and uses a CryptoKey as is.
// Non-extractable
export const ACCESS_TOKEN_KEY = await crypto.subtle.importKey(
	'raw',
	new TextEncoder().encode(env.AUTH_ACCESS_TOKEN_SECRET),
	{
		hash: HMAC_HASH,
		name: 'HMAC',
	},
	false,
	[
		'sign',
		'verify',
	],
)
