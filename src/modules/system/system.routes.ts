import { Hono } from 'hono'

import { describeApi } from '@/core/http/openapi'
import { ok } from '@/core/http/response'
import { SYSTEM_TAG } from '@/modules/system/system.constants'
import { SYSTEM_BASE_PATH, SYSTEM_ROUTES } from '@/schemas/system/system.constants'
import { GetInfoResponseSchema } from '@/schemas/system/system.schemas'
import { getInfo } from './actions/get-info.action'

import type { AppEnv } from '@/core/types/app.types'

export const systemRoutes = new Hono<AppEnv>().basePath(SYSTEM_BASE_PATH).get(
	SYSTEM_ROUTES.INFO,
	describeApi({
		access: 'apiKey',
		data: GetInfoResponseSchema,
		summary: 'Server info (version, time, CPU, memory)',
		tag: SYSTEM_TAG,
	}),
	(c) => {
		const data = getInfo()

		return ok(c, data, 'Server info retrieved successfully')
	},
)
