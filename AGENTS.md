# AGENTS.md

Operating guide for AI agents and humans working in this repository. Read it fully before you change code.

## 1. What This Is

- A blank back-end API template: Bun + Hono + Prisma 7 (PostgreSQL) + Valibot, written in TypeScript, linted and formatted by Biome, shipped as a Docker image. It holds the core infrastructure only (errors, guards, validation, logging, OpenAPI, health, auth) and no business logic.
- `GET /openapi.json` serves the OpenAPI 3.1 document (hono-openapi). With `NODE_ENV` explicitly `development` or `test`, `GET /docs` renders it (Scalar).
- Every request except the health probes (and `/docs` outside production) carries `x-api-key`. There is no CORS: the API is meant to be called server-to-server (for example from a BFF).
- Auth (`/v1/auth`): email and password login against `Credential`, an HS256 access token whose only claim is `sid` (the `Session` id), and an opaque refresh token stored as a SHA-256 hash and rotated on every refresh (the session is the token family; a reused rotated token revokes every session of the account). `jwtGuard()` reads the session on every request, so logout, revocation and suspension apply at once. Failed logins are rate-limited per client IP (`x-client-ip`).
- `src/schemas/` is the API contract: request and response schemas (Valibot), their inferred types and the route paths. It imports only `valibot` and itself, so a client can copy it verbatim.
- `AppType` from `src/app.ts` is the type-level contract: `tests/unit/app-type.test.ts` reads it with `hc` to prove each route returns its `src/schemas` type.
- The database schema lives in `prisma/`; the generated client goes to `src/generated/prisma` (gitignored). `prisma/migrations/` holds one migration only, `0_init`: the whole schema as SQL, rewritten on every schema change so the change shows as a diff. A database picks up a change only by a reset (all data is lost).

## 2. Setup (Fresh Clone)

1. `bun install` (Bun 1.4.4, see `packageManager`; `package.json` uses `^` ranges except the exact Prisma trio, `bun.lock` pins the installed versions, and `bunfig.toml` sets a 3-day minimum release age).
2. `cp .env.example .env` and fill it (`API_KEY` and `AUTH_ACCESS_TOKEN_SECRET`: `openssl rand -hex 32` each). `src/env.ts` exits on start if a key is missing or invalid.
3. `cp .env.test.example .env.test`. Its `DATABASE_URL` must name a database containing `test`.
4. `bun run db:up` starts PostgreSQL in Docker (`compose.yaml`) with the database `app`. Any other PostgreSQL works if `.env` and `.env.test` point to it.
5. `bun run prisma:generate`. Until it runs, typecheck and every Prisma import fail. It needs `DATABASE_URL` set but does not connect.
6. `bun run prisma:deploy` applies `0_init` to the development database, and `bun run prisma:deploy:test` to the test database from `.env.test` (each creates its database if missing). A database that already ran an older `0_init` needs `bun run prisma:reset` / `prisma:reset:test` instead.
7. `bun run check` must be green. Tests do not migrate: reset the test database after every schema change.
8. `bun run dev`, then open `http://localhost:3000/docs`.

## 3. Commands

| Command                         | Use                                                                                    |
| :------------------------------ | :------------------------------------------------------------------------------------- |
| `bun run dev`                   | Hot-reload server on `PORT` (default 3000), logs piped through `pino-pretty`           |
| `bun run check`                 | **The gate**: typecheck + lint + tests. Must pass before you finish.                   |
| `bun run typecheck`             | `tsc --noEmit` (also checks the route contract test)                                   |
| `bun run lint` / `bun run fix`  | Biome check / apply safe fixes (format, sorted keys, organized imports)                |
| `bun test <file>` / `-t <name>` | Run one test file / test by name                                                       |
| `bun run build` / `bun start`   | Compile the standalone executable `dist/server` / run it                               |
| `bun run db:up` / `db:down`     | Start / stop the local PostgreSQL container                                            |
| `bun run prisma:init`           | Rewrite `prisma/migrations/0_init/migration.sql` from the schema                       |
| `bun run prisma:init:check`     | Fail when `0_init` differs from the schema (part of `check` and CI `lint`)             |
| `bun run prisma:deploy`         | `prisma migrate deploy`: apply `0_init` to a fresh database                            |
| `bun run prisma:deploy:test`    | Same, against the test database in `.env.test`                                         |
| `bun run prisma:reset`          | `prisma migrate reset --force`: drop every table and apply `0_init` (**data is lost**) |
| `bun run prisma:reset:test`     | Same, against the test database in `.env.test`                                         |
| `bun run prisma:generate`       | Regenerate `src/generated/prisma` after a schema change                                |
| `bun run deps:upgrade`          | Upgrade dependencies; holds the Prisma trio at major 7                                 |
| `bun run deps:check`            | After an upgrade: deprecated direct dependencies, `bun audit`, then `check`            |
| `bun run maintain-loop`         | Delete `node_modules` and `bun.lock`, reinstall, upgrade, `biome migrate`              |
| `bun scripts/smoke.ts`          | Smoke check of a running instance (`SMOKE_BASE_URL`, `SMOKE_API_KEY`; see the header)  |
| `bun scripts/deploy.ts`         | Coolify deploy used by CI (`COOLIFY_URL`, `COOLIFY_TOKEN`, `COOLIFY_APP_UUID`)         |

