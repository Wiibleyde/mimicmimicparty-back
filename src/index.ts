import { app } from "./http/app";
import { prisma } from "./infra/prisma";
import { env } from "./lib/env";
import { websocketHandler } from "./ws/handler";

await prisma.$queryRaw`SELECT 1`;

const server = Bun.serve({
  port: env.port,
  fetch: app.fetch,
  websocket: websocketHandler,
});

console.log(`Server listening on ${server.url}`);
