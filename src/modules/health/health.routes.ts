import { Hono } from 'hono'

import { describeApi } from '@/core/http/openapi'
import { ok } from '@/core/http/response'
import { SERVICE_UNAVAILABLE_STATUS } from '@/core/http/status'
import { HEALTH_TAG } from '@/modules/health/health.constants'
import { HEALTH_BASE_PATH, HEALTH_ROUTES } from '@/schemas/health/health.constants'
import { GetLivenessResponseSchema, GetReadinessResponseSchema } from '@/schemas/health/health.schemas'
import { getLiveness } from './actions/get-liveness.action'
import { getReadiness } from './actions/get-readiness.action'

import type { AppEnv } from '@/core/types/app.types'

// Public: apiKeyGuard skips both paths and requestLogger logs them at debug (app.ts)
export const healthRoutes = new Hono<AppEnv>()
	.basePath(HEALTH_BASE_PATH)
	.get(
		HEALTH_ROUTES.LIVENESS,
		describeApi({
			access: 'public',
			data: GetLivenessResponseSchema,
			summary: 'Liveness: the process answers',
			tag: HEALTH_TAG,
		}),
		(c) => {
			const data = getLiveness()

			return ok(c, data, 'Liveness checked successfully')
		},
	)
	.get(
		HEALTH_ROUTES.READINESS,
		describeApi({
			access: 'public',
			data: GetReadinessResponseSchema,
			errors: [
				SERVICE_UNAVAILABLE_STATUS,
			],
			summary: 'Readiness: the database answers',
			tag: HEALTH_TAG,
		}),
		async (c) => {
			const data = await getReadiness(c.get('prisma'))

			return ok(c, data, 'Readiness checked successfully')
		},
	)
