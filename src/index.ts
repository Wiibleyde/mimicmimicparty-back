import "./infra/telemetry";
import "./infra/sentry";
import { app } from "./http/app";
import { prisma } from "./infra/prisma";
import { storage } from "./infra/storage";
import { shutdownTelemetry } from "./infra/telemetry";
import { env } from "./lib/env";
import { logger } from "./lib/logger";
import { websocketHandler } from "./ws/handler";

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (err) => {
    logger.fatal({ err }, "Uncaught error");
    process.exit(1);
  });
}

await prisma.$queryRaw`SELECT 1`;
await storage.check();

const server = Bun.serve({
  port: env.port,
  fetch: app.fetch,
  websocket: websocketHandler,
});

logger.info({ url: server.url.href }, "Server listening");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    logger.info({ signal }, "Shutting down");
    await server.stop(true);
    await prisma.$disconnect();
    await shutdownTelemetry();
    process.exit(0);
  });
}
