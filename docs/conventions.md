# Conventions

> How code in this repository is written: strict TypeScript, `type` over `interface`, the `@/` alias, English. Rules marked **(lint)** fail `bun run lint`; the others are enforced in review. Examples use a hypothetical `product` module.

## 1. Naming

| Item                   | Rule                                                                                                                              | Example                                              |
| :--------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| Files                  | kebab-case plus a role suffix **(lint)**                                                                                          | `product.routes.ts`, `create-product.action.ts`      |
| Module root files      | `<m>.{routes,constants,types}.ts`, where `<m>` is the folder name **(lint: role)**                                                | `product/product.routes.ts`                          |
| Contract files         | `src/schemas/<m>/<m>.{schemas,types,constants}.ts`; cross-module ones in `src/schemas/shared/<name>.<role>.ts` **(lint: role)**   | `schemas/product/product.schemas.ts`                 |
| Action files           | `actions/<verb>[-<noun>].action.ts` **(lint: suffix)**                                                                            | `list-products.action.ts`, `get-info.action.ts`      |
| Action function        | camelCase of the file stem; its function type is the PascalCase name                                                              | `export const listProducts: ListProducts`            |
| Util files             | `shared/utils/<function-name>.ts` or `modules/<m>/utils/<function-name>.ts`: kebab-case of the one function it exports, no suffix | `to-mb.ts` → `toMb`                                  |
| Entity schema          | `<Entity>Schema`: API-facing fields of a database model                                                                           | `ProductSchema`                                      |
| Request schema         | `<Action><Body \| Query \| Params>Schema`, where `<Action>` is the PascalCase action stem                                         | `CreateProductBodySchema`, `ListProductsQuerySchema` |
| Response schema        | `<Action>ResponseSchema`, one per action even when two shapes match                                                               | `GetProductResponseSchema`                           |
| Inferred type          | `<Name>Type = InferOutput<typeof <Name>Schema>`, only for request and response schemas                                            | `CreateProductBodyType`                              |
| Other types            | PascalCase, no `Type` suffix                                                                                                      | `AppEnv`, `PrismaTx`, `Params`                       |
| Constants              | `UPPER_SNAKE_CASE`; module constants carry the module prefix                                                                      | `PRODUCT_BASE_PATH`, `PRODUCT_ROUTES`                |
| Variables / functions  | camelCase; booleans read as a question                                                                                            | `isActive`, `hasStock`                               |
| Prisma models / fields | PascalCase singular models, camelCase fields (rules in the `prisma/schema.prisma` header)                                         | `Product.createdAt`                                  |
| Prisma schema files    | `prisma/<model-kebab>.prisma`; all enums in `prisma/enums.prisma`                                                                 | `order-item.prisma`                                  |

`useNamingConvention` is off on purpose: env keys, HTTP headers and database fields use external casing.

## 2. Exports

- Named exports only **(lint: `noDefaultExport`)**. The only exception is `prisma.config.ts`, because the Prisma CLI loads its default export.
- No re-exports or barrel files **(lint: `noBarrelFile`, `noExportedImports`, `noReExportAll`)**. Import every symbol from the file that defines it.
- An action file and a util file each export exactly one function.
- Export only what another file uses. Keep helpers local (not exported).

## 3. Imports

- Use `@/` (`./src/*`) for every import in `src/`, including imports within the same module **(lint)**. The single exception is a router importing its own actions with `./actions/<x>.action`.
- Tests also use `@/…` for source code. The test helpers are the only relative import (`../helpers`).
- Biome organizes imports into three groups: packages (`bun`, `hono`, `valibot`, …), then `@/` and relative paths, then `import type` (always separated, `useImportType`). Run `bun run fix`.

Boundaries **(lint: `noRestrictedImports` overrides in `biome.jsonc`)**:

| Rule                                                                                                                | Message you will see                                     |
| :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------- |
| No relative imports in `src/`                                                                                       | "Use the '@/' alias…"                                    |
| `@/modules/*/actions/**` is private to its module                                                                   | "Actions are private to their module…"                   |
| `@/modules/*/*.routes` is imported only by `src/app.ts`                                                             | "Routers are mounted only in src/app.ts."                |
| `hono/http-exception`, `@hono/standard-validator`, `hono-openapi`, `@scalar/hono-api-reference` only in `src/core/` | "Use the core wrappers…"                                 |
| `@/prisma` (the singleton) never in `core/`, `shared/` or `modules/`                                                | "Use c.get('prisma') in handlers…"                       |
| `core/` and `shared/` never import `modules/`, `app` or `index`; `core/` never imports `schemas/`                   | "core/ depends only on…" / "shared/ must not depend on…" |
| `src/schemas/` imports only `valibot` and other `@/schemas/` files                                                  | "src/schemas/ is the API contract clients copy…"         |

