import pino from "pino";
import { env } from "./env";

// pino-pretty est une dépendance de dev : absent de l'image de production, d'où l'import dynamique.
async function devStream() {
  if (env.nodeEnv !== "development") return undefined;
  const { default: pretty } = await import("pino-pretty");
  return pretty({ translateTime: "SYS:HH:MM:ss.l", ignore: "pid,hostname", singleLine: true });
}

export const logger = pino(
  {
    level: env.logLevel,
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  },
  await devStream(),
);
