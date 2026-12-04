import { maxLength as vMaxLength, minLength as vMinLength, object as vObject, pipe as vPipe, string as vString } from 'valibot'

// Entity
// Not trimmed: whitespace is part of the secret. The policy (min 8) applies only where a password is set
export const CredentialSchema = vObject({
	password: vPipe(vString(), vMinLength(8, 'password must be at least 8 characters'), vMaxLength(100)),
})

// Helpers
export const CONFIRM_PASSWORD_MESSAGE = 'confirm password must match password'
