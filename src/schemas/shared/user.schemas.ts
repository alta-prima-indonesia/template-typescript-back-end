import {
	email as vEmail,
	maxLength as vMaxLength,
	minLength as vMinLength,
	object as vObject,
	pipe as vPipe,
	string as vString,
	toLowerCase as vToLowerCase,
	trim as vTrim,
	uuid as vUuid,
} from 'valibot'

// Entity: the profile fields of User (prisma/schema/user.prisma); request and response schemas pick from it
export const UserSchema = vObject({
	// Normalized before validating; lowercase keeps the unique index effectively case-insensitive
	email: vPipe(vString(), vTrim(), vToLowerCase(), vEmail(), vMaxLength(255)),
	// Response-only: a UUIDv7 primary key
	id: vPipe(vString(), vUuid()),
	name: vPipe(vString(), vTrim(), vMinLength(2, 'name must be at least 2 characters'), vMaxLength(100, 'name must be at most 100 characters')),
})
