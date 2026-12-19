import "./infra/telemetry";
import "./infra/sentry";
import { app } from "./http/app";
import { warnMissingClientIp } from "./http/client-ip";
import { observeActiveRooms } from "./infra/metrics";
import { prisma } from "./infra/prisma";
import { storage } from "./infra/storage";
import { shutdownTelemetry } from "./infra/telemetry";
import { env } from "./lib/env";
import { logger } from "./lib/logger";
import { scheduleSessionCleanup } from "./modules/auth/service";
import { roomManager } from "./modules/rooms/manager";
import { websocketHandler } from "./ws/handler";

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, async (err) => {
    logger.fatal({ err }, "Uncaught error");
    // Vide les logs en attente d'export : sans ça, celui-ci n'arrive jamais dans Loki.
    try {
      await shutdownTelemetry();
    } finally {
      process.exit(1);
    }
  });
}

warnMissingClientIp({ nodeEnv: env.nodeEnv, header: env.clientIpHeader }, logger);

await prisma.$queryRaw`SELECT 1`;
await storage.check();

const server = Bun.serve({
  port: env.port,
  fetch: app.fetch,
  websocket: websocketHandler,
});

observeActiveRooms(() => roomManager.count());
scheduleSessionCleanup();

logger.info({ url: server.url.href }, "Server listening");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    logger.info({ signal }, "Shutting down");
    let exitCode = 0;
    try {
      await server.stop(true);
      await prisma.$disconnect();
      await shutdownTelemetry();
    } catch (err) {
      logger.error({ err }, "Shutdown failed");
      exitCode = 1;
    } finally {
      process.exit(exitCode);
    }
  });
}
