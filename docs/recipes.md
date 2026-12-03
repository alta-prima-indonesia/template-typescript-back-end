# Recipes

> Checklists for common changes. Each one ends with `bun run check`. The patterns referenced here are defined in [`conventions.md`](conventions.md). Examples use a hypothetical `product` module.

## 1. Add an Endpoint

Example: `GET /v1/catalog/product/:id` in the `product` module.

1. **Path.** Add `DETAIL: '/:id'` to `PRODUCT_ROUTES` in `src/schemas/product/product.constants.ts` (the method names the action, not the path).
2. **Schemas.** In `src/schemas/product/product.schemas.ts`:
   - `// Request`: `GetProductParamsSchema = vObject({ id: ProductSchema.entries.id })`
   - `// Response`: `GetProductResponseSchema`
3. **Types.** Add `GetProductParamsType` and `GetProductResponseType` to `src/schemas/product/product.types.ts`.
4. **Action.** Create `src/modules/product/actions/get-product.action.ts` from the [action template](conventions.md#44-actionsxactionts). Use `prisma: PrismaTx`, an explicit `select`, and `throw new NotFoundError(...)` when the record is missing.
5. **Route.** Chain it onto `productRoutes`:

   ```ts
   .get(
   	PRODUCT_ROUTES.DETAIL,
   	describeApi({
   		access: 'apiKey',
   		data: GetProductResponseSchema,
   		errors: [
   			BAD_REQUEST_STATUS,
   			NOT_FOUND_STATUS,
   		],
   		summary: 'Get a product by ID',
   		tag: PRODUCT_TAG,
   	}),
   	validate('param', GetProductParamsSchema),
   	async (c) => {
   		const data = await getProduct(c.get('prisma'), c.req.valid('param'))

   		return ok(c, data, 'Product retrieved successfully')
   	},
   )
   ```
6. **Tests.**
   - Add an integration test to `tests/integration/product-<feature>.test.ts`, covering at least the success case, 403 without the API key, 400 on bad input and 404, asserting `code` on each error.
   - Add an `expectTypeOf` line to `tests/unit/app-type.test.ts`.
   - Add the path to the `/openapi.json` test in `tests/integration/system.test.ts`.
7. **Docs.** Update the route table in [`architecture.md` §2](architecture.md#2-request-lifecycle) if the endpoint is part of the template itself.

Changing the path or shape of an existing endpoint breaks clients: ask first.

## 2. Add a Module

1. Create the contract in `src/schemas/<m>/`:
   - `<m>.constants.ts` (`<M>_BASE_PATH` = `/<domain>/<resource>`, singular kebab-case, `<M>_ROUTES`)
   - `<m>.schemas.ts`
   - `<m>.types.ts`

   and the module in `src/modules/<m>/`:
   - `<m>.constants.ts` (`<M>_TAG`)
   - `<m>.routes.ts`
   - `actions/`
2. Export `<m>Routes` from `<m>.routes.ts` as one chained `new Hono<AppEnv>().basePath(<M>_BASE_PATH)…`.
3. Mount it in `src/app.ts` with `.route(API_PREFIX, <m>Routes)`, in the existing chain.
4. Add endpoints with recipe 1.

No Biome change is needed: the overrides match `src/modules/*/…` and `src/schemas/*/…` by glob.

## 3. Add a Prisma Model and Migration

1. Create `prisma/<model-kebab>.prisma`, following the conventions in the `prisma/schema.prisma` header:

   ```prisma
   model Product {
     id        String   @id @default(uuid(7)) @db.Uuid
     name      String   @db.VarChar(100)
     createdAt DateTime @default(now()) @db.Timestamptz(3)
     updatedAt DateTime @updatedAt @db.Timestamptz(3)

     @@unique([name])
   }
   ```
2. Put any new enum in `prisma/enums.prisma`.
3. Run `bunx prisma format` and `bunx prisma validate`.
4. Create the migration without applying it, then review the SQL in `prisma/migrations/<timestamp>_<change>/migration.sql`:

   ```bash
   bun run prisma:migrate --create-only --name <change>
   ```

   **If Prisma reports drift or asks to reset the database, stop and ask the user.** Never pass a reset or force flag.
5. Apply it with `bun run prisma:deploy`, then `bun run prisma:generate`.
6. Commit the schema file and the migration folder together with the code that needs them.
7. No test-helper change is needed: `resetDb()` truncates every `Prisma.ModelName`, and `tests/setup.ts` applies the migration to the test database.

## 4. Add an Error Class

Most failures fit an existing class ([architecture §4](architecture.md#4-response-envelope-and-error-mapping)). A broken business rule is `BusinessRuleError` with its rule ID, not a new class. For a new status:

1. Add `export const <NAME>_STATUS = <code> as const` to `src/core/http/status.ts`, keeping numeric order.
2. Add its code to `ERROR_CODES` in `src/core/errors/error-codes.ts`.
3. In `src/core/errors/app-error.ts`, add `typeof <NAME>_STATUS` to `AppErrorStatus` and a `<Name>Error extends AppError` class following the others.
4. Add the code to `CODE_BY_STATUS` in `exception.filter.ts` if Hono itself can raise that status.
5. Add a case to `tests/unit/exception-filter.test.ts`.

## 5. Add an Environment Variable

1. Add the key to `EnvSchema` in `src/env.ts` (coerce numbers, default only when a safe default exists).
2. Document it in `.env.example`, under its section, with a one-line English comment.
3. Add it to `.env.test.example` if tests need a different value, and to the CI `env` in `.github/workflows/ci.yaml` if it is required.
4. Read it as `env.<KEY>` from `@/env`.

## 6. Add a Test

- **Integration test.**
  1. Create `tests/integration/<m>-<feature>.test.ts` with `beforeEach(resetDb)` when it writes.
  2. Create data through the API or with small factories added to `tests/helpers.ts`.
  3. Call `request(method, path, { body, headers, apiKey })`.
  4. Assert `status` and `body`; for the success case also `checkContract()` against the response schema.
- **Unit test.** Create `tests/unit/<subject>.test.ts` with no database. To test a router or an error path, build a small `new Hono<AppEnv>()` that sets a fake `prisma` in context and registers `onError(exceptionFilter)`. See `tests/unit/get-readiness.test.ts` and `tests/unit/rate-limit-guard.test.ts`.
- **Library test.** When code depends on, or works around, a behavior of a dependency that its types do not guarantee, pin it in `tests/library/<package>.test.ts` and name the code that relies on it in the test title. A failure after `deps:upgrade` means that code must change.
- Logs are silent under `bun test`. To assert one, `spyOn(logger, 'error')` (root logger from `@/core/logger/logger`) and restore it in `afterEach`.

## 7. Share Logic Between Actions

1. Name the function, then derive the file: `buildSlug` → `build-slug.ts`.
2. Module-agnostic: create `src/shared/utils/<function-name>.ts`. Used by one module only: create `src/modules/<m>/utils/<function-name>.ts`.
3. Export only that function (template: [conventions §4.5](conventions.md#45-utilsfunction-namets)). Import it with `@/shared/utils/<function-name>` or `@/modules/<m>/utils/<function-name>`.
4. Add `tests/unit/<function-name>.test.ts`.
5. A reusable schema goes in `src/schemas/shared/<name>.schemas.ts` instead.

Actions never import each other; extract the shared part into a util.

## 8. Start a Project From This Template

1. Rename the project: `name` in `package.json`, `name` in `compose.yaml`, `API_TITLE` in `src/core/http/openapi.ts`, the heading in `README.md`.
2. Set up locally ([AGENTS.md §2](../AGENTS.md#2-setup-fresh-clone)) and run `bun run check`.
3. Add the first model and migration (recipe 3), then the first module (recipe 2).
4. Add a smoke check per module to `scripts/smoke.ts` that goes through Prisma, so CI proves the compiled binary reaches the database.
5. Add publishing and deployment to `.github/workflows/ci.yaml` (push the smoke-tested image to a registry, deploy, run migrations first).
6. Adjust `.agent/profile.yml` (`deploy`, `autonomy`, `depends_on`) when agents work on the project.
