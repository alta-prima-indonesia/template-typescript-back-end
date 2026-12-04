import { argv } from 'bun'

import { env } from '@/env'
import { HEALTH_BASE_PATH } from '@/schemas/health/health.constants'
import { isHealthy } from '@/shared/utils/is-healthy'

// `/app/server --healthcheck` probes the running server and exits 0 (healthy) or 1. The distroless image has no shell,
// curl or wget, so the Dockerfile HEALTHCHECK (and any platform CMD check) can only run this binary
const HEALTHCHECK_FLAG = '--healthcheck'

// Below the Dockerfile HEALTHCHECK --timeout, so the probe reports instead of being killed
const HEALTHCHECK_TIMEOUT_MS = 3000

if (argv.includes(HEALTHCHECK_FLAG)) {
	// Liveness, not readiness: a database blip or a busy pool must not mark the container unhealthy, which would take it
	// out of routing. Database reachability is checked by scripts/smoke.ts on the image in CI, not after a deploy
	const healthy = await isHealthy(`http://127.0.0.1:${env.PORT}${HEALTH_BASE_PATH}`, HEALTHCHECK_TIMEOUT_MS)

	process.exit(healthy ? 0 : 1)
}

// Dynamic: the probe must not load Prisma or bind the port
await import('@/server')
