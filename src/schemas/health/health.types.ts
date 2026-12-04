import type { InferOutput } from 'valibot'
import type { GetLivenessResponseSchema, GetReadinessResponseSchema } from '@/schemas/health/health.schemas'

export type GetLivenessResponseType = InferOutput<typeof GetLivenessResponseSchema>

export type GetReadinessResponseType = InferOutput<typeof GetReadinessResponseSchema>
