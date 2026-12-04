import { literal as vLiteral, object as vObject } from 'valibot'

// Response: compile-time contract for actions, clients (hc) and the OpenAPI document; not parsed at runtime
// Public, so neither exposes anything about the host

// Liveness (container health check): the process answers; never touches the database
export const GetLivenessResponseSchema = vObject({
	status: vLiteral('ok'),
})

// Readiness (uptime monitor): an unreachable database is a 503, not a body field
export const GetReadinessResponseSchema = vObject({
	db: vLiteral('up'),
	status: vLiteral('ok'),
})
