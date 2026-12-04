import { existsSync } from 'node:fs'
import { defineConfig, env } from 'prisma/config'

// Prisma CLI via `bunx`/`bun run` skips Bun's .env auto-load; load natively (no dotenv). Skipped when absent (Docker/CI inject env)
if (existsSync('.env')) {
	process.loadEnvFile()
}

export default defineConfig({
	datasource: {
		url: env('DATABASE_URL'),
	},
	migrations: {
		path: 'prisma/migrations',
	},
	// Folder, not file: multi-file schema (schema.prisma + one <model-kebab>.prisma per model)
	schema: 'prisma',
})
