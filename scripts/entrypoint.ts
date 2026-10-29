const usage =
  "Usage: entrypoint (start | migrate | garage-init | prisma <args...> | sounds:import <dossier>)";

async function runPrisma(args: string[]) {
  const child = Bun.spawn([process.execPath, "run", "prisma", ...args], {
    stdio: ["inherit", "inherit", "inherit"],
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => child.kill(signal));
  }
  return child.exited;
}

const [command = "start", ...args] = process.argv.slice(2);

if (command === "start") {
  await import("../src/index");
} else if (command === "migrate") {
  process.exit(await runPrisma(["migrate", "deploy"]));
} else if (command === "garage-init") {
  const { env } = await import("../src/lib/env");
  const { logger } = await import("../src/lib/logger");
  const { initGarage } = await import("../src/infra/garage-init");
  const { url, token } = env.garageAdmin;
  const { bucket, accessKeyId, secretAccessKey } = env.s3;
  if (!url || !token || !bucket || !accessKeyId || !secretAccessKey) {
    logger.error(
      "garage-init : GARAGE_ADMIN_URL, GARAGE_ADMIN_TOKEN, S3_BUCKET, S3_ACCESS_KEY_ID et S3_SECRET_ACCESS_KEY doivent être définis",
    );
    process.exit(1);
  }
  try {
    await initGarage({ adminUrl: url, adminToken: token, bucket, accessKeyId, secretAccessKey });
  } catch (err) {
    logger.error({ err }, "garage-init failed");
    process.exit(1);
  }
} else if (command === "prisma") {
  process.exit(await runPrisma(args));
} else if (command === "sounds:import" && args[0]) {
  const { importSounds } = await import("./sounds-import");
  process.exit(await importSounds(args[0]));
} else {
  console.error(usage);
  process.exit(1);
}