There are also banned packages, each with a suggested replacement (for example `@prisma/client`, `axios`, `dotenv`, `uuid`); see `biome.jsonc`.

## 4. Files by Role

### 4.1 `<m>.constants.ts`

Two files share the name. The contract one (`src/schemas/<m>/<m>.constants.ts`) holds what a client needs to build a URL: `<M>_BASE_PATH` and `<M>_ROUTES`. The module one (`src/modules/<m>/<m>.constants.ts`) holds server-only values: the OpenAPI tag and limits.

```ts
// src/schemas/product/product.constants.ts
export const PRODUCT_BASE_PATH = '/catalog/product'

// `as const`: literal paths keep Hono RPC (hc) route types precise
export const PRODUCT_ROUTES = {
	DETAIL: '/:id',
	ROOT: '/',
} as const
```

- Paths are relative to the base path. The full URL is built only where it is needed.

### 4.2 `<m>.schemas.ts`

Lives in `src/schemas/<m>/` and imports only `valibot` and other `@/schemas/` files **(lint)**.

Sections, in this order, each under its comment:

| Section       | Holds                                                           | Exported |
| :------------ | :-------------------------------------------------------------- | :------- |
| `// Entity`   | `<Entity>Schema`: field validators of the model the module owns | yes      |
| `// Helpers`  | shared messages, item schemas, refine helpers                   | no       |
| `// Request`  | `<Action>Body/Query/ParamsSchema`                               | yes      |
| `// Response` | `<Action>ResponseSchema`                                        | yes      |

- Import Valibot by name. Values (schemas, actions, methods) get a `v` alias: `import { object as vObject, pipe as vPipe } from 'valibot'`. Types keep their own name: `import type { InferOutput } from 'valibot'`. The prefix keeps generic names (`string`, `email`, `check`) from clashing with locals and allows reserved ones (`null as vNull`). No namespace import **(lint: `noNamespaceImport`)**.
- Compose from existing fields (`ProductSchema.entries.name`, `vPick`, `vObject({ ...X.entries, … })`) instead of redefining validators.
- Use `vObject`, never `vStrictObject` or `vLooseObject`: unknown request keys are stripped, so the API and its clients deploy independently.
- Normalize before validating, inside one pipe: `vPipe(vString(), vTrim(), vToLowerCase(), vEmail())`. Query and env values are strings: convert with `vToNumber()`.
- Cross-field rules use `vForward(vPartialCheck([[a], [b]], check, message), [field])` with the path of the field the user must fix.
- Request and response schemas also feed the OpenAPI document; prefer actions `@valibot/to-json-schema` can express (custom `vCheck` rules are skipped there).
- A contract file may import another module's contract files; keep the direction one-way.

### 4.3 `<m>.types.ts`

The contract one, in `src/schemas/<m>/`:

```ts
import type { InferOutput } from 'valibot'
import type { CreateProductBodySchema, CreateProductResponseSchema } from '@/schemas/product/product.schemas'

export type CreateProductBodyType = InferOutput<typeof CreateProductBodySchema>

export type CreateProductResponseType = InferOutput<typeof CreateProductResponseSchema>
```

- `import type` only. One type per request or response schema, grouped as Request then Response.

### 4.4 `actions/<x>.action.ts`

```ts
import { NotFoundError } from '@/core/errors/app-error'

import type { PrismaTx } from '@/core/types/prisma.types'
import type { GetProductResponseType } from '@/schemas/product/product.types'

type Params = {
	id: string
}

type GetProduct = (prisma: PrismaTx, params: Params) => Promise<GetProductResponseType>

export const getProduct: GetProduct = async (prisma, params) => {
	const product = await prisma.product.findUnique({
		select: {
			id: true,
			name: true,
		},
		where: {
			id: params.id,
		},
	})

	if (!product) {
		throw new NotFoundError('Product not found')
	}

	return product
}
```

- Order: imports → `type Params` → function type → local constants → the exported action.
- The first parameter is the Prisma client:
  - `PrismaTx` by default, so a caller can run the action inside its own transaction.
  - `PrismaClient` only when the action itself calls `prisma.$transaction`.
