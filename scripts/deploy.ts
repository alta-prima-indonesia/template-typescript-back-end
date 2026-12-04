// Deploy an application through the Coolify API and wait until the new container is healthy (.github/workflows/).
// Talks only to Coolify, never to the application, so the back-end needs no public domain. Exits 1 on the first failed
// step.
//
// 1. POST /api/v1/deploy queues the deployment and returns its id.
// 2. GET /api/v1/deployments/<id> until it is `finished`. That only means the image was pulled and the new container
//    started: Coolify removes the old container 5 s later without waiting for its health (with the Coolify health check
//    off), so there is no automatic rollback.
// 3. GET /api/v1/applications/<uuid> until the status is `running:healthy` several polls in a row. The status comes
//    from the image's HEALTHCHECK (`/app/server --healthcheck`, GET /health) and Coolify refreshes it on its own
//    schedule, so one healthy read could still describe the old container: the streak outlasts that refresh. A bad
//    read is not trusted either: `exited` and `restarting` fail at once, but `degraded` and `:unhealthy` only after
//    3 reads in a row over 60 s (scripts/deploy-health.ts).
//
// COOLIFY_URL       required, the Coolify instance, e.g. https://coolify.example.com
// COOLIFY_TOKEN     required, an API token with the `deploy` and `read` permissions (not `read:sensitive`)
// COOLIFY_APP_UUID  required, the application's uuid
// DEPLOY_WAIT_SEC   optional, default 600: limit for step 2 (a deployment can wait in Coolify's queue)
// HEALTH_WAIT_SEC   optional, default 240: limit for step 3

import { env, sleep } from 'bun'

import { HEALTHY_STREAK, initialHealthState, nextHealthState } from './deploy-health'

// Only the fields the steps read
type DeployResponse = {
	deployments?: {
		deployment_uuid?: string
		message?: string
	}[]
}

type Deployment = {
	logs?: null | string
	status?: string
}

type Application = {
	status?: string
}

type LogLine = {
	hidden?: boolean
	output?: string
}

const REQUEST_TIMEOUT_MS = 10_000
const DEPLOYMENT_POLL_MS = 5000
const HEALTH_POLL_MS = 10_000
// First read once Docker could have marked a bad container unhealthy (HEALTHCHECK: 15 s start period + 3 retries 10 s
// apart); then 7 reads 10 s apart, which outlast a status refresh of up to 1 minute
const HEALTH_FIRST_READ_MS = 45_000
const LOG_TAIL_LINES = 20

const DEPLOYMENT_FAILED = [
	'cancelled-by-user',
	'failed',
]
const TRAILING_SLASHES = /\/+$/
// Client errors other than a timeout or rate limit do not heal by waiting (bad token or ability, API disabled, unknown id)
const RETRYABLE_CLIENT_ERRORS = [
	408,
	429,
]

const {
	COOLIFY_APP_UUID: appUuid = '',
	COOLIFY_TOKEN: token = '',
	COOLIFY_URL: coolifyUrl = '',
	DEPLOY_WAIT_SEC: deployWaitSec = '600',
	HEALTH_WAIT_SEC: healthWaitSec = '240',
} = env

const fail = (step: string, detail: string): never => {
	console.error(`FAIL  ${step}: ${detail}`)
	process.exit(1)
}

const pass = (step: string) => {
	console.info(`ok    ${step}`)
}

const toSeconds = (name: string, value: string) => {
	const seconds = Number(value)

	if (!Number.isInteger(seconds) || seconds <= 0) {
		fail('config', `${name} must be a positive whole number of seconds, got "${value}"`)
	}

	return seconds
}

