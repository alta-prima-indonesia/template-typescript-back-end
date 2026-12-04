import {
	integer as vInteger,
	isoTimestamp as vIsoTimestamp,
	minLength as vMinLength,
	minValue as vMinValue,
	number as vNumber,
	object as vObject,
	pipe as vPipe,
	string as vString,
} from 'valibot'

// Response: compile-time contract for actions, clients (hc) and the OpenAPI document; not parsed at runtime
// Host details; behind apiKeyGuard. Health checks live in the health module
export const GetInfoResponseSchema = vObject({
	isoDateString: vPipe(vString(), vIsoTimestamp()),
	maxCpu: vNumber(),
	memoryUsage: vObject({
		heapTotalMb: vNumber(),
		heapUsedMb: vNumber(),
		rssMb: vNumber(),
	}),
	serverTimeZone: vString(),
	timestamp: vPipe(vNumber(), vInteger(), vMinValue(1)),
	// Build identity: the commit SHA of the image, `dev` outside an image build
	version: vPipe(vString(), vMinLength(1)),
})
