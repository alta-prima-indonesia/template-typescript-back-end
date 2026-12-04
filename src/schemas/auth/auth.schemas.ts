import {
	boolean as vBoolean,
	forward as vForward,
	isoTimestamp as vIsoTimestamp,
	maxLength as vMaxLength,
	minLength as vMinLength,
	null as vNull,
	object as vObject,
	partialCheck as vPartialCheck,
	pick as vPick,
	pipe as vPipe,
	string as vString,
} from 'valibot'

import { CONFIRM_PASSWORD_MESSAGE, CredentialSchema } from '@/schemas/shared/credential.schemas'
import { UserSchema } from '@/schemas/shared/user.schemas'

// Helpers

// A presented password (login, old password) is only checked against the hash; a policy error would leak the policy
// and lock out accounts whose password predates it
const PresentedPasswordSchema = vPipe(vString(), vMinLength(1, 'password is required'), vMaxLength(100))

// Opaque base64url token (32 random bytes = 43 characters); the bound only rejects junk before hashing
const RefreshTokenSchema = vPipe(vString(), vMinLength(1), vMaxLength(256))

// ISO timestamps let the client refresh before expiry and set its own cookie lifetime
const TokenPairSchema = vObject({
	accessToken: vString(),
	accessTokenExpiresAt: vPipe(vString(), vIsoTimestamp()),
	refreshToken: RefreshTokenSchema,
	refreshTokenExpiresAt: vPipe(vString(), vIsoTimestamp()),
})

// Request
// partialCheck runs once both fields are valid; forward() reports the mismatch on the confirmation field
export const ChangePasswordBodySchema = vPipe(
	vObject({
		confirmNewPassword: CredentialSchema.entries.password,
		newPassword: CredentialSchema.entries.password,
		oldPassword: PresentedPasswordSchema,
	}),
	vForward(
		vPartialCheck(
			[
				[
					'confirmNewPassword',
				],
				[
					'newPassword',
				],
			],
			(input) => input.confirmNewPassword === input.newPassword,
			CONFIRM_PASSWORD_MESSAGE,
		),
		[
			'confirmNewPassword',
		],
	),
)

export const LoginBodySchema = vObject({
	email: UserSchema.entries.email,
	password: PresentedPasswordSchema,
})

// Server-to-server API: the refresh token travels in the body, never in a cookie (a BFF keeps it in its own HttpOnly cookie)
export const RefreshSessionBodySchema = vObject({
	refreshToken: RefreshTokenSchema,
})

// Response: compile-time contract for actions, clients (hc) and the OpenAPI document; not parsed at runtime
export const ChangePasswordResponseSchema = vPick(UserSchema, [
	'id',
])

export const GetUserdataResponseSchema = UserSchema

export const LoginResponseSchema = vObject({
	...TokenPairSchema.entries,
	isPasswordChangeRequired: vBoolean(),
})

export const LogoutResponseSchema = vNull()

export const RefreshSessionResponseSchema = TokenPairSchema

export const VerifySessionResponseSchema = vObject({
	isAuthenticated: vBoolean(),
	isPasswordChangeRequired: vBoolean(),
})
