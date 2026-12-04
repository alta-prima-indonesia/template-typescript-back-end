// Preloaded by `bun test` (bunfig.toml [test].preload) before any test file

import { afterAll } from 'bun:test'

import { env } from '@/env'
import { prisma } from '@/prisma'

const TEST_DB_MARKER = 'test'

const databaseName = new URL(env.DATABASE_URL).pathname.slice(1)

// Tests truncate every table: refuse anything that is not clearly a test database
if (!(env.NODE_ENV === 'test' && databaseName.includes(TEST_DB_MARKER))) {
	throw new Error(
		`Refusing to run tests against database "${databaseName}" (NODE_ENV=${env.NODE_ENV}). Point DATABASE_URL in .env.test to a database whose name contains "${TEST_DB_MARKER}".`,
	)
}

afterAll(async () => {
	await prisma.$disconnect()
})