const api = async <T>(method: 'GET' | 'POST', path: string): Promise<T> => {
	const res = await fetch(`${coolifyUrl.replace(TRAILING_SLASHES, '')}/api/v1${path}`, {
		headers: {
			accept: 'application/json',
			authorization: `Bearer ${token}`,
		},
		method,
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	})
	const text = await res.text()

	if (!res.ok) {
		throw Object.assign(new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`), {
			status: res.status,
		})
	}

	return JSON.parse(text) as T
}

// Network errors, timeouts, 408, 429 and 5xx are retried until the step's deadline; any other HTTP error fails at once
const failIfPermanent = (step: string, error: unknown) => {
	const status = error instanceof Error && 'status' in error ? Number(error.status) : 0

	if (status >= 400 && status < 500 && !RETRYABLE_CLIENT_ERRORS.includes(status)) {
		fail(step, String(error))
	}

	console.warn(`warn  ${step}: ${String(error)}`)
}

// The visible lines of a deployment log (a JSON array); best effort, the log is only printed on failure
const logTail = (logs: null | string | undefined) => {
	try {
		const lines = JSON.parse(logs ?? '[]') as LogLine[]

		return lines
			.filter((line) => !line.hidden && line.output)
			.slice(-LOG_TAIL_LINES)
			.map((line) => `      ${line.output}`)
			.join('\n')
	} catch {
		return '      (no readable log)'
	}
}

if (coolifyUrl === '' || token === '' || appUuid === '') {
	fail('config', 'set COOLIFY_URL, COOLIFY_TOKEN and COOLIFY_APP_UUID')
}

const deployDeadline = Date.now() + toSeconds('DEPLOY_WAIT_SEC', deployWaitSec) * 1000
const healthWaitMs = toSeconds('HEALTH_WAIT_SEC', healthWaitSec) * 1000

// 1. Queue the deployment
const queued = await api<DeployResponse>('POST', `/deploy?uuid=${encodeURIComponent(appUuid)}`).catch((error: unknown) => fail('deploy', String(error)))
const deploymentUuid = queued.deployments?.[0]?.deployment_uuid ?? fail('deploy', `no deployment id in ${JSON.stringify(queued)}`)

pass(`deployment ${deploymentUuid} queued (${queued.deployments?.[0]?.message ?? 'no message'})`)

// 2. Wait for Coolify to pull the image and start the new container
let deploymentStatus: string | undefined

while (deploymentStatus !== 'finished') {
	const deployment = await api<Deployment>('GET', `/deployments/${encodeURIComponent(deploymentUuid)}`).catch((error: unknown) => {
		failIfPermanent('deployment status', error)

		return null
	})
	deploymentStatus = deployment?.status

	if (deploymentStatus && DEPLOYMENT_FAILED.includes(deploymentStatus)) {
		fail('deployment', `${deploymentStatus}; last log lines:\n${logTail(deployment?.logs)}`)
	}

	if (deploymentStatus !== 'finished') {
		if (Date.now() >= deployDeadline) {
			fail('deployment', `not finished after ${deployWaitSec} s (status ${String(deploymentStatus)})`)
		}

		await sleep(DEPLOYMENT_POLL_MS)
	}
}

pass('deployment finished (image pulled, new container started)')

// 3. Wait for a stable healthy status
await sleep(HEALTH_FIRST_READ_MS)

const healthDeadline = Date.now() + healthWaitMs
let health = initialHealthState()
let status: null | string | undefined

while (health.streak < HEALTHY_STREAK) {
	status = await api<Application>('GET', `/applications/${encodeURIComponent(appUuid)}`)
		.then((app) => app.status)
		.catch((error: unknown) => {
			failIfPermanent('application status', error)

			return null
		})

	// `exited` and `restarting` fail at once; `degraded` and `:unhealthy` only when they persist (deploy-health.ts), because
	// a single read can be stale or fall in the start window
	const step = nextHealthState(health, status, Date.now())

	health = step.state

	if (step.failedOn) {
		fail('health', `application status ${step.failedOn}; check the container log in Coolify`)
	}

	console.info(`      status ${String(status)} (${health.streak}/${HEALTHY_STREAK})`)

	if (health.streak < HEALTHY_STREAK) {
		if (Date.now() >= healthDeadline) {
			fail('health', `not stably running:healthy after ${healthWaitSec} s (last status ${String(status)})`)
		}

		await sleep(HEALTH_POLL_MS)
	}
}

pass(`application ${status} for ${HEALTHY_STREAK} reads in a row`)
console.info('deploy passed')
