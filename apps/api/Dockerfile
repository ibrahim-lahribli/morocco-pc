# morocco-pc API image.
#
# BUILD CONTEXT IS THE REPOSITORY ROOT, not apps/api:
#
#   docker build -f apps/api/Dockerfile -t morocco-pc-api .
#
# Step 6b moved the API onto its own manifest. apps/api/package.json declares
# @morocco-pc/{recommendation-core,recommendation-runtime,database-guard} as
# file: dependencies, and every import of the engine is a PACKAGE SPECIFIER (see
# apps/api/src/engine.js). That makes this the RFC 13.4 two-stage layout, whose
# point is what the image is NOT:
#
#   * the install happens in /app/apps/api, from apps/api/package-lock.json. The
#     root lockfile and the root node_modules are not part of the image;
#   * npm links the three packages into apps/api/node_modules/@morocco-pc/*.
#     Those links are RELATIVE (../../packages/<name> from /app/apps/api), so the
#     package directories must exist at the same relative path in both stages.
#     The deps stage puts their manifests at /app/packages/<name>; the final
#     stage copies that whole /app tree and then the sources;
#   * nothing from the repository root is needed at runtime: there is no
#     /app/src. The packages have zero third-party requires (enforced by
#     `npm run lint:boundaries`: core-no-third-party, runtime-no-pg), so pg,
#     dotenv and fastify resolve from /app/apps/api/node_modules while the engine
#     resolves inside /app/packages.
#
# The API_ALLOW_SHARED guard still decides whether the server may start at all,
# which is why no connection string is baked in here.
#
# Line endings: kept LF deliberately. A CRLF Dockerfile can break a RUN line
# continuation, so this file uses none - every instruction is a single line and
# safe either way. (The checkout normalizes text files per core.autocrlf, so the
# blob is LF and a Windows working copy may materialise CRLF.)
FROM node:22-alpine AS deps

WORKDIR /app

# Manifests first, so the install layer invalidates on a dependency change and
# nothing else. The file: dependencies resolve because each package DIRECTORY
# exists at the path apps/api/package-lock.json records (../../packages/<name>
# from /app/apps/api) with a package.json inside. No src is needed to install.
COPY apps/api/package.json apps/api/package-lock.json ./apps/api/
COPY packages/database-guard/package.json ./packages/database-guard/package.json
COPY packages/recommendation-core/package.json ./packages/recommendation-core/package.json
COPY packages/recommendation-runtime/package.json ./packages/recommendation-runtime/package.json

# --omit=dev drops pino-pretty (a devDependency); server.js feature-detects it
# and falls back to JSON logs, so the image never depends on a dev package.
RUN cd apps/api && npm ci --omit=dev

FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# The install, the three package manifests and npm's relative symlinks as ONE
# tree, so node_modules/@morocco-pc/<name> -> ../../packages/<name> still points
# at a package. COPY preserves symlinks; it does not dereference them.
COPY --from=deps /app /app

# Application code and package sources. test/ and docs/ stay out: they are
# repository tooling, not runtime.
COPY apps/api/src ./apps/api/src
COPY packages/database-guard/src ./packages/database-guard/src
COPY packages/recommendation-core/src ./packages/recommendation-core/src
COPY packages/recommendation-runtime/src ./packages/recommendation-runtime/src

# node:22-alpine ships an unprivileged node user; never run as root.
USER node

EXPOSE 3000

CMD ["node", "apps/api/src/server.js"]
