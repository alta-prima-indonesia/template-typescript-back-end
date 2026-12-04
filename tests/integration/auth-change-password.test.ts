import { beforeEach, describe, expect, test } from 'bun:test'

import { prisma } from '@/prisma'
import { ChangePasswordResponseSchema } from '@/schemas/auth/auth.schemas'
import { CONTRACT_OK, checkContract, createUser, login, request, resetDb } from '../helpers'

const NEW_PASSWORD = 'brandnew123'

const changeBody = (oldPassword: string) => ({
	confirmNewPassword: NEW_PASSWORD,
	newPassword: NEW_PASSWORD,
	oldPassword,
})

beforeEach(resetDb)

describe('POST /v1/auth/change-password', () => {
	test('wrong old password -> 400, nothing changes', async () => {
		const user = await createUser()
		const token = await login(user.email)
		const { body, status } = await request('POST', '/v1/auth/change-password', {
			body: changeBody('wrongpass123'),
			token,
		})

		expect(status).toBe(400)
		expect(body.code).toBe('VALIDATION_ERROR')
		expect(body.error).toEqual([
			{
				errors: [
					'Old password is incorrect',
				],
				name: [
					'oldPassword',
				],
			},
		])
		expect(await login(user.email, user.password)).toBeString()
	})

	test('new password equal to the old one -> 400, hash and isPasswordChangeRequired unchanged', async () => {
		const user = await createUser({
			isPasswordChangeRequired: true,
		})
		const token = await login(user.email)
		const { body, status } = await request('POST', '/v1/auth/change-password', {
			body: {
				confirmNewPassword: user.password,
				newPassword: user.password,
				oldPassword: user.password,
			},
			token,
		})

		expect(status).toBe(400)
		expect(body.code).toBe('VALIDATION_ERROR')
		expect(body.error).toEqual([
			{
				errors: [
					'New password must differ from the old password',
				],
				name: [
					'newPassword',
				],
			},
		])

		const credential = await prisma.credential.findUnique({
			select: {
				isPasswordChangeRequired: true,
			},
			where: {
				id: user.credentialId,
			},
		})

		expect(credential?.isPasswordChangeRequired).toBe(true)
		expect(await login(user.email, user.password)).toBeString()
	})

	test('keeps the current session, revokes other sessions, clears isPasswordChangeRequired', async () => {
		const user = await createUser({
			isPasswordChangeRequired: true,
		})
		const current = await login(user.email)
		const otherDevice = await login(user.email)

		const { body, status } = await request('POST', '/v1/auth/change-password', {
			body: changeBody(user.password),
			token: current,
		})

		expect(status).toBe(200)
		expect(checkContract(ChangePasswordResponseSchema, body.data)).toEqual(CONTRACT_OK)
		expect(
			(
				await request('GET', '/v1/auth/verify', {
					token: current,
				})
			).status,
		).toBe(200)
		expect(
			(
				await request('GET', '/v1/auth/verify', {
					token: otherDevice,
				})
			).status,
		).toBe(401)

		const credential = await prisma.credential.findUnique({
			select: {
				isPasswordChangeRequired: true,
			},
			where: {
				id: user.credentialId,
			},
		})

		expect(credential?.isPasswordChangeRequired).toBe(false)
	})

	test('only the new password works afterwards', async () => {
		const user = await createUser()
		const token = await login(user.email)

		await request('POST', '/v1/auth/change-password', {
			body: changeBody(user.password),
			token,
		})

		const oldLogin = await request('POST', '/v1/auth/login', {
			body: {
				email: user.email,
				password: user.password,
			},
		})

		expect(oldLogin.status).toBe(401)
		expect(await login(user.email, NEW_PASSWORD)).toBeString()
	})
})
