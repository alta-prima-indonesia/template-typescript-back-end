import { OK_STATUS } from '@/core/http/status'

import type { Context } from 'hono'
import type { CREATED_STATUS } from '@/core/http/status'
import type { PaginationMeta } from '@/core/types/app.types'

type SuccessStatus = typeof CREATED_STATUS | typeof OK_STATUS

// `inline` opens in the browser (print preview); `attachment` saves it
type FileDisposition = 'attachment' | 'inline'

type FileResponse = {
	body: Blob | ReadableStream | Uint8Array<ArrayBuffer>
	contentType: string
	disposition?: FileDisposition
	fileName: string
	// Bytes of a streamed body (a stored object); sent as Content-Length so clients show progress
	size?: number
}

type Page<T, M extends PaginationMeta> = {
	list: T[]
	meta: M
}

/**
 * Success envelope ({ code, data, error, message, meta, statusCode }) built in the handler,
 * so Hono RPC (`hc`) infers the real response type. Errors use the same shape via exceptionFilter.
 */
export const ok = <T, S extends SuccessStatus = typeof OK_STATUS>(c: Context, data: T, message: string, status: S = OK_STATUS as S) =>
	c.json(
		{
			code: null,
			data,
			error: null,
			message,
			meta: null,
			statusCode: status,
		},
		status,
	)

// Paginated list endpoints: the action returns { list, meta }; `list` becomes `data` and `meta` moves to the envelope
export const okPage = <T, M extends PaginationMeta>(c: Context, page: Page<T, M>, message: string) =>
	c.json(
		{
			code: null,
			data: page.list,
			error: null,
			message,
			meta: page.meta,
			statusCode: OK_STATUS,
		},
		OK_STATUS,
	)

// RFC 6266 + RFC 8187: an ASCII `filename` fallback for old clients, the exact UTF-8 name in `filename*`.
// Non-printable characters are replaced, so a file name cannot inject a header line
const contentDisposition = (disposition: FileDisposition, fileName: string) => {
	const fallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_')
	const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)

	return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`
}

// File downloads (PDF, spreadsheet, stored attachment): the body is the file itself, without the envelope
export const okFile = (c: Context, file: FileResponse) => {
	c.header('Content-Type', file.contentType)
	c.header('Content-Disposition', contentDisposition(file.disposition ?? 'attachment', file.fileName))

	if (file.size !== undefined) {
		c.header('Content-Length', String(file.size))
	}

	return c.body(file.body, OK_STATUS)
}
