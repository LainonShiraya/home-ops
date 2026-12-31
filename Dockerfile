FROM node:24-alpine AS frontend-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_API_URL=/api
ARG VITE_ALLOWED_REDIRECT_ORIGINS=
ARG VITE_USE_MOCK_API=false
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY \
    VITE_API_URL=$VITE_API_URL \
    VITE_ALLOWED_REDIRECT_ORIGINS=$VITE_ALLOWED_REDIRECT_ORIGINS \
    VITE_USE_MOCK_API=$VITE_USE_MOCK_API
RUN test -n "$VITE_CLERK_PUBLISHABLE_KEY" \
    && test "$VITE_USE_MOCK_API" = "false" \
    && npm run build

FROM node:24-alpine AS backend-build
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm ci --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=frontend-build --chown=node:node /app/dist ./dist
COPY --from=backend-build --chown=node:node /app/backend/dist ./backend/dist
COPY --from=backend-build --chown=node:node /app/backend/node_modules ./backend/node_modules
COPY --from=backend-build --chown=node:node /app/backend/package.json ./backend/package.json
COPY --from=backend-build --chown=node:node /app/backend/package-lock.json ./backend/package-lock.json
COPY --from=backend-build --chown=node:node /app/backend/prisma.config.ts ./backend/prisma.config.ts
COPY --from=backend-build --chown=node:node /app/backend/migrations-v8 ./backend/migrations-v8
COPY --from=backend-build --chown=node:node /app/backend/src/prisma ./backend/src/prisma
WORKDIR /app/backend
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/health" || exit 1
CMD ["node", "dist/main.js"]
