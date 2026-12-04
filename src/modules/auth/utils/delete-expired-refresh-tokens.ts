import type { PrismaTx } from '@/core/types/prisma.types'

type Params = {
	credentialId: string
	now: Date
}

// An account's expired refresh tokens are deleted when it signs in or refreshes, so no cleanup job is needed.
// Rotated tokens stay until they expire, so reuse detection can still recognize them
export const deleteExpiredRefreshTokens = async (prisma: PrismaTx, params: Params): Promise<void> => {
	await prisma.refreshToken.deleteMany({
		where: {
			expiresAt: {
				lte: params.now,
			},
			session: {
				credentialId: params.credentialId,
			},
		},
	})
}
