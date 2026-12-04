import { describe, expect, expectTypeOf, test } from 'bun:test'
import { hc } from 'hono/client'

import type { InferResponseType } from 'hono/client'
import type { AppType } from '@/app'
import type {
	ChangePasswordResponseType,
	GetUserdataResponseType,
	LoginResponseType,
	LogoutResponseType,
	RefreshSessionResponseType,
	VerifySessionResponseType,
} from '@/schemas/auth/auth.types'
import type { GetLivenessResponseType, GetReadinessResponseType } from '@/schemas/health/health.types'
import type { GetInfoResponseType } from '@/schemas/system/system.types'

// Route contract: `bun run typecheck` fails when a route path or its response data type drifts from the schema types.
// Add one line per new route
const client = hc<AppType>('http://localhost')

type Data<T> = T extends {
	data: infer D
}
	? D
	: never

describe('AppType (Hono RPC client)', () => {
	test('every route resolves to its <Action>ResponseType', () => {
		expectTypeOf<Data<InferResponseType<typeof client.health.$get, 200>>>().toEqualTypeOf<GetLivenessResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.health.ready.$get, 200>>>().toEqualTypeOf<GetReadinessResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.system.info.$get, 200>>>().toEqualTypeOf<GetInfoResponseType>()
		expectTypeOf<Data<InferResponseType<(typeof client.v1.auth)['change-password']['$post'], 200>>>().toEqualTypeOf<ChangePasswordResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.v1.auth.login.$post, 200>>>().toEqualTypeOf<LoginResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.v1.auth.logout.$post, 200>>>().toEqualTypeOf<LogoutResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.v1.auth.refresh.$post, 200>>>().toEqualTypeOf<RefreshSessionResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.v1.auth.userdata.$get, 200>>>().toEqualTypeOf<GetUserdataResponseType>()
		expectTypeOf<Data<InferResponseType<typeof client.v1.auth.verify.$get, 200>>>().toEqualTypeOf<VerifySessionResponseType>()
	})

	test('paths resolve at runtime', () => {
		expect(client.health.$url().pathname).toBe('/health')
		expect(client.system.info.$url().pathname).toBe('/system/info')
		expect(client.v1.auth.login.$url().pathname).toBe('/v1/auth/login')
		expect(client.v1.auth['change-password'].$url().pathname).toBe('/v1/auth/change-password')
	})
})
