# syntax=docker/dockerfile:1

# The Playwright 1.66.0 image ships Node 26.x, matching .nvmrc, and the browsers
# of Playwright 1.66.0, matching the playwright package (checked in the runner
# stage). Fail the build if the image moves to a different Node major so the
# mismatch is deliberate.
FROM mcr.microsoft.com/playwright:v1.66.0-noble AS base

RUN node --version && npm --version && \
  node -e "const major = process.versions.node.split('.')[0]; if (major !== '26') process.exit(1)"

# Development container target. The dev container mounts the checkout and runs
# npm ci itself, so this stage only provides the shared runtime.
FROM base AS dev

FROM base AS deps

WORKDIR /app

# npm runs node-gyp for better-sqlite3 on install, and node-gyp needs Python
# even when a prebuilt binary is used. The Playwright image no longer ships
# Python, so install it with the compiler toolchain in this build-only stage.
RUN apt-get update && \
  apt-get install -y --no-install-recommends build-essential python3 && \
  rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

FROM base AS builder

WORKDIR /app

ENV BLADEVAULT_DOCKER_RUNTIME=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM base AS runner

LABEL org.opencontainers.image.title="BladeVault"
LABEL org.opencontainers.image.description="A sharp, local-first knife collection manager."

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV BLADEVAULT_DATA_DIR=/app/data
ENV BLADEVAULT_DOCKER_RUNTIME=1
# Tell Playwright's interactive scraper to use a virtual display when no real
# X server is available (e.g. inside Docker).
ENV DISPLAY=:99

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Next.js standalone's dependency tracing strips files that Playwright loads
# dynamically at runtime (notably browsers.json). Copy the full package so
# Chromium can launch in the runner image.
COPY --from=builder /app/node_modules/playwright-core ./node_modules/playwright-core

# The image only ships the browsers of its own Playwright version, so the
# `playwright` package in package.json must use the same version as the FROM
# tag above. Launch Chromium once so a mismatch fails the build instead of
# every price check at runtime.
RUN node -e "require('playwright-core').chromium.launch().then((browser) => browser.close()).catch((error) => { console.error('Chromium could not start: the playwright package version must match the Playwright image tag.', error.message); process.exit(1) })"

# xvfb provides a virtual framebuffer so the interactive headed browser can run
# in a container without a real display.
RUN apt-get update && \
  apt-get upgrade -y && \
  apt-get install -y --no-install-recommends xvfb && \
  rm -rf /var/lib/apt/lists/*

# npm is needed only in the build stages; the runtime starts directly with node.
# The Playwright image installs Node from the nodejs.org archive into /usr/local.
# Fail the build if npm is still on the PATH, so a base image that moves Node
# cannot bring npm and its vulnerable bundled packages back unnoticed.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx && \
  if command -v npm || command -v npx; then \
  echo 'npm is still in the runtime image: update the paths removed above.' >&2; \
  exit 1; \
  fi

RUN mkdir -p /app/data
RUN mkdir -p /app/.next/cache/images

EXPOSE 3000

CMD ["sh", "-c", "Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 & node server.js"]
