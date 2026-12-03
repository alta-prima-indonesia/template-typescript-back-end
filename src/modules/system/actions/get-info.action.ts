import { env } from '@/env'

import type { GetInfoResponseType } from '@/schemas/system/system.types'

type GetInfo = () => GetInfoResponseType

const BYTES_PER_MB = 1024 * 1024

const toMb = (bytes: number): number => Math.round((bytes / BYTES_PER_MB) * 100) / 100

export const getInfo: GetInfo = () => {
	const date = new Date()
	const memory = process.memoryUsage()

	return {
		isoDateString: date.toISOString(),
		maxCpu: navigator.hardwareConcurrency,
		memoryUsage: {
			heapTotalMb: toMb(memory.heapTotal),
			heapUsedMb: toMb(memory.heapUsed),
			rssMb: toMb(memory.rss),
		},
		serverTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		timestamp: date.getTime(),
		version: env.APP_VERSION,
	}
}