Verification commands, in order:

| Step      | Command                         |
| :-------- | :------------------------------ |
| Install   | `bun install --frozen-lockfile` |
| Lint      | `bun run lint`                  |
| Typecheck | `bun run typecheck`             |
| Test      | `bun run test`                  |
| Build     | `bun run build`                 |

## 4. Golden Rules

1. **Layers.** `src/core/` is cross-cutting infrastructure, `src/shared/` is module-agnostic reusable code, `src/modules/<m>/` holds features, and `src/schemas/` is the API contract. Imports point inward only: modules → shared → core. `src/schemas/` imports only `valibot` and other `@/schemas/` files, and `core/` never imports it.
2. **Imports.** Use the `@/` alias everywhere in `src/`. The only relative import allowed is a router importing `./actions/<x>.action`.
3. **Module files.** A module has `<m>.routes.ts`, `<m>.constants.ts` (server-only: OpenAPI tag, limits), `actions/<verb>[-<noun>].action.ts` and, when needed, `utils/<function-name>.ts` or a server-only `<m>.types.ts`. Its contract lives in `src/schemas/<m>/`: `<m>.schemas.ts`, `<m>.types.ts` and `<m>.constants.ts` (base path, route paths).
4. **Small reusable functions** get a file of their own: one exported function per file, file name = kebab-case of the function name (`toMb` → `to-mb.ts`). Use `src/shared/utils/` when module-agnostic, `src/modules/<m>/utils/` when only that module uses it.
5. **Routes stay thin.** `describeApi()` → guard → `validate()` → one action called with `c.get('prisma')` → `return ok(...)`. No Prisma calls, logic or try/catch in handlers.
6. **Actions hold the logic.** One exported action per file, typed `(prisma, params) => Promise<<Action>ResponseType>`. Actions never import `@/prisma` and never log; a security event rides on the thrown error (`{ event: 'auth.…' }`).
7. **Errors.** Throw an `AppError` subclass from `@/core/errors/app-error` (`new NotFoundError(message, { cause, details, event })`) for every non-2xx. Each carries a stable `code`. Never build an error body by hand and never call `new HTTPException`.
8. **Prisma.** `await` every call. Put `satisfies Prisma.<Model>…Input` on every write's `data`, use an explicit `select`, and check unique fields in the action before the write (409); P2002 still maps to 409 for a race. Keep hashing outside transactions.
9. **Exports and style.** Named exports only, `type` (not `interface`), arrow functions, `as const` objects (no `enum`).
10. **Config.** Read config from `env` (`@/env`), never `process.env`. A new variable goes in `src/env.ts`, `.env.example` and `.env.test.example`.
11. **Route contract.** Keep routers chained and paths `as const`, and don't annotate handler return types: `AppType` must infer each route's response type, which `tests/unit/app-type.test.ts` checks against `src/schemas` (must stay green).
12. **Comments.** Concise technical English that says _why_ or states a constraint. Mark open work as `TODO(<scope>):` only.
13. **Done** means `bun run check` passes and `AGENTS.md` / `README.md` still match the code (update them in the same change).

Biome enforces rules 1–3, 7 (imports), 9 and the file roles. Run `bun run lint` to see violations.

## 5. Where Things Go

