import { ForbiddenError, UnauthorizedError } from '@/core/errors/app-error'
import { deleteExpiredRefreshTokens } from '@/modules/auth/utils/delete-expired-refresh-tokens'
import { hashRefreshToken } from '@/modules/auth/utils/hash-refresh-token'
import { issueTokens } from '@/modules/auth/utils/issue-tokens'

import type { Prisma, PrismaClient } from '@/generated/prisma/client'
import type { RefreshSessionBodyType, RefreshSessionResponseType } from '@/schemas/auth/auth.types'

type Params = RefreshSessionBodyType

// PrismaClient, not PrismaTx: this action opens its own transaction
type RefreshSession = (prisma: PrismaClient, params: Params) => Promise<RefreshSessionResponseType>

// Parallel client requests (server renders, several tabs) often refresh with the same token at once. A token rotated
// this recently is answered with a plain 401 instead of reuse detection, so a race never logs the user out everywhere.
// An attacker inside the window gains nothing: the 401 issues no tokens.
const REUSE_GRACE_MS = 30_000

// Every refresh revokes the presented token and issues a new pair in the same session (the token family).
// The client should still single-flight refreshes per session; the loser of a race gets 401 and retries with the new token.
export const refreshSession: RefreshSession = async (prisma, params) => {
	const now = new Date()
	const stored = await prisma.refreshToken.findUnique({
		select: {
			expiresAt: true,
			id: true,
			revokedAt: true,
			session: {
				select: {
					credential: {
						select: {
							suspendedAt: true,
						},
					},
					credentialId: true,
					id: true,
					revokedAt: true,
				},
			},
		},
		where: {
			tokenHash: hashRefreshToken(params.refreshToken),
		},
	})

	if (stored === null) {
		throw new UnauthorizedError('Invalid refresh token')
	}

	const { session } = stored

	// Checked before reuse: tokens of a logged-out session are dead, not stolen
	if (session.revokedAt) {
		throw new UnauthorizedError('Session has been logged out or revoked')
	}

	if (stored.revokedAt && now.getTime() - stored.revokedAt.getTime() < REUSE_GRACE_MS) {
		throw new UnauthorizedError('Refresh token already used')
	}

	// Reuse detection: a token rotated before the grace window and presented again has leaked; revoke every session
	if (stored.revokedAt) {
		await prisma.session.updateMany({
			data: {
				revokedAt: now,
			} satisfies Prisma.SessionUpdateManyMutationInput,
			where: {
				credentialId: session.credentialId,
				revokedAt: null,
			},
		})

		throw new UnauthorizedError('Refresh token reuse detected: all sessions revoked', {
			event: 'auth.refresh_token_reuse',
		})
	}

	if (now >= stored.expiresAt) {
		throw new UnauthorizedError('Refresh token expired')
	}

	if (session.credential.suspendedAt) {
		throw new ForbiddenError('Account is suspended', {
			event: 'auth.refresh_suspended',
		})
	}

	// Before the rotation: a cleanup failure after the commit would answer 500 for a revoked token, the client would keep
	// it and its retry would trip reuse detection. The presented token is not expired (checked above), so it survives
	await deleteExpiredRefreshTokens(prisma, {
		credentialId: session.credentialId,
		now,
	})

	const issued = await issueTokens({
		now,
		sessionId: session.id,
	})

	await prisma.$transaction(async (tx) => {
		// Conditional revoke: of two concurrent refreshes with one token, only the first issues a pair
		const rotated = await tx.refreshToken.updateMany({
			data: {
				revokedAt: now,
			} satisfies Prisma.RefreshTokenUpdateManyMutationInput,
			where: {
				id: stored.id,
				revokedAt: null,
			},
		})

		if (rotated.count === 0) {
			throw new UnauthorizedError('Refresh token already used')
		}

		await tx.refreshToken.create({
			data: {
				expiresAt: issued.refreshTokenExpiresAt,
				sessionId: session.id,
				tokenHash: issued.refreshTokenHash,
			} satisfies Prisma.RefreshTokenUncheckedCreateInput,
			select: {
				id: true,
			},
		})
		// Sliding expiry: the session lives as long as its newest refresh token
		await tx.session.update({
			data: {
				expiresAt: issued.refreshTokenExpiresAt,
			} satisfies Prisma.SessionUpdateInput,
			select: {
				id: true,
			},
			where: {
				id: session.id,
			},
		})
	})

	return issued.pair
}
