# template-typescript-back-end

Blank back-end API template: **Bun**, **Hono**, **TypeScript**, **Prisma 7** (PostgreSQL), **Valibot**, **Biome** and **Docker**. Core infrastructure only, no business logic.

What is included:

- Hono app with request ID, no-store caching, request logging (pino), 1 MB body limit and a shared `x-api-key` guard.
- One response envelope `{ code, data, error, message, meta, statusCode }` for every success and error, with `AppError` classes mapped by a single exception filter (Prisma errors included).
- Valibot request validation and response contract in `src/schemas/`, a type-level route contract test on `AppType`, OpenAPI 3.1 at `/openapi.json` and a Scalar reference at `/docs` (development and test only).
- Prisma 7 client (`prisma-client` generator, `@prisma/adapter-pg`, Bun runtime) with a multi-file schema in `prisma/`.
- Auth under `/v1/auth`: login, refresh, verify, userdata, change-password and logout. Short-lived JWT access tokens bound to a database session, rotated refresh tokens with reuse detection, `jwtGuard()` for protected routes and a rate limit on failed logins (`Credential`, `Session` and `RefreshToken` models).
- `GET /health` (liveness), `GET /health/ready` (database readiness), `GET /system/info`, plus a per-route `rateLimitGuard`.
- Strict Biome rules that enforce the layer boundaries, and a Bun test suite (unit + integration against a real test database).
- A standalone `bun build --compile` binary in a distroless, non-root Docker image with a built-in healthcheck; `compose.yaml` for local PostgreSQL; GitHub Actions on the working branch → `development` → `staging` → `main` flow: lint, typecheck, test and build behind one required `validate` check on pull requests; a merge into `staging` builds, smoke-tests and deploys the image to staging, and a merge into `main` promotes that same image to production through Coolify (nothing runs on `development`).

## Quick Start

```bash
bun install
```

```bash
cp .env.example .env && cp .env.test.example .env.test
```

Set `API_KEY` and `AUTH_ACCESS_TOKEN_SECRET` in `.env` (`openssl rand -hex 32` each), then:

```bash
bun run db:up
```

```bash
bun run prisma:generate && bun run prisma:deploy && bun run prisma:deploy:test
```

```bash
bun run check
```

```bash
bun run dev
```

Open `http://localhost:3000/docs`.

## Docs

[`AGENTS.md`](AGENTS.md): setup, commands, golden rules, where things go, recipes.

[`.github/workflows/`](.github/workflows/README.md): CI, staging deploy, production release, setup and rollback.

[`templates/github-rulesets/`](templates/github-rulesets/README.md): branch rulesets to import into a new repository.
