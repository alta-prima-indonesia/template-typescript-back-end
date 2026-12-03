# Architecture

> How the back-end is built and why it is shaped this way. Rules for writing code live in [`conventions.md`](conventions.md).

## 1. Concept

```text
Trusted caller (BFF, service) ──x-api-key (+ x-client-ip)──► this API (Bun + Hono) ──Prisma (adapter-pg)──► PostgreSQL
```

- **Trusted callers only.** `apiKeyGuard` rejects any request without the shared key, so there is no CORS and no public surface except `/health`, `/health/ready` and, when `NODE_ENV` is explicitly `development` or `test`, `/docs`. A caller that fronts end users forwards their IP in `x-client-ip`; it feeds `rateLimitGuard` and the request log.
- **Documented.** `GET /openapi.json` (behind `apiKeyGuard`) serves an OpenAPI 3.1 document generated from the routes: request schemas from `validate()`, responses and access from `describeApi()`. With `NODE_ENV` explicitly `development` or `test`, `GET /docs` renders it with Scalar.
- **The contract is the type.** `src/schemas/` holds the request and response schemas, their inferred types and the route paths. It imports only `valibot`, so a TypeScript client can copy the folder and validate with the same schemas. `AppType` proves on this side that each route returns its schema type (`tests/unit/app-type.test.ts`). Response schemas describe what actions return; they are checked at compile time, not parsed at runtime.

## 2. Request Lifecycle

Middleware runs in the order `src/app.ts` registers it:

