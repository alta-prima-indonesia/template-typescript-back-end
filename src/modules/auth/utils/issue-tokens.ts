import { sign } from 'hono/jwt'

import { ACCESS_TOKEN_KEY } from '@/core/auth/access-token-key'
import { JWT_ALGORITHM } from '@/core/auth/jwt'
import { env } from '@/env'
import { hashRefreshToken } from '@/modules/auth/utils/hash-refresh-token'

import type { JwtPayload } from '@/core/auth/jwt'
import type { RefreshSessionResponseType } from '@/schemas/auth/auth.types'

type Params = {
	now: Date
	sessionId: string
}

type IssuedTokens = {
	// Response body for the client
	pair: RefreshSessionResponseType
	// Stored by the caller: the refresh-token row and the session's sliding expiry
	refreshTokenExpiresAt: Date
	refreshTokenHash: string
}

const REFRESH_TOKEN_BYTES = 32

const MS_PER_SECOND = 1000

// No I/O: signs a new access token for the session and generates a refresh token; the caller persists the hash
export const issueTokens = async (params: Params): Promise<IssuedTokens> => {
	const iat = Math.floor(params.now.getTime() / MS_PER_SECOND)
	const payload: JwtPayload = {
		exp: iat + env.AUTH_ACCESS_TOKEN_TTL_SEC,
		iat,
		sid: params.sessionId,
	}
	const refreshToken = Buffer.from(crypto.getRandomValues(new Uint8Array(REFRESH_TOKEN_BYTES))).toString('base64url')
	const refreshTokenExpiresAt = new Date(params.now.getTime() + env.AUTH_REFRESH_TOKEN_TTL_SEC * MS_PER_SECOND)

	return {
		pair: {
			accessToken: await sign(payload, ACCESS_TOKEN_KEY, JWT_ALGORITHM),
			accessTokenExpiresAt: new Date(payload.exp * MS_PER_SECOND).toISOString(),
			refreshToken,
			refreshTokenExpiresAt: refreshTokenExpiresAt.toISOString(),
		},
		refreshTokenExpiresAt,
		refreshTokenHash: hashRefreshToken(refreshToken),
	}
}
