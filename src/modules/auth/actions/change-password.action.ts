import { password } from 'bun'

import { NotFoundError, ValidationError } from '@/core/errors/app-error'

import type { Prisma, PrismaClient } from '@/generated/prisma/client'
import type { ChangePasswordBodyType, ChangePasswordResponseType } from '@/schemas/auth/auth.types'

type Params = ChangePasswordBodyType & {
	sessionId: string
	userId: string
}

// PrismaClient, not PrismaTx: this action opens its own transaction
type ChangePassword = (prisma: PrismaClient, params: Params) => Promise<ChangePasswordResponseType>

export const changePassword: ChangePassword = async (prisma, params) => {
	const credential = await prisma.credential.findUnique({
		select: {
			id: true,
			passwordHash: true,
		},
		where: {
			userId: params.userId,
		},
	})

	if (credential === null) {
		throw new NotFoundError('User credential not found')
	}

	// Hashing stays outside the transaction: CPU-bound work must not hold a pooled connection
	const isOldValid = await password.verify(params.oldPassword, credential.passwordHash)

	if (!isOldValid) {
		// 400 naming the field, so the client shows it under the input like a schema error
		throw new ValidationError('Old password is incorrect', {
			details: [
				{
					errors: [
						'Old password is incorrect',
					],
					name: [
						'oldPassword',
					],
				},
			],
		})
	}

	// Reusing the current password would clear the forced-change flag and keep an admin-set temporary password
	if (params.newPassword === params.oldPassword) {
		throw new ValidationError('New password must differ from the old password', {
			details: [
				{
					errors: [
						'New password must differ from the old password',
					],
					name: [
						'newPassword',
					],
				},
			],
		})
	}

	const newPasswordHash = await password.hash(params.newPassword)
	const now = new Date()

	await prisma.$transaction(async (tx) => {
		await tx.credential.update({
			data: {
				isPasswordChangeRequired: false,
				passwordHash: newPasswordHash,
			} satisfies Prisma.CredentialUpdateInput,
			select: {
				id: true,
			},
			where: {
				id: credential.id,
			},
		})
		// Other devices must log in again with the new password (their refresh tokens die with the session); the current one stays
		await tx.session.updateMany({
			data: {
				revokedAt: now,
			} satisfies Prisma.SessionUpdateManyMutationInput,
			where: {
				credentialId: credential.id,
				id: {
					not: params.sessionId,
				},
				revokedAt: null,
			},
		})
	})

	return {
		id: params.userId,
	}
}
