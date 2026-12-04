import { integer as vInteger, minValue as vMinValue, number as vNumber, object as vObject, pipe as vPipe, regex as vRegex, string as vString } from 'valibot'

import type { InferOutput } from 'valibot'

// Shared by sign (login, refresh) and verify (jwtGuard)
export const JWT_ALGORITHM = 'HS256'

// Version nibble 7 and RFC 9562 variant; vUuid() accepts any version
const UUID_V7_REGEX = /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

// `sid` = Session.id (the OIDC session-ID claim). Identity and permissions are resolved from the session on every
// request, so the token carries no `sub`, roles, or `tokenVersion`. Each refresh signs a new token for the same session.
export const JwtPayloadSchema = vObject({
	exp: vPipe(vNumber(), vInteger(), vMinValue(1)),
	iat: vPipe(vNumber(), vInteger(), vMinValue(1)),
	sid: vPipe(vString(), vRegex(UUID_V7_REGEX)),
})

export type JwtPayload = InferOutput<typeof JwtPayloadSchema>
