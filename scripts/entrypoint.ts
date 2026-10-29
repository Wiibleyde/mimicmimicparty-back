const usage = "Usage: entrypoint (start | migrate | garage-init | prisma <args...>)";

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
  const { initGarage } = await import("../src/infra/garage-init");
  const { url, token } = env.garageAdmin;
  const { bucket, accessKeyId, secretAccessKey } = env.s3;
  if (!url || !token || !bucket || !accessKeyId || !secretAccessKey) {
    console.error(
      "garage-init : GARAGE_ADMIN_URL, GARAGE_ADMIN_TOKEN et S3_* doivent être définis",
    );
    process.exit(1);
  }
  await initGarage({ adminUrl: url, adminToken: token, bucket, accessKeyId, secretAccessKey });
} else if (command === "prisma") {
  process.exit(await runPrisma(args));
} else {
  console.error(usage);
  process.exit(1);
}
