import type { PrismaTx } from '@/core/types/prisma.types'
import type { VerifySessionResponseType } from '@/schemas/auth/auth.types'

// Session validity (revoked/expired/suspended) is enforced by jwtGuard, which also read the flag with the session
type Params = {
	isPasswordChangeRequired: boolean
}

type VerifySession = (prisma: PrismaTx, params: Params) => Promise<VerifySessionResponseType>

// No query: the flag is the guard's snapshot, read in this request together with the session
export const verifySession: VerifySession = async (_prisma, params) => ({
	isAuthenticated: true,
	isPasswordChangeRequired: params.isPasswordChangeRequired,
})
