// Upgrade direct dependencies to their latest release, except HOLD packages, which only move within their major.
// Why: `bun update --latest` has no ignore option and follows the `latest` dist-tag
// (prisma's points at 8.0.0-rc.x), which would split prisma from @prisma/client.

import { file, spawnSync } from 'bun'

import pkg from '../package.json'

// Package -> allowed major. Keep the Prisma trio in lockstep; bump the major here deliberately.
const HOLD: Record<string, number> = {
	'@prisma/adapter-pg': 7,
	'@prisma/client': 7,
	prisma: 7,
}

const bun = (args: string[]): void => {
	console.info(`$ bun ${args.join(' ')}`)

	const result = spawnSync(
		[
			'bun',
			...args,
		],
		{
			stderr: 'inherit',
			stdout: 'inherit',
		},
	)

	if (!result.success) {
		process.exit(result.exitCode ?? 1)
	}
}

const devNames = new Set(Object.keys(pkg.devDependencies))
const allNames = [
	...Object.keys(pkg.dependencies),
	...devNames,
]

const free = allNames.filter((name) => !(name in HOLD))
const held = Object.entries(HOLD).map(([name, major]) => ({
	flags: devNames.has(name)
		? [
				'--dev',
			]
		: [],
	major,
	name,
}))

bun([
	'update',
	'--latest',
	...free,
])

for (const item of held) {
	// `^major` lets Bun resolve the newest stable release of that major (minimumReleaseAge applies, prereleases excluded)
	bun([
		'add',
		...item.flags,
		`${item.name}@^${item.major}`,
	])

	// ...then pin it, so the trio never drifts apart: `bun add x@^7` would keep "^7"
	const { version } = (await file(`node_modules/${item.name}/package.json`).json()) as {
		version: string
	}

	bun([
		'add',
		...item.flags,
		`${item.name}@${version}`,
	])
}
