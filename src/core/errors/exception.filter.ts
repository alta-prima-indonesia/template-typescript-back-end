import { HTTPException } from 'hono/http-exception'

import { AppError } from '@/core/errors/app-error'
import { ERROR_CODES } from '@/core/errors/error-codes'
import {
	BAD_REQUEST_STATUS,
	CONFLICT_STATUS,
	FORBIDDEN_STATUS,
	INTERNAL_SERVER_ERROR_STATUS,
	NOT_FOUND_STATUS,
	PAYLOAD_TOO_LARGE_STATUS,
	SERVICE_UNAVAILABLE_STATUS,
	UNAUTHORIZED_STATUS,
	UNPROCESSABLE_ENTITY_STATUS,
} from '@/core/http/status'
import { getLogger } from '@/core/logger/logger'
import { Prisma } from '@/generated/prisma/client'

import type { ErrorHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ApiErrorDetails, ApiResponse, AppEnv } from '@/core/types/app.types'

type ErrorResult = {
	code: string
	error: ApiErrorDetails
	event?: string | undefined
	message: string
	status: ContentfulStatusCode
}

type ConstraintMeta =
	| {
			driverAdapterError?: {
				cause?: {
					constraint?: {
						fields?: string[]
						index?: string
					}
					originalMessage?: string
				}
			}
			modelName?: string
			target?: string[]
	  }
	| undefined

const CONSTRAINT_NAME_REGEX = /constraint "(?<name>[^"]+)"/

// Prisma default constraint names: `<Model>_<fields>_key` (unique), `<Model>_<field>_fkey` (foreign key)
const UNIQUE_SUFFIX = '_key'

const FOREIGN_KEY_SUFFIX = '_fkey'

// Codes for HTTPException thrown inside Hono itself (for example malformed JSON -> 400)
const CODE_BY_STATUS: Partial<Record<number, string>> = {
	[BAD_REQUEST_STATUS]: ERROR_CODES.VALIDATION_ERROR,
	[CONFLICT_STATUS]: ERROR_CODES.DUPLICATE_VALUE,
	[FORBIDDEN_STATUS]: ERROR_CODES.FORBIDDEN,
	[NOT_FOUND_STATUS]: ERROR_CODES.NOT_FOUND,
	[PAYLOAD_TOO_LARGE_STATUS]: ERROR_CODES.PAYLOAD_TOO_LARGE,
	[SERVICE_UNAVAILABLE_STATUS]: ERROR_CODES.SERVICE_UNAVAILABLE,
	[UNAUTHORIZED_STATUS]: ERROR_CODES.UNAUTHORIZED,
}

// 5xx bodies never echo internal messages; details go to the server log only
const INTERNAL_ERROR: ErrorResult = {
	code: ERROR_CODES.INTERNAL_ERROR,
	error: [
		'Internal server error',
	],
	message: 'Internal server error',
	status: INTERNAL_SERVER_ERROR_STATUS,
}

// instanceof fails across duplicated module instances; fall back to name match
const isErrorType = <T extends Error>(err: Error, type: abstract new (...args: never[]) => T, name: string): err is T =>
	err instanceof type || err.name === name || err.constructor.name === name

// `<Model>_<field1>_<field2><suffix>` -> `field1.field2` (fields are camelCase, no `_`).
// A custom-named constraint yields undefined: its raw name is a database detail, never sent to the client
const fieldsFromConstraintName = (name: string, suffix: string, modelName?: string): string | undefined => {
	const prefix = modelName ? `${modelName}_` : ''

	if (!(name.startsWith(prefix) && name.endsWith(suffix))) {
		return undefined
	}

	return name.slice(prefix.length, -suffix.length).split('_').join('.')
}

const getConstraintPath = (meta: ConstraintMeta, suffix: string): string | undefined => {
	const fields =
		[
			meta?.target,
			meta?.driverAdapterError?.cause?.constraint?.fields,
		].find((value) => Array.isArray(value)) ?? []
	// Fallback: constraint/index name from driver adapter (pg adapter reports only the name)
	const constraint = meta?.driverAdapterError?.cause?.constraint?.index ?? CONSTRAINT_NAME_REGEX.exec(meta?.driverAdapterError?.cause?.originalMessage ?? '')?.groups?.['name']

	return fields.join('.') || (constraint ? fieldsFromConstraintName(constraint, suffix, meta?.modelName) : undefined)
}

const fromPrismaKnownError = (err: Prisma.PrismaClientKnownRequestError): ErrorResult => {
	switch (err.code) {
		case 'P2002':
			return {
				code: ERROR_CODES.DUPLICATE_VALUE,
				error: [
					`Field [${getConstraintPath(err.meta as ConstraintMeta, UNIQUE_SUFFIX) ?? 'unknown'}] must be unique`,
				],
				message: 'Unique constraint violation',
				status: CONFLICT_STATUS,
			}

		// A body reference to a missing record is a 422, not a 400
		case 'P2003': {
			const field = getConstraintPath(err.meta as ConstraintMeta, FOREIGN_KEY_SUFFIX)

			return {
				code: ERROR_CODES.REFERENCE_NOT_FOUND,
				error: field
					? [
							{
								errors: [
									'Referenced record does not exist',
								],
								name: [
									field,
								],
							},
						]
					: [
							'Referenced record does not exist',
						],
				message: 'Referenced record does not exist',
				status: UNPROCESSABLE_ENTITY_STATUS,
			}
		}

		case 'P2025':
			return {
				code: ERROR_CODES.NOT_FOUND,
				error: [
					'Record not found',
				],
				message: 'Record not found',
				status: NOT_FOUND_STATUS,
			}

		default:
			return INTERNAL_ERROR
	}
}

const resolveError = (err: Error): ErrorResult => {
	if (err instanceof AppError) {
		return {
			code: err.code,
			error: err.details,
			event: err.event,
			message: err.message,
			status: err.status,
		}
	}

	if (isErrorType(err, Prisma.PrismaClientKnownRequestError, 'PrismaClientKnownRequestError')) {
		return fromPrismaKnownError(err)
	}

	if (err instanceof HTTPException && err.status < INTERNAL_SERVER_ERROR_STATUS) {
		return {
			code: CODE_BY_STATUS[err.status] ?? `HTTP_${err.status}`,
			error: [
				err.message,
			],
			message: err.message,
			status: err.status as ContentfulStatusCode,
		}
	}

	// PrismaClientValidationError / UnknownRequestError / InitializationError, ReferenceError, ...: programmer or infra errors
	return INTERNAL_ERROR
}

// One handler maps every error to the envelope. 5xx is logged at error with the original error (and its cause);
// an AppError with `event` is logged at warn (security events); other 4xx appear only in the request line
export const exceptionFilter: ErrorHandler<AppEnv> = (err, c) => {
	const { code, error, event, message, status } = resolveError(err)
	const log = getLogger(c)

	if (status >= INTERNAL_SERVER_ERROR_STATUS) {
		log.error(
			{
				err,
				status,
			},
			message,
		)
	} else if (event) {
		log.warn(
			{
				event,
				status,
			},
			message,
		)
	}

	const body: ApiResponse<null> = {
		code,
		data: null,
		error,
		message,
		meta: null,
		statusCode: status,
	}

	return c.json(body, status)
}
