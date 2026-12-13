# ==============================================================================
# LTTMS V1 — Production Backend Dockerfile
# Multi-stage, non-root, minimal attack surface, graceful signal handling
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Production Dependencies
# ------------------------------------------------------------------------------
FROM node:20-alpine AS dependencies

WORKDIR /app

# Copy dependency manifests and Prisma schema
COPY package.json package-lock.json ./
COPY prisma/ ./prisma/

# Install only production dependencies deterministically and generate Prisma Client
RUN npm ci --omit=dev --ignore-scripts && npx prisma@6.0.1 generate && npm cache clean --force

# ------------------------------------------------------------------------------
# Stage 2: Production Runtime
# ------------------------------------------------------------------------------
FROM node:20-alpine AS runner

# Install tini for proper PID 1 signal forwarding and curl for container health probes
RUN apk add --no-cache tini curl

WORKDIR /app

# Enforce production defaults
ENV NODE_ENV=production \
    PORT=5000

# Create public uploads directory and grant ownership to the unprivileged node user
RUN mkdir -p /app/uploads/public && chown -R node:node /app

# Copy production node_modules from dependencies stage
COPY --chown=node:node --from=dependencies /app/node_modules ./node_modules

# Copy application source code & Prisma schema
COPY --chown=node:node package.json ./
COPY --chown=node:node prisma/ ./prisma/
COPY --chown=node:node src/ ./src/

# Run as non-root user for container security
USER node

# Expose backend service port
EXPOSE 5000

# Container health probe checking internal liveness
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:5000/api/v1/health || exit 1

# Use tini to ensure SIGTERM / SIGINT signals are forwarded for graceful shutdown
ENTRYPOINT ["/sbin/tini", "--"]

# Start the modular monolith server
CMD ["node", "src/server.js"]
