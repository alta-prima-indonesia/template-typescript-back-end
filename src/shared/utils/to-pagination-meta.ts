import type { PaginationMeta } from '@/core/types/app.types'

type Params = {
	page: number
	pageSize: number
	total: number
}

// Envelope `meta` of a paginated list; totalPages is 0 for an empty list
export const toPaginationMeta = <S extends number>(
	params: Params & {
		pageSize: S
	},
): PaginationMeta & {
	pageSize: S
} => ({
	page: params.page,
	pageSize: params.pageSize,
	total: params.total,
	totalPages: Math.ceil(params.total / params.pageSize),
})
