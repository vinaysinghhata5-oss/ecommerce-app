# ---- deps: production dependencies only, from the lockfile ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts

# ---- runtime: small, non-root, no npm/build tooling needed at runtime ----
FROM node:22-alpine
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
# High, fixed UID matches runAsUser in k8s; no shell login, no write access to app code.
USER 10001:10001
EXPOSE 8080
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
# exec form: node is PID 1 and receives SIGTERM directly (graceful shutdown).
CMD ["node", "src/server.js"]
