import { validator } from 'hono-openapi'

import { ValidationError } from '@/core/errors/app-error'

import type { ValidationTargets } from 'hono'
import type { GenericSchema } from 'valibot'
import type { ApiErrorDetails } from '@/core/types/app.types'

// Standard Schema issue (`@standard-schema/spec` is not a direct dependency); a path segment is a key or `{ key }`
type Issue = {
	message: string
	path?:
		| ReadonlyArray<
				| PropertyKey
				| {
						key: PropertyKey
				  }
		  >
		| undefined
}

const toIssueDetails = (issues: readonly Issue[]): ApiErrorDetails =>
	issues.map((issue) => ({
		errors: [
			issue.message,
		],
		name: issue.path?.map((segment) => (typeof segment === 'object' ? segment.key : segment)) ?? [],
	}))

/**
 * hono-openapi validator (Standard Schema; also documents the request in the OpenAPI spec) that throws a
 * ValidationError, so exceptionFilter renders the standard envelope (the default hook returns the raw issues).
 * Keeps `c.req.valid()` and `hc` input types.
 */
export const validate = <T extends GenericSchema, Target extends keyof ValidationTargets>(target: Target, schema: T) =>
	validator(target, schema, (result) => {
		if (!result.success) {
			throw new ValidationError('Validation failed', {
				details: toIssueDetails(result.error),
			})
		}
	})
