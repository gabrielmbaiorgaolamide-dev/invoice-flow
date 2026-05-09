# syntax=docker/dockerfile:1.7

# ---------- builder ----------
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY prisma ./prisma
COPY src ./src

RUN npx prisma generate
RUN npm run build

# ---------- runtime ----------
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Bring node_modules from the builder so the Prisma engine binary, generated
# client and the `prisma` CLI (used by `prisma migrate deploy` at startup) are
# all present without a second install step.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./

EXPOSE 3000

# Apply pending migrations and then start the server. Migration failures abort
# the container so an inconsistent schema can never silently serve traffic.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
