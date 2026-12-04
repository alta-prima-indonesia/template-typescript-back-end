import { Scalar } from '@scalar/hono-api-reference'
import { describeRoute, generateSpecs, openAPIRouteHandler, resolver } from 'hono-openapi'
import { array as vArray, literal as vLiteral, null as vNull, number as vNumber, object as vObject, string as vString, union as vUnion } from 'valibot'

import {
	BAD_REQUEST_STATUS,
	CONFLICT_STATUS,
	FORBIDDEN_STATUS,
	NOT_FOUND_STATUS,
	OK_STATUS,
	PAYLOAD_TOO_LARGE_STATUS,
	SERVICE_UNAVAILABLE_STATUS,
	TOO_MANY_REQUESTS_STATUS,
	UNAUTHORIZED_STATUS,
	UNPROCESSABLE_ENTITY_STATUS,
} from '@/core/http/status'
import { env, isNodeEnvExplicit } from '@/env'

import type { ApiReferenceConfiguration } from '@scalar/hono-api-reference'
import type { Env, Hono, Schema } from 'hono'
import type { GenerateSpecOptions } from 'hono-openapi'
import type { GenericSchema } from 'valibot'
import type { CREATED_STATUS } from '@/core/http/status'

// Outside the API prefix and behind apiKeyGuard; excluded from the document itself (hono-openapi skips paths with a dot)
export const OPENAPI_PATH = '/openapi.json'

// Scalar API reference. Public, since a browser cannot send x-api-key, so registered only when NODE_ENV is
// explicitly development or test: an unset NODE_ENV (parsed as development) must not expose it
export const API_DOCS_PATH = '/docs'

export const API_DOCS_ENABLED = isNodeEnvExplicit && env.NODE_ENV !== 'production'

// Rename per project; also the page title of /docs
const API_TITLE = 'Template TypeScript API'

const API_KEY_SCHEME = 'apiKey'

const BEARER_SCHEME = 'bearerAuth'

// `public`: health probes (no x-api-key); `apiKey`: the shared key; `bearer`: the key plus a jwtGuard access token
type Access = 'apiKey' | 'bearer' | 'public'

const SECURITY: Record<Access, Record<string, string[]>[]> = {
	apiKey: [
		{
			[API_KEY_SCHEME]: [],
		},
	],
	bearer: [
		{
			[API_KEY_SCHEME]: [],
			[BEARER_SCHEME]: [],
		},
	],
	public: [],
}

const ERROR_DESCRIPTIONS = {
	[BAD_REQUEST_STATUS]: 'Validation failed (`VALIDATION_ERROR`)',
	[CONFLICT_STATUS]: 'Unique field already taken (`DUPLICATE_VALUE`)',
	[FORBIDDEN_STATUS]: 'Missing or invalid x-api-key, suspended account, password change required, or not allowed (`FORBIDDEN`)',
	[NOT_FOUND_STATUS]: 'Resource not found (`NOT_FOUND`)',
	[PAYLOAD_TOO_LARGE_STATUS]: 'Request body or file too large (`PAYLOAD_TOO_LARGE`)',
	[SERVICE_UNAVAILABLE_STATUS]: 'Database or another dependency unavailable (`SERVICE_UNAVAILABLE`)',
	[TOO_MANY_REQUESTS_STATUS]: 'Too many failed attempts from this client IP (`TOO_MANY_REQUESTS`); wait for `Retry-After` seconds',
	[UNAUTHORIZED_STATUS]: 'Missing, invalid or expired credentials (`UNAUTHORIZED`)',
	[UNPROCESSABLE_ENTITY_STATUS]: 'Business rule or reference violation',
} as const

type ErrorStatus = keyof typeof ERROR_DESCRIPTIONS

// Implied by the access level, so routes list only their own errors
const ACCESS_ERRORS: Record<Access, ErrorStatus[]> = {
	apiKey: [
		FORBIDDEN_STATUS,
	],
	bearer: [
		UNAUTHORIZED_STATUS,
		FORBIDDEN_STATUS,
	],
	public: [],
}

// Envelope `error` (ApiErrorDetails in core/types/app.types.ts)
const ErrorDetailsSchema = vUnion([
	vString(),
	vArray(vString()),
	vArray(
		vObject({
			errors: vArray(vString()),
			name: vArray(
				vUnion([
					vString(),
					vNumber(),
				]),
			),
		}),
	),
])

// Error envelope rendered by exceptionFilter
const ErrorResponseSchema = vObject({
	code: vString(),
	data: vNull(),
	error: ErrorDetailsSchema,
	message: vString(),
	meta: vNull(),
	statusCode: vNumber(),
})

