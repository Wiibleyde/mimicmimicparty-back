import { prisma } from "./db";
import { createServer } from "./server";

const port = Number(process.env.PORT ?? 3000);

await prisma.$queryRaw`SELECT 1`;

const server = createServer(port);

console.log(`Server listening on ${server.url}`);
