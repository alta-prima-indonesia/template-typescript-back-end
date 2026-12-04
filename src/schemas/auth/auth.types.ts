import type { InferOutput } from 'valibot'
import type {
	ChangePasswordBodySchema,
	ChangePasswordResponseSchema,
	GetUserdataResponseSchema,
	LoginBodySchema,
	LoginResponseSchema,
	LogoutResponseSchema,
	RefreshSessionBodySchema,
	RefreshSessionResponseSchema,
	VerifySessionResponseSchema,
} from '@/schemas/auth/auth.schemas'

// Request

export type ChangePasswordBodyType = InferOutput<typeof ChangePasswordBodySchema>

export type LoginBodyType = InferOutput<typeof LoginBodySchema>

export type RefreshSessionBodyType = InferOutput<typeof RefreshSessionBodySchema>

// Response

export type ChangePasswordResponseType = InferOutput<typeof ChangePasswordResponseSchema>

export type GetUserdataResponseType = InferOutput<typeof GetUserdataResponseSchema>

export type LoginResponseType = InferOutput<typeof LoginResponseSchema>

export type LogoutResponseType = InferOutput<typeof LogoutResponseSchema>

export type RefreshSessionResponseType = InferOutput<typeof RefreshSessionResponseSchema>

export type VerifySessionResponseType = InferOutput<typeof VerifySessionResponseSchema>
