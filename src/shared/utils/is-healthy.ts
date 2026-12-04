// True only for a 2xx answer within the deadline; a refused connection, a timeout or a 503 are all false
export const isHealthy = async (url: string, timeoutMs: number): Promise<boolean> => {
	try {
		const res = await fetch(url, {
			signal: AbortSignal.timeout(timeoutMs),
		})

		return res.ok
	} catch {
		return false
	}
}