| You need                       | Put it in                                                                                                                            |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| A new endpoint                 | `src/modules/<m>/<m>.routes.ts` + `actions/<x>.action.ts` ([§6](#6-recipes))                                                         |
| Request / response schema      | `src/schemas/<m>/<m>.schemas.ts` (Request / Response sections)                                                                       |
| Inferred types                 | `src/schemas/<m>/<m>.types.ts`                                                                                                       |
| Base path and route paths      | `src/schemas/<m>/<m>.constants.ts` (`API_PREFIX` in `src/schemas/shared/api.constants.ts`)                                           |
| OpenAPI tag, server-only limit | `src/modules/<m>/<m>.constants.ts`                                                                                                   |
| Mounting a router              | `src/app.ts` (the only place)                                                                                                        |
| A new HTTP error               | `src/core/http/status.ts` + `src/core/errors/app-error.ts` (+ `error-codes.ts`)                                                      |
| Guard / middleware             | `src/core/guards/`                                                                                                                   |
| Route for a signed-in user     | `describeApi({ access: 'bearer' })`, `jwtGuard()`, then `getAuth(c)` for `userId` / `sessionId` (`src/core/guards/jwt.guard.ts`)     |
| Response envelope / validation | `src/core/http/response.ts` (`ok`, `okPage` for paginated lists, `okFile` for downloads) / `src/core/http/validator.ts` (`validate`) |
| OpenAPI operation of a route   | `describeApi()` from `src/core/http/openapi.ts`                                                                                      |
| Logging                        | `getLogger(c)` from `src/core/logger/logger.ts` (pino); never `console.*` in server code                                             |
| Reusable function (any module) | `src/shared/utils/<function-name>.ts`                                                                                                |
| Reusable function (one module) | `src/modules/<m>/utils/<function-name>.ts`                                                                                           |
| Reusable schema (any module)   | `src/schemas/shared/<name>.schemas.ts` (for example `pagination.schemas.ts`)                                                         |
| Prisma model or migration      | `prisma/schema/<model-kebab>.prisma`, then `bun run prisma:init` ([§6](#6-recipes))                                                  |
| Environment variable           | `src/env.ts` + `.env.example` + `.env.test.example`                                                                                  |
| Test                           | `tests/integration/<m>-<feature>.test.ts` or `tests/unit/<subject>.test.ts`                                                          |

## 6. Recipes

**Add an endpoint** (example: `GET /v1/catalog/product/:id`)

1. Path: add `DETAIL: '/:id'` to `PRODUCT_ROUTES` in `src/schemas/product/product.constants.ts`.
2. Schemas: `GetProductParamsSchema` (Request) and `GetProductResponseSchema` (Response) in `product.schemas.ts`; their `…Type` in `product.types.ts`.
3. Action: `src/modules/product/actions/get-product.action.ts`, typed `(prisma: PrismaTx, params) => Promise<GetProductResponseType>`, explicit `select`, `throw new NotFoundError(...)` when missing.
4. Route: chain `.get(PRODUCT_ROUTES.DETAIL, describeApi({ access: 'apiKey', data, errors, summary, tag }), validate('param', …), async (c) => ok(c, await getProduct(c.get('prisma'), c.req.valid('param')), 'Product retrieved successfully'))` onto `productRoutes`.
5. Tests: an integration test (success with `checkContract`, 403 without key, 400, 404; behind `jwtGuard()` also 401 without a token, with `createUser()` and `login()` from `tests/helpers.ts`), an `expectTypeOf` line in `tests/unit/app-type.test.ts`, and the path in the `/openapi.json` test of `tests/integration/system.test.ts`.

**Add a module**: create `src/schemas/<m>/{<m>.constants,<m>.schemas,<m>.types}.ts` and `src/modules/<m>/{<m>.constants,<m>.routes}.ts` + `actions/`, export `<m>Routes` as one chained `new Hono<AppEnv>().basePath(<M>_BASE_PATH)…`, and mount it in `src/app.ts` with `.route(API_PREFIX, <m>Routes)`.

**Add or change a Prisma model** (see `prisma/schema/user.prisma`)

1. Create `prisma/schema/<model-kebab>.prisma` following the `prisma/schema.prisma` header (UUIDv7 `id`, `Timestamptz(3)`, default constraint names).
2. `bunx prisma format`, then `bun run prisma:init` and review the diff of `prisma/migrations/0_init/migration.sql`. Never add a second migration folder.
3. `bun run prisma:reset` and `bun run prisma:reset:test` (local databases only; ask first, [§7](#7-stop-and-ask-the-user-first)), then `bun run prisma:generate`. Commit the schema file and `0_init` together. `resetDb()` needs no change.

**Add an error class**: a status constant in `src/core/http/status.ts`, its code in `ERROR_CODES`, a `<Name>Error extends AppError` in `app-error.ts`, and a case in `tests/unit/exception-filter.test.ts`.

**Add an environment variable**: `EnvSchema` in `src/env.ts`, `.env.example`, `.env.test.example` (and the CI `env` if required); read it as `env.<KEY>`.

**Start a project from this template**: rename `name` in `package.json` and `compose.yaml`, `API_TITLE` in `src/core/http/openapi.ts` and the `README.md` heading; replace the example `User` model (keep its `credential` relation, or remove the auth module with it); then follow the setup in [`.github/workflows/README.md`](.github/workflows/README.md#5-setup): branches, rulesets from `templates/github-rulesets/`, Coolify variables and secrets, and the runner architecture.

## 7. Stop and Ask the User First

- Any destructive database command: `prisma:reset`, `prisma:reset:test`, `prisma migrate reset`. Prisma refuses a reset run by an AI agent until the user consents. Never `prisma migrate dev`: it adds a timestamped migration folder.
- Adding or upgrading a dependency.
- Changing a route path, request or response shape, or the response envelope (breaks clients).
- Removing a `TODO(...)` marker.
- A change to a rule in this file.

## 8. Never

- Edit `src/generated/` (Prisma output) or `.env*` files (except the `*.example` files), or commit them.
- Add a migration folder next to `prisma/migrations/0_init`, or edit `0_init` by hand: `bun run prisma:init` writes it.
- Use default exports, relative imports in `src/` (beyond `./actions/*`), `new HTTPException`, `console.*` in server code, `process.env`, `any` or `enum`.
- Write a `biome-ignore` comment anywhere, or relax a lint rule in `biome.jsonc`, without the user's agreement. Fix the code instead. The only relaxations are the test-file override in `biome.jsonc` (`noAwaitInLoops`, `noSecrets`, `noNonNullAssertion`).
- Push to a remote unless the user asks.

## 9. Commits

```text
[TYPE] lowercase imperative summary

- area or file: what changed and why
- ...

Co-Authored-By: <agent> (when an agent wrote it)
```

`TYPE` is one of `FEAT`, `FIX`, `REFACTOR`, `PERF`, `TEST`, `DOCS`, `BUILD`, `CHORE`. Keep one coherent change per commit.

## 10. Sensitive Areas

Flag any change here in the PR description.

| Path                                                      | Why                                                                |
| :-------------------------------------------------------- | :----------------------------------------------------------------- |
| `src/core/auth/`, `src/core/guards/`, `src/modules/auth/` | Access token, refresh token rotation, API key, rate limit          |
| `src/schemas/`                                            | API contract; a shape change breaks clients                        |
| `src/core/errors/`                                        | Stable error `code` values clients rely on                         |
| `src/env.ts`, `.env.example`, `.env.test.example`         | Config validation and secret handling; never commit `.env*` values |
| `prisma/migrations/`                                      | `0_init` is the whole schema; a change means a database reset      |
| `tests/setup.ts`                                          | Guards against a non-test database before tables are truncated     |
| `Dockerfile`, `.github/workflows/`, `scripts/deploy*.ts`  | Image build, CI, staging deploy and production release             |

## 11. How to Verify a Change

1. Finish setup ([§2](#2-setup-fresh-clone)): `.env`, `.env.test`, PostgreSQL, `bun run prisma:generate`, `bun run prisma:deploy:test` (or `prisma:reset:test` after a schema change).
2. Run every command in the [§3](#3-commands) agent table. All must pass. `bun run check` covers lint, typecheck and test.
3. A change in `src/schemas/` keeps `tests/unit/app-type.test.ts` green.
4. Branch flow: working branch → `development` → `staging` → `main`, each step through a pull request. Every change reaches `staging` through `development`. A pull request into `development` runs no CI and has no required check: run `bun run check` before you push. `ci.yaml` runs on pull requests into `staging` and `main` and on pushes to `staging`; `validate` passes only when lint, typecheck, test and build pass and the pull request comes from `development` (into `staging`) or `staging` (into `main`). A push to `staging` builds and smoke-tests the image, pushes it and deploys staging; a push to `main` runs `release.yaml`, which promotes the staging image to production. The `staging` and `main` rulesets block the merge until `validate` passes. Details: [`.github/workflows/README.md`](.github/workflows/README.md).
5. A change to the `Dockerfile`: `docker build .`, run the image and `bun scripts/smoke.ts` against it (CI repeats this on a push to `staging`, after the merge).