// Success envelope built by ok() / okPage() (core/http/response.ts)
const successEnvelope = (data: GenericSchema, meta: GenericSchema, status: number) =>
	vObject({
		code: vNull(),
		data,
		error: vNull(),
		message: vString(),
		meta,
		statusCode: vLiteral(status),
	})

const jsonContent = (schema: GenericSchema) => ({
	'application/json': {
		schema: resolver(schema),
	},
})

// okFile() body: raw bytes of the given media type
const fileContent = (contentType: string) => ({
	[contentType]: {
		schema: {
			format: 'binary',
			type: 'string',
		},
	},
})

type RouteDocBase = {
	access: Access
	// On top of the access errors; list 400 on a route with validate()
	errors?: ErrorStatus[]
	status?: typeof CREATED_STATUS | typeof OK_STATUS
	summary: string
	tag: string
}

// `data`: the action's response schema (ok()); `page`: a { list, meta } response schema (okPage()); `file`: a download (okFile())
type RouteDoc = RouteDocBase &
	(
		| {
				data: GenericSchema
		  }
		| {
				file: {
					contentType: string
				}
		  }
		| {
				page: {
					entries: {
						list: GenericSchema
						meta: GenericSchema
					}
				}
		  }
	)

const successContent = (doc: RouteDoc, status: number) => {
	if ('file' in doc) {
		return fileContent(doc.file.contentType)
	}

	return jsonContent('data' in doc ? successEnvelope(doc.data, vNull(), status) : successEnvelope(doc.page.entries.list, doc.page.entries.meta, status))
}

/**
 * OpenAPI operation for a route, first in its handler chain: `.post(path, describeApi({ ... }), validate(...), ...)`.
 * Request schemas come from validate(); responses are documented in the standard envelope.
 */
export const describeApi = (doc: RouteDoc) => {
	const status = doc.status ?? OK_STATUS
	const success = successContent(doc, status)
	const errors = [
		...new Set([
			...ACCESS_ERRORS[doc.access],
			...(doc.errors ?? []),
		]),
	]

	return describeRoute({
		responses: {
			[status]: {
				content: success,
				description: doc.summary,
			},
			...Object.fromEntries(
				errors.map((errorStatus) => [
					errorStatus,
					{
						content: jsonContent(ErrorResponseSchema),
						description: ERROR_DESCRIPTIONS[errorStatus],
					},
				]),
			),
		},
		security: SECURITY[doc.access],
		summary: doc.summary,
		tags: [
			doc.tag,
		],
	})
}

const SPEC_OPTIONS: Partial<GenerateSpecOptions> = {
	// describeApi() lists 400 per route, in the standard envelope
	defaultValidationErrorResponse: false,
	documentation: {
		components: {
			securitySchemes: {
				[API_KEY_SCHEME]: {
					in: 'header',
					name: 'x-api-key',
					type: 'apiKey',
				},
				[BEARER_SCHEME]: {
					bearerFormat: 'JWT',
					scheme: 'bearer',
					type: 'http',
				},
			},
		},
		info: {
			description: 'Back-end API. Every route except the health probes requires the x-api-key header; user routes also take a Bearer access token from POST /v1/auth/login.',
			title: API_TITLE,
			version: '1.0.0',
		},
		security: SECURITY.apiKey,
	},
}

// Serves the OpenAPI 3.1 document of every route that has describeApi()
export const openApiHandler = <E extends Env, S extends Schema, P extends string>(app: Hono<E, S, P>) => openAPIRouteHandler(app, SPEC_OPTIONS)

// Scalar's hosted features (AI agent, MCP, developer tools), telemetry and web fonts are off: nothing goes to
// scalar.com; the browser loads only the page script from the jsDelivr CDN. `satisfies`, because an object literal
// returned from the config resolver gets no excess-property check: a renamed option would be dropped silently
const API_DOCS_CONFIG = {
	agent: {
		disabled: true,
	},
	mcp: {
		disabled: true,
	},
	pageTitle: API_TITLE,
	showDeveloperTools: 'never',
	telemetry: false,
	withDefaultFonts: false,
} satisfies Partial<ApiReferenceConfiguration>

// Embeds the document in the page (`content`): fetching /openapi.json from the browser would lack x-api-key.
// "Test Request" calls the same origin with the key and token entered in the page; no Scalar proxy.
// Every route is registered before the first request, so the document is generated once
export const apiDocsHandler = <E extends Env, S extends Schema, P extends string>(app: Hono<E, S, P>) => {
	let document: ReturnType<typeof generateSpecs> | undefined

	return Scalar(async () => {
		document ??= generateSpecs(app, SPEC_OPTIONS)

		return {
			...API_DOCS_CONFIG,
			content: await document,
		}
	})
}
