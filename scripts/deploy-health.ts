// The health verdict of scripts/deploy.ts, kept free of I/O so tests/unit/deploy-health.test.ts can drive it with fake
// reads and a fake clock.

export const HEALTHY_STREAK = 7
// A container that crashed or restarts in a loop is bad at once
const IMMEDIATE_FAILURE = /^(?:exited|restarting)/
// `degraded` and `:unhealthy` can be one stale or start-window read (Coolify refreshes the status on its own schedule,
// up to 1 minute), so they fail only when they persist: this many reads in a row spanning at least this long
const PERSISTENT_FAILURE = /^degraded|:unhealthy$/
export const UNHEALTHY_READS = 3
export const UNHEALTHY_SPAN_MS = 60_000

export type HealthState = {
	streak: number
	unhealthyReads: number
	unhealthySince: null | number
}

export type HealthStep = {
	// Set when the deploy must fail now: the status that caused it
	failedOn: null | string
	state: HealthState
}

export const initialHealthState = (): HealthState => ({
	streak: 0,
	unhealthyReads: 0,
	unhealthySince: null,
})

// One read of the application status (`null` or `undefined`: the read failed or had no status) at time `now` (ms)
export const nextHealthState = (state: HealthState, status: null | string | undefined, now: number): HealthStep => {
	if (status && IMMEDIATE_FAILURE.test(status)) {
		return {
			failedOn: status,
			state: {
				...state,
				streak: 0,
			},
		}
	}

	if (status && PERSISTENT_FAILURE.test(status)) {
		const unhealthySince = state.unhealthySince ?? now
		const unhealthyReads = state.unhealthyReads + 1
		const persistent = unhealthyReads >= UNHEALTHY_READS && now - unhealthySince >= UNHEALTHY_SPAN_MS

		return {
			failedOn: persistent ? status : null,
			state: {
				streak: 0,
				unhealthyReads,
				unhealthySince,
			},
		}
	}

	// Healthy, `starting`, `unknown` or a failed read: the unhealthy run is over
	return {
		failedOn: null,
		state: {
			streak: status === 'running:healthy' ? state.streak + 1 : 0,
			unhealthyReads: 0,
			unhealthySince: null,
		},
	}
}
