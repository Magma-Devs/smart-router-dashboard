# pnpm comes from its official image, pinned by digest, for the runner's
# architecture like the build stage that copies it. Its version matches
# `packageManager` in package.json; Dependabot moves this line, so move the
# pin with it.
FROM --platform=$BUILDPLATFORM ghcr.io/pnpm/pnpm:12.30.1-alpine@sha256:1443aab87df6cdd11036df204751e92238a136d08a82869b4dd27d5d4c675c13 AS pnpm

# The build stage runs on the runner's own architecture whatever the image
# targets: its output is plain JS and the web loads no native module at
# runtime, so BuildKit runs it once for linux/amd64,linux/arm64.
FROM --platform=$BUILDPLATFORM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS builder
# pnpm's native binary and the node-gyp it uses for native builds. A pnpm
# that is not the one `packageManager` pins fails the build rather than
# downloading the pinned one.
COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN for bin in pnpm pn pnpx pnx; do ln -s "/opt/pnpm/$bin" "/usr/local/bin/$bin"; done
ENV pnpm_config_pm_on_fail=error
WORKDIR /app

# NEXT_PUBLIC_* are baked at build time into the client bundle. The browser
# reaches the API directly, so this must be the public URL of the api.
ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_LOCAL_MODE=false

# Lockfile and manifests first, sources after: a code-only commit reuses the
# install layer. (`pnpm fetch` would pull every lockfile package into the
# store, the other apps' included.)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY apps/console/package.json apps/console/
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared/ packages/shared/
COPY apps/web/ apps/web/
COPY apps/console/ apps/console/

ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_LOCAL_MODE=$NEXT_PUBLIC_LOCAL_MODE
RUN pnpm --filter @sr/shared build && \
    pnpm --filter @sr/web build && \
    pnpm --filter @sr/console-web build

# Next traces sharp into the standalone output for the build host's
# architecture only, and `images.unoptimized` means nothing ever loads it,
# so neither image carries it.
# The console (apps/console, docs/CONSOLE.md) is laid into the same tree: the
# two share their packages, so it adds its own pages and little else. A
# container runs one of them.
RUN tar -C apps/console/.next/standalone -cf - . | tar -C apps/web/.next/standalone -xf - && \
    cp -r apps/console/.next/static apps/web/.next/standalone/apps/console/.next/static && \
    cp -r apps/web/public apps/web/.next/standalone/apps/console/public && \
    cd apps/web/.next/standalone/node_modules/.pnpm && \
    rm -rf sharp@* @img+* node_modules/sharp node_modules/@img next@*/node_modules/sharp

# Runtime stage, built once per target architecture. Keep it free of RUN:
# the CI builder has no QEMU, so a RUN here fails on arm64 with "exec format
# error". COPY, ENV, USER and CMD need no emulation.
# Runtime package preparation runs on the builder, while apk writes the
# target architecture's root without executing its scripts. Final stages stay
# free of RUN and need no QEMU. Only the Node binary/entrypoint cross from the
# Node image: its unused npm dependency tree never enters production.
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime-node
FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS runtime-alpine
FROM --platform=$BUILDPLATFORM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS runtime-files
ARG TARGETARCH
COPY --from=runtime-alpine / /runtime/
RUN case "$TARGETARCH" in amd64) apk_arch=x86_64 ;; arm64) apk_arch=aarch64 ;; *) exit 1 ;; esac && \
    apk --root /runtime --arch "$apk_arch" --no-scripts add --no-cache \
      libgcc=15.2.0-r9 libstdc++=15.2.0-r9 libatomic=15.2.0-r9 zlib=1.4-r0 \
      busybox=1.38.0-r13 busybox-binsh=1.38.0-r13 ssl_client=1.38.0-r13 \
      libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 && \
    mkdir -p /runtime/home/node && chown 1000:1000 /runtime/home/node

FROM scratch AS runtime-base
COPY --from=runtime-files /runtime/ /
COPY --from=runtime-node /usr/local/bin/node /usr/local/bin/node
COPY --from=runtime-node /usr/local/bin/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY --from=runtime-node /etc/passwd /etc/group /etc/
ENTRYPOINT ["docker-entrypoint.sh"]
FROM runtime-base
WORKDIR /app

COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static apps/web/.next/static
COPY --from=builder /app/apps/web/public apps/web/public

ENV NODE_ENV=production
ENV PORT=3000
# Next standalone server.js defaults to HOSTNAME=localhost, which resolves to
# ::1 (IPv6) in this image — so the IPv4 healthcheck below (127.0.0.1) gets
# "connection refused" and the container reports unhealthy even while serving
# fine on the published port. Bind all interfaces so both paths work.
ENV HOSTNAME=0.0.0.0
USER node
EXPOSE 3000
# /api/config always answers 200 regardless of AUTH_MODE (with auth enabled,
# /metrics 307s to /login, which busybox wget handles inconsistently).
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/config || exit 1
# The console instead: `node apps/console/server.js`.
CMD ["node", "apps/web/server.js"]
