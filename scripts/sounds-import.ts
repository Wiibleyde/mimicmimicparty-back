import { readdir } from "node:fs/promises";
import { extname, join, parse } from "node:path";
import { prisma } from "../src/infra/prisma";
import { limits } from "../src/lib/limits";
import { logger } from "../src/lib/logger";
import { type SoundService, soundService } from "../src/modules/sounds/service";

const EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".flac"]);

export async function importSounds(directory: string, service: SoundService): Promise<number> {
  const files = (await readdir(directory))
    .filter((file) => EXTENSIONS.has(extname(file).toLowerCase()))
    .sort();
  const names = new Set((await service.list()).map((sound) => sound.name.toLowerCase()));
  let failed = 0;
  for (const file of files) {
    const name = parse(file).name.trim();
    if (!name || name.length > limits.soundNameMaxLength) {
      failed++;
      logger.warn(
        { file, maxLength: limits.soundNameMaxLength },
        "Sound name invalid, file skipped",
      );
      continue;
    }
    if (names.has(name.toLowerCase())) {
      logger.info({ file }, "Sound name already in catalog, file skipped");
      continue;
    }
    try {
      const result = await service.add({
        file: Bun.file(join(directory, file)),
        name,
        aliases: [],
        category: null,
      });
      if (result.ok) {
        names.add(name.toLowerCase());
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
  return failed === 0 ? 0 : 1;
}

export async function main(directory: string): Promise<number> {
  try {
    return await importSounds(directory, soundService);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.main) {
  const [directory] = process.argv.slice(2);
  if (!directory) {
    console.error("Usage: bun run sounds:import <dossier>");
    process.exit(1);
  }
  process.exitCode = await main(directory);
}
