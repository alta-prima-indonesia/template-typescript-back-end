import type { RequestIdVariables } from 'hono/request-id'
import type { pino } from 'pino'
import type { PrismaClient } from '@/generated/prisma/client'

// Validation issues ({ errors, name: path }), or plain messages
export type ApiErrorDetails =
	| Array<{
			errors: string[]
			name: PropertyKey[]
	  }>
	| string
	| string[]

// Paginated list responses only; null otherwise
export type PaginationMeta = {
	page: number
	pageSize: number
	total: number
	totalPages: number
}

// Every success and error response has this shape
export type ApiResponse<T = unknown> = {
	// Stable machine-readable error code; null on success
	code: null | string
	data: null | T
	error: ApiErrorDetails | null
	message: null | string
	meta: null | PaginationMeta
	statusCode: number
}

export type AppEnv = {
	Variables: RequestIdVariables & {
		// Set by jwtGuard; read through getAuth(c)
		auth?: AuthContext
		// Set by requestLogger; read through getLogger(c)
		logger?: pino.Logger
		prisma: PrismaClient
	}
}

// Resolved by jwtGuard from the session (`sid`); the token carries no identity claims
export type AuthContext = {
	credentialId: string
	// Snapshot taken by the guard with the session read (no second Credential query); not updated if the handler
	// changes it, e.g. change-password clears the flag
	isPasswordChangeRequired: boolean
	sessionId: string
	userId: string
}
