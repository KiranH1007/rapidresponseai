# ---- Builder Stage ----
# Compiles the React/Vite frontend (dist/) and strict TypeScript Express backend (backend/dist/)
FROM node:20-alpine AS builder

WORKDIR /app

# Pin pnpm v9 via Node's built-in Corepack to match CI and prevent non-deterministic CLI drift
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@9 --activate

# Copy dependency manifests first to preserve Docker layer caching across source-only edits
COPY package.json pnpm-lock.yaml ./

# Install all dependencies (including devDependencies needed by Vite and tsc)
RUN pnpm install --frozen-lockfile

# Copy workspace source filtered by .dockerignore
COPY . .

# Build frontend (dist/) and backend (backend/dist/); GEMINI_API_KEY is runtime-only
RUN pnpm run build

# ---- Production Stage ----
# Minimal non-root runtime image shipped to Cloud Run
FROM node:20-alpine AS production

WORKDIR /app

# Enable production mode for Express & Pino structured JSON logging; default PORT to Cloud Run's 8080
ENV NODE_ENV=production \
    PORT=8080 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# Copy dependency manifests and install production-only packages, then prune package caches
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && corepack prepare pnpm@9 --activate && \
    pnpm install --prod --frozen-lockfile && \
    pnpm store prune && \
    rm -rf /root/.cache /tmp/*

# Copy built SPA assets and compiled backend owned by the non-root node user
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/backend/dist ./backend/dist

# Secrets (GEMINI_API_KEY) are injected at runtime via Cloud Run / Secret Manager, never baked in

# Drop root privileges before running the application process
USER node

# Document Cloud Run's default container port (runtime PORT env var always takes precedence)
EXPOSE 8080

# Lightweight Node health probe for local Docker/Compose; Cloud Run uses HTTP probes on /api/health
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# Exec-form PID 1 ensures SIGTERM reaches Node directly for graceful shutdown
CMD ["node", "backend/dist/server.js"]
