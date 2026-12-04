import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { requestId } from 'hono/request-id'
import { trimTrailingSlash } from 'hono/trailing-slash'

import { NotFoundError, PayloadTooLargeError } from '@/core/errors/app-error'
import { exceptionFilter } from '@/core/errors/exception.filter'
import { apiKeyGuard } from '@/core/guards/api-key.guard'
import { API_DOCS_ENABLED, API_DOCS_PATH, OPENAPI_PATH, apiDocsHandler, openApiHandler } from '@/core/http/openapi'
import { requestLogger } from '@/core/logger/request-logger'
import { authRoutes } from '@/modules/auth/auth.routes'
import { healthRoutes } from '@/modules/health/health.routes'
import { systemRoutes } from '@/modules/system/system.routes'
import { prisma } from '@/prisma'
import { HEALTH_BASE_PATH, HEALTH_ROUTES } from '@/schemas/health/health.constants'
import { API_PREFIX } from '@/schemas/shared/api.constants'

import type { AppEnv } from '@/core/types/app.types'

// JSON API: 1 MB per request. A route that needs more (a file upload) skips this middleware and sets its own bodyLimit
const MAX_BODY_BYTES = 1024 * 1024

const defaultBodyLimit = bodyLimit({
	maxSize: MAX_BODY_BYTES,
	onError: () => {
		throw new PayloadTooLargeError('Request body too large')
	},
})

// The only routes reachable without x-api-key; logged at debug so probes do not flood the request log
const HEALTH_PATHS = [
	HEALTH_BASE_PATH,
	`${HEALTH_BASE_PATH}${HEALTH_ROUTES.READINESS}`,
]

// Health, plus the API reference outside production
const PUBLIC_PATHS = API_DOCS_ENABLED
	? [
			...HEALTH_PATHS,
			API_DOCS_PATH,
		]
	: HEALTH_PATHS

export const app = new Hono<AppEnv>({
	strict: true,
})
	.use(requestId())
	// No API response is cached; set after next() so error and 404 responses carry it too
	.use(async (c, next) => {
		await next()
		c.header('Cache-Control', 'no-store')
	})
	.use(
		trimTrailingSlash({
			alwaysRedirect: true,
		}),
	)
	.use(
		requestLogger({
			debugPaths: HEALTH_PATHS,
		}),
	)
	.use(async (c, next) => {
		c.set('prisma', prisma)
		await next()
	})
	.use(defaultBodyLimit)
	// Only callers holding the shared key may call this API; health stays public for the platform probes
	.use(
		apiKeyGuard({
			skipPaths: PUBLIC_PATHS,
		}),
	)
	// Routers are mounted only here; chained so AppType carries every route for Hono RPC.
	// Feature modules go under API_PREFIX (`@/schemas/shared/api.constants`): .route(API_PREFIX, <m>Routes)
	.route('/', healthRoutes)
	.route('/', systemRoutes)
	.route(API_PREFIX, authRoutes)

// Not chained: the document is not part of the route contract (AppType). Behind apiKeyGuard like every non-health route
app.get(OPENAPI_PATH, openApiHandler(app))

if (API_DOCS_ENABLED) {
	app.get(API_DOCS_PATH, apiDocsHandler(app))
}

app.onError(exceptionFilter)

// Unknown routes use the same envelope as every other error
app.notFound(() => {
	throw new NotFoundError('Route not found')
})

// Type-level route contract: tests/unit/app-type.test.ts reads it with hc to check each route against src/schemas.
// Any TypeScript client may use `hc<AppType>(baseUrl, { headers: { 'x-api-key': ... } })`
export type AppType = typeof app
