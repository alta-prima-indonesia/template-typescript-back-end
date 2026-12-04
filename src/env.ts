// Validated env: parsed once on first import; the process exits on invalid config
import { env as bunEnv } from 'bun'
import {
	check as vCheck,
	forward as vForward,
	integer as vInteger,
	minLength as vMinLength,
	minValue as vMinValue,
	object as vObject,
	optional as vOptional,
	picklist as vPicklist,
	pipe as vPipe,
	safeParse as vSafeParse,
	string as vString,
	toNumber as vToNumber,
	transform as vTransform,
	url as vUrl,
} from 'valibot'

import type { InferInput } from 'valibot'

// Env values are strings; toNumber() rejects non-numeric input
const PositiveIntSchema = vPipe(vString(), vToNumber(), vInteger(), vMinValue(1))

// Every query parameter pg reads into its TLS config (pg-connection-string, pg's `ssl=no-verify`). Any of them in
// DATABASE_URL replaces the `ssl` option from DB_SSL: `ssl=0` turns TLS off, `ssl=no-verify` skips the certificate check
const PG_TLS_PARAMS = [
	'ssl',
	'sslcert',
	'sslkey',
	'sslmode',
	'sslrootcert',
]

export const EnvSchema = vPipe(
	vObject({
		// Shared key every caller sends as x-api-key. 32+ characters: also rejects the (shorter) .env.example placeholder
		API_KEY: vPipe(vString(), vMinLength(32)),
		// Build identity (commit SHA) baked into the image by the Dockerfile ARG; shown by GET /system/info
		APP_VERSION: vOptional(vPipe(vString(), vMinLength(1)), 'dev'),
		// HS256 needs at least a 256-bit key (RFC 7518 §3.2); also rejects the (shorter) .env.example placeholder
		AUTH_ACCESS_TOKEN_SECRET: vPipe(vString(), vMinLength(32)),
		// Access-token lifetime in seconds (default 15 minutes). jwtGuard reads the session on every request, so a revoked
		// session is refused at once whatever this is
		AUTH_ACCESS_TOKEN_TTL_SEC: vOptional(PositiveIntSchema, '900'),
		// Refresh-token lifetime in seconds (default 7 days); sliding: counted from the last refresh
		AUTH_REFRESH_TOKEN_TTL_SEC: vOptional(PositiveIntSchema, '604800'),
		// Parsed again by src/prisma.ts (schema) and the TLS parameter check below
		DATABASE_URL: vPipe(vString(), vUrl('DATABASE_URL must be a connection URL')),
		// Connections per process; with N replicas, N x DB_POOL_MAX must stay below the server's max_connections
		DB_POOL_MAX: vOptional(PositiveIntSchema, '10'),
		DB_SSL: vPipe(
			vPicklist([
				'true',
				'false',
			]),
			vTransform((val) => val === 'true'),
		),
		// Unset: debug in development, info in production, silent in test (src/core/logger/logger.ts)
		LOG_LEVEL: vOptional(
			vPicklist([
				'fatal',
				'error',
				'warn',
				'info',
				'debug',
				'trace',
				'silent',
			]),
		),
		NODE_ENV: vOptional(
			vPicklist([
				'development',
				'production',
				'test',
			]),
			'development',
		),
		PORT: vOptional(PositiveIntSchema, '3000'),
	}),
	// DB_SSL is the only TLS switch: pg merges TLS parameters from the connection string over the `ssl` option (src/prisma.ts)
	vForward(
		vCheck(
			(value) => !PG_TLS_PARAMS.some((param) => new URL(value.DATABASE_URL).searchParams.has(param)),
			`Remove ${PG_TLS_PARAMS.join(', ')} from DATABASE_URL; set DB_SSL instead`,
		),
		[
			'DATABASE_URL',
		],
	),
	// Production database traffic is encrypted and the server certificate verified
	vForward(
		vCheck((value) => value.NODE_ENV !== 'production' || value.DB_SSL, 'DB_SSL must be true in production'),
		[
			'DB_SSL',
		],
	),
)

// NODE_ENV defaults to development, so a deployment that forgets it runs in development mode. Anything that must fail
// closed (the public /docs page) also requires NODE_ENV to be set explicitly
export const isNodeEnvExplicit = bunEnv.NODE_ENV !== undefined

const parseEnv = () => {
	const result = vSafeParse(EnvSchema, bunEnv)

	if (result.success) {
		return result.output
	}

	// console, not the logger: the logger reads its level from this env
	console.error('❌ Invalid environment variables:')
	console.error(
		JSON.stringify(
			result.issues.map((issue) => ({
				errors: [
					issue.message,
				],
				name: issue.path?.map((item) => item.key) ?? [],
			})),
			null,
			2,
		),
	)

	return process.exit(1)
}

export const env = parseEnv()

// Raw Bun.env stays string-only (Prisma CLI); app code imports `env` above.
// Augment via module, not `declare global { namespace Bun }` (shadows @types/bun global alias -> Response/Headers become {})
declare module 'bun' {
	interface Env extends RawEnv {}
}

// Mapped over schema input; preserves optional keys (defaults and LOG_LEVEL)
type RawEnv = { [K in keyof InferInput<typeof EnvSchema>]: string }
