import { readdir } from "node:fs/promises";
import { extname, join, parse } from "node:path";
import { prisma } from "../src/infra/prisma";
import { logger } from "../src/lib/logger";
import { soundService } from "../src/modules/sounds/service";

const EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".flac"]);

export async function importSounds(directory: string): Promise<number> {
  const files = (await readdir(directory))
    .filter((file) => EXTENSIONS.has(extname(file).toLowerCase()))
    .sort();
  const existing = new Set((await soundService.list()).map((sound) => sound.name));
  let failed = 0;
  for (const file of files) {
    const name = parse(file).name;
    if (existing.has(name)) {
      logger.info({ file }, "Sound already imported, skipped");
      continue;
    }
    try {
      const result = await soundService.add({
        file: Bun.file(join(directory, file)),
        name,
        aliases: [],
        category: null,
      });
      if (result.ok) {
        logger.info({ file, soundId: result.sound.id }, "Sound imported");
      } else {
        failed++;
        logger.warn({ file, code: result.code }, "Sound rejected");
      }
    } catch (err) {
      failed++;
      logger.error({ err, file }, "Sound import failed");
    }
  }
  logger.info({ files: files.length, failed }, "Sound import finished");
  await prisma.$disconnect();
  return failed === 0 ? 0 : 1;
}

if (import.meta.main) {
  const [directory] = process.argv.slice(2);
  if (!directory) {
    console.error("Usage: bun run sounds:import <dossier>");
    process.exit(1);
  }
  process.exitCode = await importSounds(directory);
}
