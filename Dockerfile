FROM oven/bun:1.4.2-alpine AS build

WORKDIR /app

COPY package.json bun.lock prisma.config.ts ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile


FROM oven/bun:1.4.2-alpine AS prod-deps

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts


FROM oven/bun:1.4.2-alpine

WORKDIR /app

ENV NODE_ENV=production

RUN apk upgrade --no-cache

COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY --from=build /app/src/generated ./src/generated

USER bun

EXPOSE 3000

CMD ["bun", "src/index.ts"]
