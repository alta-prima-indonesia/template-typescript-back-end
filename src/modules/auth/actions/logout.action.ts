import type { PrismaTx } from '@/core/types/prisma.types'
import type { Prisma } from '@/generated/prisma/client'
import type { LogoutResponseType } from '@/schemas/auth/auth.types'

// jwtGuard already ensured the session exists and is active; revoking it also kills its refresh tokens
type Params = {
	sessionId: string
}

type Logout = (prisma: PrismaTx, params: Params) => Promise<LogoutResponseType>

export const logout: Logout = async (prisma, params) => {
	await prisma.session.update({
		data: {
			revokedAt: new Date(),
		} satisfies Prisma.SessionUpdateInput,
		select: {
			id: true,
		},
		where: {
			id: params.sessionId,
		},
	})

	return null
}
