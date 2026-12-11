# The Playroom api, for Fly.
#
# ── WHY THE WHOLE WORKSPACE IS COPIED ──────────────────────────────────────────────────
#
# The api is not a self-contained bundle and deliberately so. Three things it reads at runtime live
# OUTSIDE `apps/api`, resolved relative to its own source files:
#
#   prompts/room-agent.v1.md   read once and HASHED — `prompt_hash` on every turn is the hash of
#                              this file, and the film's claim rests on it being the real one
#   badges/*.json            loaded at boot; each member's badge hash is the hash of its file
#   adapters.yaml              the only file in the repository that names a provider (§6)
#
# A bundler would inline or drop them and the hashes would stop meaning anything. So the image keeps
# the repository's shape, and `import.meta.url`-relative reads resolve exactly as they do locally.
#
# ── AND WHY IT RUNS UNDER tsx RATHER THAN A BUILD ──────────────────────────────────────
#
# There is no `build` script for the api and never has been: `pnpm dev` is `tsx watch src/index.ts`,
# and `pnpm typecheck` is what proves the types. Inventing a bundling step here, on a deploy with a
# deadline, would mean the deployed artifact is built by a path nothing has ever exercised. Running
# the same entrypoint the tests and the film run is the conservative choice; the cost is tsx in the
# image and a slightly slower boot, paid once.

FROM node:22-slim

# `dumb-init`: Fastify's SIGTERM handling wants a real init to reap it, and a container whose PID 1
# ignores signals takes the full grace period to stop on every deploy.
RUN apt-get update && apt-get install -y --no-install-recommends dumb-init \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production

# pnpm via corepack, pinned by the repo's `packageManager` field.
RUN corepack enable

# Manifests first, so a dependency install is cached across code-only deploys.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/fabric/package.json packages/fabric/
COPY packages/adapters/package.json packages/adapters/
# EVERY WORKSPACE PACKAGE THE API IMPORTS MUST BE LISTED HERE, and seven were not. pnpm only installs
# a package's dependencies if that package's manifest is present when the install runs. These seven
# arrived in August 2026, after this file was last edited, so the install passed without them and
# then `COPY . .` delivered their source with nothing to resolve against: `@playroom/hosts` could
# not find the MCP SDK or zod, `@playroom/receipt` could not find `@playroom/fabric`, and the server
# died on its first import. Nothing warns about this at build time — a new package under packages/
# that the api imports needs a line here or the image boots dead.
COPY packages/hosts/package.json packages/hosts/
COPY packages/egress/package.json packages/egress/
COPY packages/receipt/package.json packages/receipt/
COPY packages/reconcile/package.json packages/reconcile/
COPY packages/screen/package.json packages/screen/
COPY packages/write/package.json packages/write/
COPY packages/x-read/package.json packages/x-read/

# The api's own dependencies plus the workspace packages it imports. NOT `--prod`: `tsx` is a root
# devDependency and it is the entrypoint, so pruning it would remove the thing that starts.
RUN pnpm install --frozen-lockfile --filter @playroom/api... --filter .

# The source, the prompts, the badges and the adapter registry.
COPY . .

# Fastify already reads `process.env.PORT ?? 3001` and binds 0.0.0.0 (apps/api/src/index.ts), so
# nothing about the server changed to be deployable.
ENV PORT=8080
EXPOSE 8080

ENTRYPOINT ["dumb-init", "--"]
# RUN tsx DIRECTLY, not through `pnpm exec`. pnpm 10+ verifies deps before running and, because the
# build above installs a FILTERED subset (the api's graph, not the whole workspace), pnpm sees
# node_modules as out-of-sync at boot and runs `pnpm install` — which OOM-kills node on a 512mb VM
# before the server ever binds. The tsx binary is a root devDependency installed by `--filter .`, so
# it is at /app/node_modules/.bin/tsx; running it is deterministic and never touches the store. The
# workspace imports (@playroom/shared, …) resolve through pnpm's node_modules symlinks from the api's
# own source, and the prompt/badge/adapter reads are import.meta.url-relative, so cwd does not matter.
CMD ["node_modules/.bin/tsx", "apps/api/src/index.ts"]