- `Params` is the request type (`<Action>BodyType` / `QueryType` / `ParamsType`) merged with anything the handler adds. An action without input takes no `params`.
- The return type is always `Promise<<Action>ResponseType>` (or the plain type for a synchronous action such as `getInfo`); this is the type clients see.
- Throw an `AppError` subclass for expected failures. Don't catch errors only to rethrow or log them; attach `event` to the error when the failure is a security event.

### 4.5 `utils/<function-name>.ts`

```ts
// src/shared/utils/to-mb.ts
const BYTES_PER_MB = 1024 * 1024

export const toMb = (bytes: number): number => Math.round((bytes / BYTES_PER_MB) * 100) / 100
```

- One exported function per file; the file name is the kebab-case of the function name, so its path can be guessed from the call site.
- Placement:
  - `src/shared/utils/` when it knows nothing about a feature.
  - `src/modules/<m>/utils/` when only module `<m>` uses it.
  - A module's utils are private to it: if another module needs one, move it to `shared/utils/`. Biome cannot tell "own module" from "other module", so review enforces this.
- Pure by default (values in, value out). If it must query, it takes `prisma: PrismaTx` as its first parameter, like an action, and never opens a transaction.
- Extract a util only when a second caller exists or the function needs its own test; a helper used once stays local in its file.
- Test it in `tests/unit/<function-name>.test.ts`.
- Types and constants used only by the util live in the same file (not exported).

### 4.6 `<m>.routes.ts`

```ts
export const productRoutes = new Hono<AppEnv>().basePath(PRODUCT_BASE_PATH).post(
	PRODUCT_ROUTES.ROOT,
	describeApi({
		access: 'apiKey',
		data: CreateProductResponseSchema,
		errors: [
			BAD_REQUEST_STATUS,
			CONFLICT_STATUS,
		],
		status: CREATED_STATUS,
		summary: 'Create a product',
		tag: PRODUCT_TAG,
	}),
	validate('json', CreateProductBodySchema),
	async (c) => {
		const data = await createProduct(c.get('prisma'), c.req.valid('json'))

		return ok(c, data, 'Product created successfully', CREATED_STATUS)
	},
)
```

- One chained expression, so `typeof router` keeps every route for `AppType`.
- Every handler has the same shape:
  1. `describeApi({ access, data | page | file, errors?, status?, summary, tag })`: `access` is `public` or `apiKey` and implies 403 for `apiKey`; list 400 when the route has `validate()`, plus the route's own errors. `tag` is the module's `<M>_TAG` constant. A new access level (for example a user token) is added to `Access` and the security schemes in `src/core/http/openapi.ts`.
  2. Per-route guards, such as `rateLimitGuard({ failureStatuses, limit, windowMs })` on a sign-in route.
  3. `validate()` per input target.
  4. Collect the input.
  5. `await` exactly one action.
  6. `return ok(...)`, `return okPage(c, data, message)` for a paginated list action that returns `{ list, meta }`, or `return okFile(c, { body, contentType, fileName })` for a download.
- Success messages read `<Thing> <verb>ed successfully`.
- No return-type annotations on handlers; they would break RPC inference.

### 4.7 `app.ts`