| #   | Step                                                                                                                                         | Where                                   | Result on failure             |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- | :---------------------------- |
| 1   | `requestId()` keeps an incoming `X-Request-Id` (or generates one); `Cache-Control: no-store` is set on every response after `next()`         | `hono/request-id`, `src/app.ts`         | -                             |
| 2   | `trimTrailingSlash`                                                                                                                          | `hono/trailing-slash`                   | 301 to the path without `/`   |
| 3   | `requestLogger` binds `reqId` to `c.var.logger`, then writes one line per request (health at `debug`)                                        | `src/core/logger/request-logger.ts`     | -                             |
| 4   | Injects the Prisma client: `c.set('prisma', prisma)`                                                                                         | `src/app.ts`                            | -                             |
| 5   | `bodyLimit` 1 MB                                                                                                                             | `hono/body-limit`                       | 413 `PayloadTooLargeError`    |
| 6   | `apiKeyGuard` (skips the health paths and, when docs are enabled, `/docs`); after the key check it binds a valid `x-client-ip` as `clientIp` | `src/core/guards/api-key.guard.ts`      | 403                           |
| 7   | Router: `describeApi()` (documentation only), then per-route guards such as `rateLimitGuard`                                                 | `src/core/guards/`                      | 429                           |
| 8   | `validate(target, Schema)` (Valibot through hono-openapi's Standard Schema validator)                                                        | `src/core/http/validator.ts`            | 400 `ValidationError`         |
| 9   | Handler calls one action with `c.get('prisma')`                                                                                              | `src/modules/<m>/<m>.routes.ts`         | -                             |
| 10  | Action runs the business logic and Prisma queries                                                                                            | `src/modules/<m>/actions/<x>.action.ts` | throws an `AppError` subclass |
| 11  | `ok(c, data, message, status?)` (or `okPage()` / `okFile()`) builds the response                                                             | `src/core/http/response.ts`             | -                             |

Any error thrown at any step reaches `app.onError(exceptionFilter)`. An unknown route reaches `app.notFound`, which throws `NotFoundError`. Both produce the same envelope (§4).

Mounted paths:

| Method | Path            | Access | Purpose                                                           |
| :----- | :-------------- | :----- | :---------------------------------------------------------------- |
| GET    | `/health`       | public | Liveness: the process answers; never touches the database         |
| GET    | `/health/ready` | public | Readiness: `SELECT 1` against the database (503 when unreachable) |
| GET    | `/system/info`  | apiKey | Host details and `APP_VERSION`                                    |
| GET    | `/openapi.json` | apiKey | OpenAPI 3.1 document                                              |
| GET    | `/docs`         | public | Scalar API reference; only with `NODE_ENV` development or test    |

Feature modules are mounted under `API_PREFIX` (`/v1`): `/v1/<domain>/<resource>`, singular kebab-case resource, the HTTP method names the action.

## 3. Layers

```text
src/
  index.ts        entry: `--healthcheck` probe (exits 0/1), otherwise loads server.ts
  server.ts       Bun.serve, graceful shutdown (SIGTERM/SIGINT)
  app.ts          composition root: middleware, mounts every router, onError, notFound, AppType
  env.ts          validated env (Valibot), parsed once at import; exits on invalid config
  prisma.ts       PrismaClient singleton (adapter-pg); its query and warn logs go to pino
  core/           infrastructure with no business logic
    errors/       AppError classes, ERROR_CODES, exceptionFilter
    guards/       apiKeyGuard, rateLimitGuard
    http/         status constants, ok() / okPage() / okFile(), validate(), getClientIp(), describeApi() + the /openapi.json and /docs handlers
    logger/       pino logger + getLogger(c), requestLogger
    types/        AppEnv, ApiResponse, PaginationMeta, PrismaTx
  schemas/        API contract; imports only valibot and itself
    <m>/          <m>.schemas.ts, <m>.types.ts, <m>.constants.ts (base path, route paths)
    shared/       api.constants.ts (API_PREFIX), pagination.schemas.ts
  shared/         reusable, module-agnostic: utils/<function-name>.ts
  modules/<m>/    one feature: routes, constants (OpenAPI tag, limits), actions/, utils/
  generated/      Prisma client output (generated, never edited, gitignored)
```

Allowed imports (Biome `noRestrictedImports` enforces each row; see [`conventions.md` §3](conventions.md#3-imports)):

| From                           | May import                                                                                  |
| :----------------------------- | :------------------------------------------------------------------------------------------ |
| `app.ts`                       | everything; it is the only file that imports routers (`@/modules/*/*.routes`)               |
| `modules/<m>/<m>.routes.ts`    | core, shared, schemas, `env`, its own `./actions/*`, its own `<m>.constants.ts`             |
| `modules/<m>/**` (other files) | core, shared, schemas, `env`, `generated`. Never another module's actions, never `@/prisma` |
| `shared/`                      | core, schemas, `env`, `generated`, packages                                                 |
| `core/`                        | `env`, `generated`, packages, other core files. Never schemas                               |
| `schemas/`                     | `valibot` and other schemas files only                                                      |

Only `core/` imports `hono/http-exception`, `@hono/standard-validator`, `hono-openapi` and `@scalar/hono-api-reference`. Everything else uses the core wrappers.

## 4. Response Envelope and Error Mapping

Every response, success or error, has the shape `ApiResponse<T>` (`src/core/types/app.types.ts`):

```ts
{ code: null | string, data: T | null, error: null | string | string[] | { errors: string[], name: PropertyKey[] }[], message: string | null, meta: null | { page, pageSize, total, totalPages }, statusCode: number }
```

- `code` is `null` on success and a stable machine-readable value on error. Clients branch on `code`, never on `message`.
- `meta` is set only by paginated list endpoints (`okPage`); `data` is then the list.
- A file download (`okFile`) is the one success without the envelope: the body is the file, with `Content-Type` and an RFC 6266 `Content-Disposition`. Its errors still use the envelope.

`exceptionFilter` (`src/core/errors/exception.filter.ts`) maps errors as follows:

| Thrown                                               | Status     | `code`                           | `error`                                                 | `message`                          |
| :--------------------------------------------------- | :--------- | :------------------------------- | :------------------------------------------------------ | :--------------------------------- |
| `AppError` subclass (`src/core/errors/app-error.ts`) | its status | its code                         | `details` (default `[msg]`)                             | `msg`                              |
| Prisma P2002 (unique)                                | 409        | `DUPLICATE_VALUE`                | ``[`Field [<field>] must be unique`]``                  | `Unique constraint violation`      |
| Prisma P2003 (foreign key)                           | 422        | `REFERENCE_NOT_FOUND`            | `[{ errors, name: [<field>] }]` when the field is known | `Referenced record does not exist` |
| Prisma P2025 (not found)                             | 404        | `NOT_FOUND`                      | `['Record not found']`                                  | `Record not found`                 |
| Hono `HTTPException` (for example malformed JSON)    | its status | per status, else `HTTP_<status>` | `[msg]`                                                 | `msg`                              |
| Anything else                                        | 500        | `INTERNAL_ERROR`                 | `['Internal server error']`                             | `Internal server error`            |

| Class                                                                                                                      | Status | `code`                               |
| :------------------------------------------------------------------------------------------------------------------------- | :----- | :----------------------------------- |
| `ValidationError` (also thrown by `validate()`, with `[{ errors, name: path }]` per issue and message `Validation failed`) | 400    | `VALIDATION_ERROR`                   |
| `UnauthorizedError`                                                                                                        | 401    | `UNAUTHORIZED`                       |
| `ForbiddenError`                                                                                                           | 403    | `FORBIDDEN`                          |
| `NotFoundError`                                                                                                            | 404    | `NOT_FOUND`                          |
| `ConflictError`                                                                                                            | 409    | `DUPLICATE_VALUE`                    |
| `PayloadTooLargeError`                                                                                                     | 413    | `PAYLOAD_TOO_LARGE`                  |
| `BusinessRuleError(ruleId, msg)`                                                                                           | 422    | the rule ID, for example `BR-ORD-01` |
| `ReferenceNotFoundError(field)`                                                                                            | 422    | `REFERENCE_NOT_FOUND`                |
| `TooManyRequestsError` (thrown by `rateLimitGuard`, which sets `Retry-After`)                                              | 429    | `TOO_MANY_REQUESTS`                  |
| `ServiceUnavailableError`                                                                                                  | 503    | `SERVICE_UNAVAILABLE`                |

Logging: a 5xx is logged once at `error`, with the request ID and the original error (and its `cause`). An `AppError` with `event` is logged at `warn` (security events). Other 4xx errors appear only in the request line. The body never echoes internal messages.

## 5. Data Model

- Prisma 7 with the `prisma-client` generator (output `src/generated/prisma`, Bun runtime) and `@prisma/adapter-pg`. The query compiler is WASM; there is no Rust engine.
- Multi-file schema: `prisma/schema.prisma` (generator, datasource, conventions) plus one file per model in `prisma/`; `prisma.config.ts` points the CLI at the folder and at `prisma/migrations`.
- IDs are `uuid(7)` (time-ordered, so `orderBy: { id: 'desc' }` lists newest first). Timestamps are `Timestamptz(3)`.
- Migrations are created with `bun run prisma:migrate --name <change>` and applied with `bun run prisma:deploy` before the image that needs them starts.
- There is one `PrismaClient` per process (`src/prisma.ts`), reused across `bun --hot` reloads and injected into every request.

## 6. Configuration

- `src/env.ts` parses `Bun.env` with `EnvSchema` on first import and exits the process with a readable list of issues when config is invalid. App code imports `env`.
- The Prisma CLI (`prisma.config.ts`) reads raw `Bun.env` strings and loads `.env` itself when present.
- `DB_SSL` switches TLS (with certificate verification) for the database and must be `true` in production; TLS parameters inside `DATABASE_URL` are rejected so they cannot override it. For a private CA, set `NODE_EXTRA_CA_CERTS`.
- `APP_VERSION` (default `dev`) is the build identity reported by `GET /system/info`. The `Dockerfile` bakes it in from the `APP_VERSION` build argument (CI passes the commit SHA).
- `.env` is for local development, `.env.test` is layered on top under `bun test`, and production injects variables at runtime.
- Logs (`src/core/logger/logger.ts`): pino, one JSON object per line on stdout. `LOG_LEVEL` overrides the default (`debug` in development, `info` in production, `silent` in test). Secrets are redacted by key. `bun run dev` pipes the output through `pino-pretty`.

## 7. Build and Deploy

- `bun run build` compiles `src/index.ts` into the standalone executable `dist/server` (`bun build --compile`): Bun runtime, Hono, Prisma client, WASM query compiler, pg and the sourcemap in one file. It needs no `node_modules`.
  - `--format=esm`: `--bytecode` defaults to CJS, which rejects top-level `await`.
  - `--bytecode`: precompiled JavaScriptCore bytecode for faster startup.
  - `--no-compile-autoload-bunfig`: `bunfig.toml` is install and test config only.
  - The binary targets the platform it is built on. Build inside Docker (or pass `--target=bun-linux-<arch>`) for Linux.
- `Dockerfile` stages (base images pinned by their multi-arch index digest; bump `BUN_VERSION` and `BUN_IMAGE_DIGEST` together):
  - `dependencies`: frozen install, with `globalStore` off so `node_modules` is self-contained.
  - `builder`: copies `prisma/`, runs `prisma generate` (placeholder `DATABASE_URL`, never connects) and `build`.
  - `runner`: `gcr.io/distroless/base-nossl-debian12:nonroot` with only `/app/server` and `USER nonroot`. `HEALTHCHECK` runs `/app/server --healthcheck` (no shell or curl in the image): it requests `GET /health` (liveness) and exits 0 or 1. Not readiness: a database blip must not take the container out of routing.
- `compose.yaml`: `db` (PostgreSQL, databases `app` and `app_test`) for local development; the `app` profile builds and runs the image against it (`docker compose --profile app up --build`).
- `.github/workflows/ci.yaml`: the gate (`bun run check` against a PostgreSQL service) on pull requests and pushes, then an image job that builds the image, migrates a throwaway database, waits for the `HEALTHCHECK`, runs `scripts/smoke.ts` and checks a clean exit on `SIGTERM`. Weekly: `scripts/check-deps.ts` and lint. Publishing and deployment are left to each project.
- Shutdown on `SIGTERM`/`SIGINT`: stop accepting connections, drain in-flight requests (connections still open after 8 s are force-closed; at 9.5 s the process exits regardless, under Docker's 10 s stop grace period), then disconnect Prisma.

## 8. Test Model

| Layer       | Location                                  | Scope                                                                                       | Database                                            |
| :---------- | :---------------------------------------- | :------------------------------------------------------------------------------------------ | :-------------------------------------------------- |
| Integration | `tests/integration/<m>-<feature>.test.ts` | Through HTTP with `app.request()` via the `request()` helper                                | Real PostgreSQL test DB, truncated before each test |
| Unit        | `tests/unit/<subject>.test.ts`            | Pure functions, schemas, the filter, guards, routers with a fake client, the route contract | None                                                |
| Library     | `tests/library/<package>.test.ts`         | Dependency behavior the code relies on, so an upgrade that changes it fails                 | Test DB where the library talks to PostgreSQL       |

`tests/setup.ts` is preloaded by `bunfig.toml`. It refuses to run unless `NODE_ENV=test` and the database name contains `test`, then applies the migrations with `migrate deploy`.
