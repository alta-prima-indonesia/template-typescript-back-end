// Preloaded by `bun test` (bunfig.toml [test].preload) before any test file

import { afterAll } from 'bun:test'
import { spawnSync } from 'bun'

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

// Non-destructive: creates the database if missing and applies pending migrations (inherits the test env)
const migrate = spawnSync(
	[
		'bunx',
		'--bun',
		'prisma',
		'migrate',
		'deploy',
	],
	{
		stderr: 'pipe',
		stdout: 'pipe',
	},
)

if (!migrate.success) {
	throw new Error(`prisma migrate deploy failed:\n${migrate.stderr.toString()}${migrate.stdout.toString()}`)
}

afterAll(async () => {
	await prisma.$disconnect()
})
