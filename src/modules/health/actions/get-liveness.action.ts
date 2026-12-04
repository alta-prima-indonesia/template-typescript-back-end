import type { GetLivenessResponseType } from '@/schemas/health/health.types'

type GetLiveness = () => GetLivenessResponseType

// No I/O: a slow or down database must not mark the container unhealthy and cause a restart loop
export const getLiveness: GetLiveness = () => ({
	status: 'ok',
})
