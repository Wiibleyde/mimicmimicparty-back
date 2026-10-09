import { prisma } from "./db";
import { env } from "./lib/env";
import { createServer } from "./server";

await prisma.$queryRaw`SELECT 1`;

const server = createServer(env.port);

console.log(`Server listening on ${server.url}`);
