import { ERROR_CODES } from '@/core/errors/error-codes'
import {
	BAD_REQUEST_STATUS,
	CONFLICT_STATUS,
	FORBIDDEN_STATUS,
	NOT_FOUND_STATUS,
	PAYLOAD_TOO_LARGE_STATUS,
	SERVICE_UNAVAILABLE_STATUS,
	TOO_MANY_REQUESTS_STATUS,
	UNAUTHORIZED_STATUS,
	UNPROCESSABLE_ENTITY_STATUS,
} from '@/core/http/status'

import type { ApiErrorDetails } from '@/core/types/app.types'

type AppErrorStatus =
	| typeof BAD_REQUEST_STATUS
	| typeof CONFLICT_STATUS
	| typeof FORBIDDEN_STATUS
	| typeof NOT_FOUND_STATUS
	| typeof PAYLOAD_TOO_LARGE_STATUS
	| typeof SERVICE_UNAVAILABLE_STATUS
	| typeof TOO_MANY_REQUESTS_STATUS
	| typeof UNAUTHORIZED_STATUS
	| typeof UNPROCESSABLE_ENTITY_STATUS

type AppErrorOptions = {
	// Original error, logged with a 5xx; never sent to the client
	cause?: unknown
	// Envelope `error`; defaults to [message]
	details?: ApiErrorDetails
	// Security event logged at warn by exceptionFilter, e.g. `auth.sign_in_failed`; actions never log themselves
	event?: string
}

type AppErrorInit = AppErrorOptions & {
	code: string
	status: AppErrorStatus
}

// Every expected failure is an AppError; exceptionFilter maps it to the envelope. Any other error is a logged 500.
// Programmer errors throw a plain Error instead.
export class AppError extends Error {
	readonly code: string
	readonly details: ApiErrorDetails
	readonly event: string | undefined
	readonly status: AppErrorStatus

	constructor(message: string, init: AppErrorInit) {
		super(message, {
			cause: init.cause,
		})
		this.name = new.target.name
		this.code = init.code
		this.details = init.details ?? [
			message,
		]
		this.event = init.event
		this.status = init.status
	}
}

// 400: request shape the schema cannot express (for example a field checked against stored data); name the field in `details`
export class ValidationError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.VALIDATION_ERROR,
			status: BAD_REQUEST_STATUS,
		})
	}
}

// 401: missing, invalid, or expired credentials
export class UnauthorizedError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.UNAUTHORIZED,
			status: UNAUTHORIZED_STATUS,
		})
	}
}

// 403: authenticated, but not allowed
export class ForbiddenError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.FORBIDDEN,
			status: FORBIDDEN_STATUS,
		})
	}
}

// 404: only for the resource in the URL path; a missing body reference is ReferenceNotFoundError
export class NotFoundError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.NOT_FOUND,
			status: NOT_FOUND_STATUS,
		})
	}
}

// 409: only for a unique-field violation; prefer letting Prisma P2002 raise it
export class ConflictError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.DUPLICATE_VALUE,
			status: CONFLICT_STATUS,
		})
	}
}

// 413: request body over the limit
export class PayloadTooLargeError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.PAYLOAD_TOO_LARGE,
			status: PAYLOAD_TOO_LARGE_STATUS,
		})
	}
}

// 422: `code` is the business rule ID it enforces, for example `BR-ORD-01`; tests assert on it
export class BusinessRuleError extends AppError {
	constructor(ruleId: string, message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ruleId,
			status: UNPROCESSABLE_ENTITY_STATUS,
		})
	}
}

// 422: a body field references a record that does not exist; `field` is named in `error`
export class ReferenceNotFoundError extends AppError {
	constructor(field: string, message = 'Referenced record does not exist', options: AppErrorOptions = {}) {
		super(message, {
			details: [
				{
					errors: [
						message,
					],
					name: [
						field,
					],
				},
			],
			...options,
			code: ERROR_CODES.REFERENCE_NOT_FOUND,
			status: UNPROCESSABLE_ENTITY_STATUS,
		})
	}
}

// 429: too many attempts from one client; the guard that throws it sets the Retry-After header
export class TooManyRequestsError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.TOO_MANY_REQUESTS,
			status: TOO_MANY_REQUESTS_STATUS,
		})
	}
}

// 503: a dependency (database, external service) is unreachable
export class ServiceUnavailableError extends AppError {
	constructor(message: string, options: AppErrorOptions = {}) {
		super(message, {
			...options,
			code: ERROR_CODES.SERVICE_UNAVAILABLE,
			status: SERVICE_UNAVAILABLE_STATUS,
		})
	}
}
