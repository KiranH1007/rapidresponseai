# ---- Builder Stage ----
# This stage builds the frontend application
FROM node:20-alpine AS builder

WORKDIR /app

# Install pnpm
RUN npm install -g pnpm

# Copy dependency definition files
COPY package.json pnpm-lock.yaml ./

# Install all dependencies (including devDependencies for the build)
# Using --frozen-lockfile for reproducible builds
RUN pnpm install --frozen-lockfile

# Copy the rest of the application source code
COPY . .

# Build the frontend (Vite compiles React/TS into static assets in /dist)
# NOTE: No API key is needed at build time. The frontend calls our Express
# backend at /api/*, which holds the key server-side only.
RUN pnpm run build

# ---- Production Stage ----
# This stage creates the final, smaller image
FROM node:20-alpine AS production

WORKDIR /app

# Install pnpm
RUN npm install -g pnpm

# Copy dependency definition files
COPY package.json pnpm-lock.yaml ./

# Install only production dependencies
RUN pnpm install --prod --frozen-lockfile

# Copy built frontend assets and compiled backend from the builder stage
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/backend/dist ./backend/dist

# The GEMINI_API_KEY is provided at RUNTIME, not build time.
# Pass it via: docker run -e GEMINI_API_KEY=your_key ...
# Or via your cloud provider's secret manager (e.g., Cloud Run + Secret Manager).
# It is NEVER baked into the image.

# Run as non-root user for container hardening
USER node

# Expose the port (Express server)
EXPOSE 3000

# Start the Express backend server (which also serves the frontend static files)
CMD ["node", "backend/dist/server.js"]