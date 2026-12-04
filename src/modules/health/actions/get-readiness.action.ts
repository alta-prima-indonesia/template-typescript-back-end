import { ServiceUnavailableError } from '@/core/errors/app-error'

import type { PrismaTx } from '@/core/types/prisma.types'
import type { GetReadinessResponseType } from '@/schemas/health/health.types'

type GetReadiness = (prisma: PrismaTx) => Promise<GetReadinessResponseType>

// Unreachable DB -> 503 via exceptionFilter (logged with reqId, DB error as cause)
export const getReadiness: GetReadiness = async (prisma) => {
	await prisma.$queryRaw`SELECT 1`.catch((error: unknown) => {
		throw new ServiceUnavailableError('Database unreachable', {
			cause: error,
		})
	})

	return {
		db: 'up',
		status: 'ok',
	}
}
