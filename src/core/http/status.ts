// `as const` literals: ok() and the AppError classes are typed to the exact status code

export const OK_STATUS = 200 as const

export const CREATED_STATUS = 201 as const

export const BAD_REQUEST_STATUS = 400 as const

export const UNAUTHORIZED_STATUS = 401 as const

export const FORBIDDEN_STATUS = 403 as const

export const NOT_FOUND_STATUS = 404 as const

export const CONFLICT_STATUS = 409 as const

export const PAYLOAD_TOO_LARGE_STATUS = 413 as const

export const UNPROCESSABLE_ENTITY_STATUS = 422 as const

export const TOO_MANY_REQUESTS_STATUS = 429 as const

export const INTERNAL_SERVER_ERROR_STATUS = 500 as const

export const SERVICE_UNAVAILABLE_STATUS = 503 as const
