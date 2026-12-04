import { NotFoundError } from '@/core/errors/app-error'

import type { PrismaTx } from '@/core/types/prisma.types'
import type { GetUserdataResponseType } from '@/schemas/auth/auth.types'

type Params = {
	userId: string
}

type GetUserdata = (prisma: PrismaTx, params: Params) => Promise<GetUserdataResponseType>

export const getUserdata: GetUserdata = async (prisma, params) => {
	const user = await prisma.user.findUnique({
		select: {
			email: true,
			id: true,
			name: true,
		},
		where: {
			id: params.userId,
		},
	})

	// jwtGuard read the session a moment ago; the user may have been deleted since
	if (user === null) {
		throw new NotFoundError('User not found')
	}

	return user
}
