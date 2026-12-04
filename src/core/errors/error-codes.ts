// One stable machine-readable `code` per status; clients branch on it, so never rename one. A 422 that breaks a business
// rule uses the rule ID instead (for example `BR-ORD-01`, via BusinessRuleError).
export const ERROR_CODES = {
	DUPLICATE_VALUE: 'DUPLICATE_VALUE',
	FORBIDDEN: 'FORBIDDEN',
	INTERNAL_ERROR: 'INTERNAL_ERROR',
	NOT_FOUND: 'NOT_FOUND',
	PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
	REFERENCE_NOT_FOUND: 'REFERENCE_NOT_FOUND',
	SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
	TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
	UNAUTHORIZED: 'UNAUTHORIZED',
	VALIDATION_ERROR: 'VALIDATION_ERROR',
} as const
