FROM oven/bun:1.5.0-alpine AS deps

WORKDIR /app

COPY package.json bun.lock prisma.config.ts ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile --production \
    # typescript arrive comme peer optionnel de prisma, inutile au runtime (binaire Go de TS 7 signalé par trivy)
    && rm -rf node_modules/typescript node_modules/@typescript


FROM oven/bun:1.5.0-alpine AS runtime

WORKDIR /app

ARG SENTRY_RELEASE
ENV NODE_ENV=production
ENV SENTRY_RELEASE=$SENTRY_RELEASE

RUN apk upgrade --no-cache && apk add --no-cache ffmpeg

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/src/generated ./src/generated
COPY package.json tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
COPY scripts/entrypoint.ts scripts/sounds-import.ts scripts/set-role.ts ./scripts/
COPY src ./src

USER bun

EXPOSE 3000

ENTRYPOINT ["bun", "scripts/entrypoint.ts"]
CMD ["start"]
