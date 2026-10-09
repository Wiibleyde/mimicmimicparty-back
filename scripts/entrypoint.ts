const usage = "Usage: entrypoint (start | migrate | prisma <args...>)";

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
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => process.exit(0));
  }
  await import("../src/index");
} else if (command === "migrate") {
  process.exit(await runPrisma(["migrate", "deploy"]));
} else if (command === "prisma") {
  process.exit(await runPrisma(args));
} else {
  console.error(usage);
  process.exit(1);
}
