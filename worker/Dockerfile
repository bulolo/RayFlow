# ── Stage 1: Build the Go HTTP server ──────────────────────────────────────
FROM --platform=$BUILDPLATFORM golang:1.22-alpine AS builder

WORKDIR /src
COPY go.mod .
COPY main.go .

# Build a static binary (no CGO, works in Alpine/scratch)
ARG TARGETOS
ARG TARGETARCH
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -ldflags="-s -w" -o /app/worker .

# ── Stage 2: Runtime (Docker-in-Docker) ────────────────────────────────────
# docker:dind provides dockerd + docker CLI + buildx plugin
FROM docker:27-dind

# SSH is disabled by default and is only enabled explicitly by the local
# development compose stack for the built-in remote-shell learning examples.
RUN apk upgrade --no-cache \
    && apk add --no-cache bash openssh-server

# Copy the compiled worker binary and entrypoint
COPY --from=builder /app/worker /app/worker
COPY --chmod=755 entrypoint.sh /entrypoint.sh

# Worker HTTP port. Port 22 intentionally remains internal/unpublished.
EXPOSE 8090

# DOCKER_TLS_CERTDIR="" disables TLS for internal DinD (safe inside compose network)
ENV DOCKER_TLS_CERTDIR=""

ENTRYPOINT ["/entrypoint.sh"]
