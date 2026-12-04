import { PrismaPg } from '@prisma/adapter-pg'

import { logger } from '@/core/logger/logger'
import { env } from '@/env'
import { PrismaClient } from '@/generated/prisma/client'

// Reuse across `bun --hot` reloads (module re-evaluates, globalThis survives)
const globalForPrisma = globalThis as unknown as {
	prisma?: PrismaClient
}

// The Prisma CLI applies `?schema=` from DATABASE_URL, but adapter-pg ignores it and reads only its `schema` option;
// passing it on keeps migrations and runtime queries in the same schema
const schema = new URL(env.DATABASE_URL).searchParams.get('schema')

const adapter = new PrismaPg(
	{
		connectionString: env.DATABASE_URL,
		// Fail fast instead of waiting forever when the pool is exhausted (pg default: 0 = no timeout)
		connectionTimeoutMillis: 5000,
		max: env.DB_POOL_MAX,
		// DB_SSL=true verifies the server certificate (no rejectUnauthorized: false); a private CA (e.g. RDS) is trusted through NODE_EXTRA_CA_CERTS
		ssl: env.DB_SSL || undefined,
		// Server-side cancel: a stuck query frees its connection instead of holding it (pg default: none). Far above
		// a typical request budget
		statement_timeout: 15_000,
	},
	schema
		? {
				schema,
			}
		: {},
)

// Prisma logs go through pino. No `error` event: failed queries surface as thrown errors, which exceptionFilter
// maps (P2002 -> 409, ...) and logs only when they become a 500
// Query events cost work per query, so they are emitted only when debug lines are kept (not in production)
const isQueryLogEnabled = logger.isLevelEnabled('debug')

const createPrismaClient = () => {
	const client = new PrismaClient({
		adapter,
		log: [
			...(isQueryLogEnabled
				? [
						{
							emit: 'event',
							level: 'query',
						} as const,
					]
				: []),
			{
				emit: 'event',
				level: 'warn',
			},
		],
	})

	// Query text only: parameters may hold password hashes or tokens. Runs outside the request context, so no reqId
	client.$on('query', (event) => {
		logger.debug(
			{
				durationMs: Math.round(event.duration * 100) / 100,
				query: event.query,
			},
			'prisma query',
		)
	})
	client.$on('warn', (event) => {
		logger.warn(
			{
				target: event.target,
			},
			event.message,
		)
	})

	return client
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (env.NODE_ENV !== 'production') {
	globalForPrisma.prisma = prisma
}
