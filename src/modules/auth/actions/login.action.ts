import { password, randomUUIDv7 } from 'bun'

import { ForbiddenError, UnauthorizedError } from '@/core/errors/app-error'
import { deleteExpiredRefreshTokens } from '@/modules/auth/utils/delete-expired-refresh-tokens'
import { issueTokens } from '@/modules/auth/utils/issue-tokens'

import type { PrismaTx } from '@/core/types/prisma.types'
import type { Prisma } from '@/generated/prisma/client'
import type { LoginBodyType, LoginResponseType } from '@/schemas/auth/auth.types'

type Params = LoginBodyType & {
	ipAddress: null | string
	timezone: null | string
}

type Login = (prisma: PrismaTx, params: Params) => Promise<LoginResponseType>

// Verified when the email is unknown, so both failure paths cost one hash check (no timing-based email enumeration)
const DUMMY_PASSWORD_HASH = await password.hash(randomUUIDv7())

export const login: Login = async (prisma, params) => {
	const user = await prisma.user.findUnique({
		select: {
			credential: {
				select: {
					id: true,
					isPasswordChangeRequired: true,
					passwordHash: true,
					suspendedAt: true,
					suspendReason: true,
				},
			},
		},
		where: {
			email: params.email,
		},
	})

	const isPasswordValid = await password.verify(params.password, user?.credential?.passwordHash ?? DUMMY_PASSWORD_HASH)

	if (!(user?.credential && isPasswordValid)) {
		throw new UnauthorizedError('Invalid email or password', {
			event: 'auth.sign_in_failed',
		})
	}

	// Checked after the password, so suspension status is only revealed to the account owner
	if (user.credential.suspendedAt) {
		throw new ForbiddenError(`Account is suspended: ${user.credential.suspendReason ?? 'No reason provided'}`, {
			event: 'auth.sign_in_suspended',
		})
	}

	const now = new Date()

	// Before the session insert: a cleanup failure after it would answer 500 and leave a session the client never got
	await deleteExpiredRefreshTokens(prisma, {
		credentialId: user.credential.id,
		now,
	})

	const sessionId = randomUUIDv7()
	const issued = await issueTokens({
		now,
		sessionId,
	})

	// Session and its first refresh token in one nested write
	await prisma.session.create({
		data: {
			credentialId: user.credential.id,
			expiresAt: issued.refreshTokenExpiresAt,
			id: sessionId,
			ipAddress: params.ipAddress,
			loggedInAt: now,
			refreshTokens: {
				create: {
					expiresAt: issued.refreshTokenExpiresAt,
					tokenHash: issued.refreshTokenHash,
				},
			},
			timezone: params.timezone,
		} satisfies Prisma.SessionUncheckedCreateInput,
		select: {
			id: true,
		},
	})

	return {
		...issued.pair,
		isPasswordChangeRequired: user.credential.isPasswordChangeRequired,
	}
}
