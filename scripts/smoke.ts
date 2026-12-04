// Smoke check of a running instance, for example the Docker image run locally or a deployed instance it can reach. Fast and read-only; exits 1 on the first failed check.
//
// SMOKE_BASE_URL          required, e.g. http://127.0.0.1:3000
// SMOKE_API_KEY           required, the x-api-key of that instance
// SMOKE_EXPECTED_VERSION  optional: GET /system/info must report this version (the image's commit SHA)
// SMOKE_WAIT_SEC          optional: poll until the expected version is live (a deploy restarts the container)
// SMOKE_EXPECT_DOCS_OFF   optional, "true": GET /docs must not be served (production configuration)
//
// Add a check per module that proves the compiled binary reaches the database through Prisma (e.g. a list endpoint).

import { env, sleep } from 'bun'

import { HEALTH_BASE_PATH, HEALTH_ROUTES } from '@/schemas/health/health.constants'
import { SYSTEM_BASE_PATH, SYSTEM_ROUTES } from '@/schemas/system/system.constants'

// Only the fields the checks read
type Envelope = {
	data: null | {
		version?: string
	}
	message: null | string
}

const REQUEST_TIMEOUT_MS = 10_000
const POLL_INTERVAL_MS = 5000

const {
	SMOKE_API_KEY: apiKey = '',
	SMOKE_BASE_URL: baseUrl = '',
	SMOKE_EXPECT_DOCS_OFF: expectDocsOff,
	SMOKE_EXPECTED_VERSION: expectedVersion,
	SMOKE_WAIT_SEC: waitSec = '0',
} = env

const INFO_PATH = `${SYSTEM_BASE_PATH}${SYSTEM_ROUTES.INFO}`

const fail = (check: string, detail: string): never => {
	console.error(`FAIL  ${check}: ${detail}`)
	process.exit(1)
}

const pass = (check: string) => {
	console.info(`ok    ${check}`)
}

const call = async (
	method: string,
	path: string,
	options: {
		body?: unknown
		withKey?: boolean
	} = {},
) => {
	const headers = new Headers()

	if (options.withKey !== false) {
		headers.set('x-api-key', apiKey)
	}

	if (options.body !== undefined) {
		headers.set('content-type', 'application/json')
	}

	const res = await fetch(`${baseUrl}${path}`, {
		body: options.body === undefined ? null : JSON.stringify(options.body),
		headers,
		method,
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	})
	const text = await res.text()
	const body = (text.startsWith('{') ? JSON.parse(text) : null) as Envelope | null

	return {
		body,
		status: res.status,
	}
}

// Undefined while the instance is unreachable, so a deploy that is still starting keeps the poll going
const readLiveVersion = (): Promise<unknown> =>
	call('GET', INFO_PATH)
		.then((res) => res.body?.data?.version)
		.catch(() => undefined)

const expectStatus = async (check: string, expected: number, request: ReturnType<typeof call>) => {
	const res = await request.catch((error: unknown) => fail(check, String(error)))

	if (res.status !== expected) {
		fail(check, `expected ${expected}, got ${res.status} ${res.body?.message ?? ''}`)
	}

	pass(check)

	return res.body?.data ?? null
}

if (baseUrl === '' || apiKey === '') {
	fail('config', 'set SMOKE_BASE_URL and SMOKE_API_KEY')
}

// A deploy swaps the container: wait until the expected build answers before checking anything else
if (expectedVersion) {
	const waitSeconds = Number(waitSec)

	if (!Number.isInteger(waitSeconds) || waitSeconds < 0) {
		fail('config', `SMOKE_WAIT_SEC must be a whole number of seconds, got "${waitSec}"`)
	}

	const deadline = Date.now() + waitSeconds * 1000
	let live = await readLiveVersion()

	while (live !== expectedVersion && Date.now() < deadline) {
		await sleep(POLL_INTERVAL_MS)
		live = await readLiveVersion()
	}

	if (live !== expectedVersion) {
		fail('version', `expected ${expectedVersion}, live ${String(live)}`)
	}

	pass(`version ${expectedVersion}`)
}

await expectStatus('GET /health', 200, call('GET', HEALTH_BASE_PATH))
await expectStatus('GET /health/ready (database reachable)', 200, call('GET', `${HEALTH_BASE_PATH}${HEALTH_ROUTES.READINESS}`))
await expectStatus(
	'API key enforced',
	403,
	call('GET', INFO_PATH, {
		withKey: false,
	}),
)
await expectStatus('GET /system/info with the API key', 200, call('GET', INFO_PATH))

if (expectDocsOff === 'true') {
	const docs = await call('GET', '/docs', {
		withKey: false,
	}).catch((error: unknown) => fail('/docs not served', String(error)))

	if (docs.status === 200) {
		fail('/docs not served', 'GET /docs answered 200; NODE_ENV must be production')
	}

	pass('/docs not served')
}

console.info('smoke check passed')
