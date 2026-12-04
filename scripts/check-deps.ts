// Dependency health, run by `bun run deps:check` after `deps:upgrade` (then `bun run check`). Fails when a direct
// dependency's installed version is deprecated on npm, or when `bun audit` reports an advisory not accepted below.
// Deprecated imports fail lint (noDeprecatedImports); changed library behavior should fail a test in tests/library/.

import { file, spawn, spawnSync } from 'bun'

import pkg from '../package.json'

// Advisory -> why it is accepted. Delete an entry once `bun pm why <package>` shows the fixed version
const ACCEPTED_ADVISORIES: Record<string, string> = {
	'GHSA-333x-w4r6-6crp': 'fast-uri 3.1.8, see GHSA-w74x-v6f9-j3xg',
	'GHSA-w74x-v6f9-j3xg': 'fast-uri 3.1.8 via prisma (dev) > @prisma/dev > ajv: the migrate CLI only, never in dist/server',
	'GHSA-wjr9-j795-jxcr': 'fast-uri 3.1.8, see GHSA-w74x-v6f9-j3xg',
	'GHSA-xhq7-xmqj-769h': 'fast-uri 3.1.8, see GHSA-w74x-v6f9-j3xg',
}

// `bun pm view` answers this on stderr for a version that is not deprecated
const NOT_DEPRECATED = 'Property deprecated not found'

type Deprecation = {
	message: string
	spec: string
}

// The installed version, not the package.json range: `bun pm view x@^1.2.0` would check the newest match instead
const specs = await Promise.all(
	Object.keys({
		...pkg.dependencies,
		...pkg.devDependencies,
	}).map(async (name) => {
		const { version } = (await file(`node_modules/${name}/package.json`).json()) as {
			version: string
		}

		return `${name}@${version}`
	}),
)

// One registry lookup per package, in parallel. A failed lookup (network, unknown version) fails the check instead of
// passing as "not deprecated"
const findDeprecation = async (spec: string): Promise<Deprecation | undefined> => {
	const proc = spawn(
		[
			'bun',
			'pm',
			'view',
			spec,
			'deprecated',
		],
		{
			stderr: 'pipe',
			stdout: 'pipe',
		},
	)
	const [exitCode, stdout, stderr] = await Promise.all([
		proc.exited,
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	])

	if (exitCode === 0) {
		return {
			message: stdout.trim(),
			spec,
		}
	}

	if (stderr.includes(NOT_DEPRECATED)) {
		return undefined
	}

	throw new Error(`bun pm view ${spec} failed:\n${stderr.trim()}`)
}

console.info(`$ bun pm view <package>@<version> deprecated (${specs.length} direct dependencies)`)

const deprecations = (await Promise.all(specs.map(findDeprecation))).filter((item) => item !== undefined)

for (const { message, spec } of deprecations) {
	console.error(`deprecated: ${spec}: ${message}`)
}

const auditArgs = [
	'audit',
	...Object.keys(ACCEPTED_ADVISORIES).map((id) => `--ignore=${id}`),
]

console.info(`$ bun ${auditArgs.join(' ')}`)

const audit = spawnSync(
	[
		'bun',
		...auditArgs,
	],
	{
		stderr: 'inherit',
		stdout: 'inherit',
	},
)

if (deprecations.length > 0 || !audit.success) {
	process.exit(1)
}
