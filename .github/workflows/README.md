# CI and Release

GitHub Actions builds, tests and releases. Coolify only pulls images from GHCR and never builds.

The template has no servers, so the Coolify deploy steps are commented out in `ci.yaml` (`deploy-staging`) and `release.yaml` (`deploy`). Until they are enabled, a merge only pushes and tags images. Each block is marked `TODO(deploy)` with `BEGIN` and `END` lines; to enable it, see [§5](#5-setup).

## 1. Branch Flow

Every step goes through a pull request.

| Step                           | Pull request                                      | Merge (push)                                                                                |
| :----------------------------- | :------------------------------------------------ | :------------------------------------------------------------------------------------------ |
| working branch → `development` | Nothing runs. Run `bun run check` before you push | Nothing runs                                                                                |
| `development` → `staging`      | `ci.yaml`: gate, `validate`                       | `ci.yaml`: gate, build and smoke-test the image, push to GHCR, deploy staging, tag `:tree-` |
| `staging` → `main`             | `ci.yaml`: gate, `validate`                       | `release.yaml`: promote the staging image (no rebuild), deploy production                   |

The rulesets in [`templates/github-rulesets/`](../../templates/github-rulesets/README.md) block a merge into `staging` or `main` until `validate` passes.

## 2. `ci.yaml`

Runs on a pull request into `staging` or `main`, a push to `staging`, a weekly schedule and a manual dispatch. A pull request builds no image: the image is built once, when the merge into `staging` pushes. A broken image fails that push run, gets no `:tree-` tag and cannot reach `main`; fix it with a new pull request from `development`.

| Job              | Runs on                                | Does                                                                                                                                                                                       |
| :--------------- | :------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`           | PR, push                               | `bun run lint`, then `bun run prisma:init:check` (`0_init` matches the schema)                                                                                                             |
| `typecheck`      | PR, push                               | `bun run typecheck`                                                                                                                                                                        |
| `test`           | PR, push                               | `bun run test` against PostgreSQL 18.3                                                                                                                                                     |
| `build`          | PR, push                               | `bun run build`                                                                                                                                                                            |
| `image`          | Push to `staging`                      | Builds the arm64 image, runs it against a migrated database, waits for `HEALTHCHECK`, runs `scripts/smoke.ts`, checks exit code 0 on `SIGTERM`, then pushes `:sha-<commit>` and `:staging` |
| `validate`       | PR, push                               | The required check. Fails unless `lint`, `typecheck`, `test` and `build` passed and the PR follows the branch flow                                                                         |
| `deploy-staging` | Push to `staging`                      | Deploys `:staging` with `scripts/deploy.ts` (commented out), then tags the image `:tree-<tree>`                                                                                            |
| `prune-images`   | Push to `staging`                      | Deletes old image versions from GHCR                                                                                                                                                       |
| `audit`          | Schedule (Mondays 03:17 UTC), dispatch | `scripts/check-deps.ts`: deprecated direct dependencies and `bun audit`                                                                                                                    |

`validate` rules:

- A PR into `staging` must come from `development`. A PR into `main` must come from `staging`. GitHub cannot restrict a PR's source branch, so this check enforces it at merge time.
- `lint`, `typecheck`, `test` and `build` must succeed.
- It runs with `always()`: a failed or cancelled job fails it instead of skipping it, because GitHub counts a skipped required check as passed.
- Renaming the job blocks every merge until the rulesets are updated.

## 3. `release.yaml`

Runs on a push to `main`, which is the merged `staging` → `main` PR. Nothing is rebuilt: production runs the exact image that staging ran.

| Job       | Does                                                                                                                                         |
| :-------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `promote` | Finds `:tree-<tree>` from the pushed commit's tree hash and tags it `:release-<UTC yyyymmdd-hhmmss>-<sha7>`. Fails when no such image exists |
| `deploy`  | Points `:production` at the same image, then deploys it with `scripts/deploy.ts` (commented out)                                             |

Content reaches production only through staging. A merge commit gets a new SHA but keeps the tree of `staging`, so the tree hash finds the staging image. Content that never ran on staging has no `:tree-` image, and the release fails before `:production` moves.

Releases run one at a time (`concurrency: release`). GitHub keeps one pending run per group and cancels a waiting release when a newer push arrives, so merge into `main` again only after the last release finished.

## 4. Image Tags

All tags live in `ghcr.io/<owner>/<repo>`.

| Tag                                     | Set by                     | Meaning                                                           |
| :-------------------------------------- | :------------------------- | :---------------------------------------------------------------- |
| `:sha-<commit>`                         | `ci.yaml` `image`          | Built from this `staging` commit                                  |
| `:staging`                              | `ci.yaml` `image`          | Current staging image; Coolify staging pulls it                   |
| `:tree-<tree>`                          | `ci.yaml` `deploy-staging` | This content ran on staging; the only tag `release.yaml` promotes |
| `:release-<UTC yyyymmdd-hhmmss>-<sha7>` | `release.yaml` `promote`   | A production release; the rollback handle                         |
| `:production`                           | `release.yaml` `deploy`    | Current production image; Coolify production pulls it             |

`prune-images` keeps the 3 newest versions, the 2 newest `release-` versions, and the versions tagged `:staging` or `:production`. It deletes the rest, because GitHub Free has 500 MB of package storage. If the `:tree-` image of a release was pruned, merge that content through `staging` again.

## 5. Setup

| Where              | Step                                                                                                                                                                                           |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub → Branches  | Create `development` and `staging` from `main`                                                                                                                                                 |
| GitHub → Rulesets  | Import the three files in `templates/github-rulesets/`                                                                                                                                         |
| GitHub → Variables | `STAGING_COOLIFY_URL` (`https://<coolify-domain>`), `STAGING_COOLIFY_APP_UUID` (the application uuid); the same with a `PRODUCTION_` prefix                                                    |
| GitHub → Secrets   | `STAGING_COOLIFY_TOKEN`, `PRODUCTION_COOLIFY_TOKEN`: Coolify API tokens with only the `deploy` and `read` permissions                                                                          |
| GitHub → Packages  | After the first push to `staging`, link the package to the repository and keep it private                                                                                                      |
| Runners            | `image` uses `ubuntu-24.04-arm` for arm64 servers. For x86 servers, use `ubuntu-latest`. Without ARM runners, use `ubuntu-latest` with `docker/setup-qemu-action` and `platforms: linux/arm64` |
| Server             | `docker login ghcr.io` with a token that has only `read:packages`                                                                                                                              |
| Coolify            | A **Docker Image** resource per environment: `ghcr.io/<owner>/<repo>:staging` or `:production`, port 3000, the runtime env from `.env.example`                                                 |
| Coolify            | Leave the dashboard health check off, so the image's `HEALTHCHECK` applies. An HTTP check needs `curl`, which the image does not have                                                          |
| Coolify            | Settings → Advanced: enable **API Access**. Without it, the API answers `403 API is disabled.`                                                                                                 |

To enable a deploy, set that environment's variables and secret, then uncomment the lines between `BEGIN deploy hook` and `END deploy hook` under `TODO(deploy)` in `deploy-staging` (`ci.yaml`) or `deploy` (`release.yaml`). Enable staging before production: until staging deploys, `:tree-` only means the image passed the CI smoke test, not that it ran on a server.

Secrets and variables are repository-level with a `STAGING_` or `PRODUCTION_` prefix, because GitHub Free has no environment protection for private repositories.

## 6. Release

1. Merge `development` → `staging`. CI deploys staging and waits until it is healthy. Check the app on staging.
2. If the release changes the schema, reset the production database by hand: `bun run prisma:reset` with `DATABASE_URL` pointing at it drops every table and applies the new `0_init`. **All data is lost.** `prisma/migrations/` holds only `0_init`, so `prisma:deploy` treats a database that already ran it as up to date and never applies a change.
3. Merge `staging` → `main`. `release.yaml` deploys production at once. There is no approval step: the merge is the release decision.

## 7. Rollback

1. List the releases: `gh api /orgs/<owner>/packages/container/<repo>/versions` (`/users/<owner>/…` for a personal account). Pick a tag that starts with `release-`.
2. Point `:production` at it: `docker buildx imagetools create --prefer-index=false --tag ghcr.io/<owner>/<repo>:production ghcr.io/<owner>/<repo>:release-<previous>`.
3. Redeploy production from Coolify.

The previous release is always kept. For an older one, revert the change on `development` and promote it again.

## 8. Scripts

| Script                     | Used by                    | Does                                                                                                                                  |
| :------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/smoke.ts`         | `image`                    | Checks a running instance: version, liveness, readiness, API key                                                                      |
| `scripts/deploy.ts`        | `deploy-staging`, `deploy` | Queues a Coolify deployment, waits until it finishes, then waits until the application reports `running:healthy` 7 times in a row     |
| `scripts/deploy-health.ts` | `scripts/deploy.ts`        | The health verdict, without I/O: `exited` and `restarting` fail at once; `degraded` and `:unhealthy` fail after 3 reads spanning 60 s |
| `scripts/check-deps.ts`    | `audit`                    | Deprecated direct dependencies and `bun audit`                                                                                        |

`scripts/deploy.ts` talks only to the Coolify API, never to the application, so the back-end needs no public domain.
