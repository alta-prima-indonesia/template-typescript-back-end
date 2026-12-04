# Pin to the local Bun version (bun --version / package.json packageManager); bump together with @types/bun
ARG BUN_VERSION=1.4.4
# Multi-arch index digest of oven/bun:${BUN_VERSION}-slim. Docker pulls by digest and ignores the tag, so a BUN_VERSION
# bump without a new digest keeps the old image: bump both together
ARG BUN_IMAGE_DIGEST=sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4

FROM oven/bun:${BUN_VERSION}-slim@${BUN_IMAGE_DIGEST} AS base

WORKDIR /app

# ───────────── dependencies ─────────────
FROM base AS dependencies

# bunfig.toml: isolated linker, minimumReleaseAge (same install as local)
COPY package.json bun.lock bunfig.toml ./

# globalStore off in the image: its node_modules/.bun/* symlinks point into ~/.bun/install/cache (outside /app),
# which would dangle once the cache mount is detached. With it off, node_modules is self-contained.
# grep fails the build here if the bunfig.toml line changed shape and sed matched nothing
RUN --mount=type=cache,target=/root/.bun/install/cache \
    sed -i 's/^globalStore = true/globalStore = false/' bunfig.toml \
    && grep -q '^globalStore = false' bunfig.toml \
    && bun install --frozen-lockfile

# ───────────── builder ─────────────
FROM dependencies AS builder

COPY tsconfig.json prisma.config.ts ./
COPY prisma ./prisma

# generate never connects; the placeholder only satisfies env('DATABASE_URL') in prisma.config.ts (not persisted)
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build bun run prisma:generate

COPY src ./src

RUN bun run build

# ───────────── runner ─────────────
# dist/server is a `bun build --compile` executable: Bun runtime + app + Prisma client (query compiler wasm) + pg + sourcemap.
# It links only glibc (libc, libm, libpthread, libdl, ld-linux) and embeds BoringSSL, so base-nossl is enough.
# Not scratch: glibc, ld-linux, ca-certificates, /etc/passwd and nsswitch.conf would have to be copied and patched by hand.
# The builder compiles for its own platform, so with buildx each --platform gets a matching binary.
# Pinned to the multi-arch index digest of the :nonroot tag; refresh it to pick up distroless security updates
FROM gcr.io/distroless/base-nossl-debian12:nonroot@sha256:be40c00dfabd86576d92666e87e406714d5618342de1a0c213ad232de255172e AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
# DB_SSL=true verifies the server certificate against Bun's bundled roots. For a private CA (e.g. Amazon RDS), add its
# bundle with ADD --checksum=... --chmod=644 <url> ./ca.pem and set ENV NODE_EXTRA_CA_CERTS=/app/ca.pem

# Root-owned and read-only for the app user: the process cannot rewrite its own code
COPY --from=builder /app/dist/server ./server

# Commit SHA of this build, set by CI (--build-arg APP_VERSION=<sha>); GET /system/info reports it (unset: dev)
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}

# The :nonroot tag already runs as uid 65532; stated again so the image does not depend on the tag
USER nonroot

EXPOSE 3000

# The image has no shell, curl or wget, so the probe is the binary itself: `--healthcheck` requests GET /health (liveness) and
# exits 0 or 1. Liveness, not readiness: a database blip should not take every container out of routing
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 CMD ["/app/server", "--healthcheck"]

ENTRYPOINT ["/app/server"]
