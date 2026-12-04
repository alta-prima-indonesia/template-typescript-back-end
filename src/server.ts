import { serve } from 'bun'
import { showRoutes } from 'hono/dev'

import { app } from '@/app'
import { logger } from '@/core/logger/logger'
import { env } from '@/env'
import { prisma } from '@/prisma'

if (env.NODE_ENV === 'development') {
	showRoutes(app, {
		verbose: true,
	})
}

// Set once the port is bound; a signal before that has nothing to drain
let server: ReturnType<typeof serve> | undefined

// Register once: `bun --hot` re-evaluates this module but globalThis survives
const globalForShutdown = globalThis as unknown as {
	isShutdownRegistered?: boolean
}

// Within Docker's default 10 s stop grace period: requests get 8 s to drain, then the DB pool gets the rest
const DRAIN_TIMEOUT_MS = 8000

const SHUTDOWN_TIMEOUT_MS = 9500

const shutdown = async (signal: string): Promise<void> => {
	const running = server

	// During boot: no connection or query yet, so exit now instead of waiting for SIGKILL
	if (running === undefined) {
		logger.info(
			{
				signal,
			},
			'shutdown: signal before the server started, exiting',
		)
		process.exit(0)
	}

	logger.info(
		{
			signal,
		},
		'shutdown: draining requests and closing DB pool',
	)
	// A hung request or idle keep-alive must not block exit: force-close whatever is still open at the deadline
	const forceStop = setTimeout(() => {
		logger.warn('shutdown: drain timed out, closing open connections')
		void running.stop(true)
	}, DRAIN_TIMEOUT_MS)

	// $disconnect waits for running queries (up to statement_timeout, 15 s): exit before Docker's SIGKILL regardless
	setTimeout(() => {
		logger.error('shutdown: DB pool did not close in time, exiting')
		process.exit(1)
	}, SHUTDOWN_TIMEOUT_MS)

	// Stops accepting connections and waits for in-flight requests
	await running.stop()
	clearTimeout(forceStop)
	await prisma.$disconnect()
	process.exit(0)
}

// Before anything slow: the binary is PID 1 in the container, and the kernel drops a signal PID 1 has no handler for
if (!globalForShutdown.isShutdownRegistered) {
	globalForShutdown.isShutdownRegistered = true
	process.once('SIGTERM', () => void shutdown('SIGTERM'))
	process.once('SIGINT', () => void shutdown('SIGINT'))
}

// Under `bun --hot`, Bun reloads this server in place instead of binding the port again
server = serve({
	fetch: app.fetch,
	port: env.PORT,
})

logger.info(
	{
		port: server.port,
	},
	'server listening',
)
