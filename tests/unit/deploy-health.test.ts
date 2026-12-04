import { describe, expect, test } from 'bun:test'

import { HEALTHY_STREAK, UNHEALTHY_SPAN_MS, initialHealthState, nextHealthState } from '../../scripts/deploy-health'

import type { HealthState } from '../../scripts/deploy-health'

const POLL_MS = 10_000

// Feeds one status per poll, 10 s apart; returns the first failing status and the final state
const run = (statuses: (null | string)[]) => {
	let state: HealthState = initialHealthState()
	let failedOn: null | string = null

	for (const [i, status] of statuses.entries()) {
		const step = nextHealthState(state, status, i * POLL_MS)

		;({ state } = step)

		if (step.failedOn) {
			;({ failedOn } = step)
			break
		}
	}

	return {
		failedOn,
		state,
	}
}

describe('deploy health verdict', () => {
	test('passes after the healthy streak', () => {
		const { failedOn, state } = run(new Array(HEALTHY_STREAK).fill('running:healthy'))

		expect(failedOn).toBeNull()
		expect(state.streak).toBe(HEALTHY_STREAK)
	})

	test('survives one unhealthy read followed by healthy reads', () => {
		const { failedOn, state } = run([
			'running:unhealthy',
			...new Array(HEALTHY_STREAK).fill('running:healthy'),
		])

		expect(failedOn).toBeNull()
		expect(state.streak).toBe(HEALTHY_STREAK)
	})

	test('survives a short unhealthy run that ends before the span', () => {
		const { failedOn } = run([
			'running:unhealthy',
			'running:unhealthy',
			'running:unhealthy',
			'running:unhealthy',
			'running:healthy',
		])

		expect(failedOn).toBeNull()
	})

	test('fails on running:unhealthy that persists over the span, with the same status', () => {
		const reads = UNHEALTHY_SPAN_MS / POLL_MS + 1
		const { failedOn } = run(new Array(reads).fill('running:unhealthy'))

		expect(failedOn).toBe('running:unhealthy')
	})

	test('fails on a persistent degraded status', () => {
		const { failedOn } = run(new Array(UNHEALTHY_SPAN_MS / POLL_MS + 1).fill('degraded:unhealthy'))

		expect(failedOn).toBe('degraded:unhealthy')
	})

	test('does not fail on three fast unhealthy reads inside the span', () => {
		let state = initialHealthState()

		for (const now of [
			0,
			1000,
			2000,
			3000,
		]) {
			const step = nextHealthState(state, 'running:unhealthy', now)

			;({ state } = step)
			expect(step.failedOn).toBeNull()
		}
	})

	test('resets the unhealthy run on any other read', () => {
		const { failedOn } = run([
			'running:unhealthy',
			'running:unhealthy',
			'running:unhealthy',
			'running:unhealthy',
			'running:unhealthy',
			'running:healthy',
			'running:unhealthy',
			'running:unhealthy',
		])

		expect(failedOn).toBeNull()
	})

	test('fails at once on exited and restarting', () => {
		expect(
			run([
				'exited:unhealthy',
			]).failedOn,
		).toBe('exited:unhealthy')
		expect(
			run([
				'running:healthy',
				'restarting:unhealthy',
			]).failedOn,
		).toBe('restarting:unhealthy')
	})

	test('treats a failed read and starting as neutral, resetting the streak', () => {
		const { failedOn, state } = run([
			'running:healthy',
			null,
			'running:starting',
		])

		expect(failedOn).toBeNull()
		expect(state.streak).toBe(0)
	})
})
