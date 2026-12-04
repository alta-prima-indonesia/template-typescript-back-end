import type { InferOutput } from 'valibot'
import type { GetInfoResponseSchema } from '@/schemas/system/system.schemas'

export type GetInfoResponseType = InferOutput<typeof GetInfoResponseSchema>
