import {
	integer as vInteger,
	maxValue as vMaxValue,
	minValue as vMinValue,
	number as vNumber,
	object as vObject,
	optional as vOptional,
	picklist as vPicklist,
	pipe as vPipe,
	string as vString,
	toNumber as vToNumber,
} from 'valibot'

const PAGE_SIZES = [
	20,
	50,
	100,
] as const

// Far past any real list (100 M rows at pageSize 100); an unbounded page (`1e300`) reaches the database as an OFFSET it
// rejects, a 500 instead of a 400
const MAX_PAGE = 1_000_000

// Envelope `meta` of every paginated list; matches PaginationMeta in core/types/app.types.ts
export const PaginationSchema = vObject({
	page: vPipe(vNumber(), vInteger(), vMinValue(1)),
	pageSize: vPicklist(PAGE_SIZES),
	total: vPipe(vNumber(), vInteger(), vMinValue(0)),
	totalPages: vPipe(vNumber(), vInteger(), vMinValue(0)),
})

// Query string input (`?page=<n>&pageSize=<n>`, page starts at 1); values arrive as strings, hence toNumber()
export const PaginationQuerySchema = vObject({
	page: vOptional(vPipe(vString(), vToNumber(), vInteger(), vMinValue(1), vMaxValue(MAX_PAGE)), '1'),
	pageSize: vOptional(vPipe(vString(), vToNumber(), vPicklist(PAGE_SIZES)), '20'),
})