- The only place routers are mounted: `/` for `health` and `system`, `API_PREFIX` (`/v1`, from `@/schemas/shared/api.constants`) for everything else. Paths are `/v1/<domain>/<resource>` with a singular kebab-case resource; the HTTP method names the action.
- Global middleware order is part of the design ([architecture §2](architecture.md#2-request-lifecycle)). Keep it unless there is a recorded reason to change it.

## 5. Errors

| Situation                          | Do                                                                                                                                                                          |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expected failure                   | `throw new <Class>Error('message', { cause?, details?, event? })` from `@/core/errors/app-error` ([architecture §4](architecture.md#4-response-envelope-and-error-mapping)) |
| Business rule broken               | `throw new BusinessRuleError('BR-<CODE>-NN', 'message')`: 422 with the rule ID as `code`; tests assert on `code`                                                            |
| Body references a missing record   | `throw new ReferenceNotFoundError('<field>')`: 422 `REFERENCE_NOT_FOUND`; a Prisma P2003 maps the same way                                                                  |
| Validation                         | `validate()` with a schema; never validate by hand in a handler                                                                                                             |
| Unique violation                   | Check in the action before the write and throw `ConflictError` with `Field [<name>] must be unique` per taken field; a racing P2002 maps to the same 409                    |
| Programmer or infrastructure error | `throw new Error('…')`; it becomes a generic 500 and gets logged                                                                                                            |
| Any non-2xx response               | Throw. Never build `c.json({ error … })` by hand                                                                                                                            |

New error class: [recipe 4](recipes.md#4-add-an-error-class). `404` is only for the resource in the URL path; `400` is request shape; `422` is a well-formed request that breaks a rule.

## 6. Prisma

- `await` every call. Biome `noFloatingPromises` can't see Prisma promises.
- Put `satisfies Prisma.<Model>(Unchecked)CreateInput | UpdateInput | UpdateManyMutationInput` on every write's `data`. TypeScript no longer reports unknown nested fields without it.
- Use an explicit `select` on every read and write (`select: { id: true }` when nothing is needed). Never return a full row.
- Open a transaction only for several writes that must succeed together. Do CPU-bound work, such as password hashing, before opening it.
- Check a unique field in the server before the write and return 409; the unique index stays as the guard for a concurrent write (P2002, same 409).
- Lists: `orderBy: { id: 'desc' }` (newest first, since IDs are UUIDv7), `skip`/`take` from `PaginationQuerySchema` (`page` from 1, `pageSize` 20, 50 or 100); the action returns `{ list, meta: toPaginationMeta(...) }` and the route sends it with `okPage()`.
- Import from `@/generated/prisma/client` (or `…/models` for input types), never from `@prisma/client`.

## 7. Logging

- Server code logs through pino only: `getLogger(c)` inside a request (it carries `reqId` and `clientIp`), `logger` outside one. `console` is banned **(lint: `noConsole`)**; CLI files (`scripts/**`, `src/env.ts`) are exempt.
- Call shape: `log.<level>({ ...fields }, 'message')`. Fields are camelCase; durations are `durationMs`.
- Who logs what: `requestLogger` writes the request line, `exceptionFilter` writes 5xx at `error` and `AppError.event` at `warn`. Actions and handlers don't log.
- Event names are `<area>.<what_happened>`, for example `auth.sign_in_failed`, `rate_limit.blocked`. A missing API key has no event: scanners would flood the log, and the request line already records the 403.
- Never log request bodies or query parameters. Known secret keys are redacted anyway; add a new secret key to `SECRET_KEYS` in `logger.ts`.

## 8. Comments

- Concise technical English. Explain _why_, or state a constraint the code can't show. Don't narrate _what_ the code does.
- Use JSDoc only on core or shared exports whose use isn't obvious from the signature.
- No commented-out code.
- Mark open work as `TODO(<scope>): <what>`.

## 9. Tests

| Item         | Rule                                                                                                                                                                                                                                             |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files        | `tests/integration/<m>-<feature>.test.ts`, `tests/unit/<subject>.test.ts`, `tests/library/<package>.test.ts` (a dependency behavior the code relies on; `describe` is the package name)                                                          |
| `describe`   | the endpoint as `'<METHOD> <full path>'`, or the unit name (`'rateLimitGuard'`, `'ProductSchema.name'`)                                                                                                                                          |
| `test` title | lowercase scenario; when asserting a status, `'<scenario> -> <status>'`                                                                                                                                                                          |
| API          | `test` (never `it`) **(lint)**; hooks at the top, in order **(lint)**; no focused or conditional `expect` **(lint)**                                                                                                                             |
| Database     | `beforeEach(resetDb)` in every file that writes; build data with helpers in `tests/helpers.ts`                                                                                                                                                   |
| Errors       | assert the status and the envelope `code`                                                                                                                                                                                                        |
| Logs         | the test log level is `silent`; to assert a log line, `spyOn(logger, 'error' \| 'warn')` on the root logger and restore it in `afterEach`                                                                                                        |
| HTTP         | integration tests go through `request()` (it adds `x-api-key`; pass `apiKey: null` to omit it, `headers` for anything else)                                                                                                                      |
| Isolation    | integration tests never import actions; unit tests may build a small `Hono<AppEnv>` with a fake client (see `tests/unit/get-readiness.test.ts`)                                                                                                  |
| Contract     | update `tests/unit/app-type.test.ts` when you add or change an endpoint, and check one success body per endpoint at runtime: `expect(checkContract(<Action>ResponseSchema, body.data)).toEqual(CONTRACT_OK)` (catches missing and leaked fields) |
| Lint         | no `biome-ignore` comments; test files may await in loops, use secret-looking fixtures and non-null assertions (the `*.test.ts` override in `biome.jsonc`)                                                                                       |

## 10. Formatting

Biome formats everything (`bun run fix`): tabs (`indentWidth: 1`), line width 180, single quotes, no semicolons, trailing commas, objects and arrays always expanded, keys sorted. Don't hand-format; don't fight the sorter.
