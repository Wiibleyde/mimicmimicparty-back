import { prisma } from "../src/infra/prisma";
import { logger } from "../src/lib/logger";
import type { AccountRepository } from "../src/modules/auth/repository";
import { accountRepository } from "../src/modules/auth/service";
import { ROLES, type Role } from "../src/modules/auth/types";

const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

export async function setRole(
  repository: Pick<AccountRepository, "setRole">,
  email: string,
  role: string,
): Promise<number> {
  const normalizedRole = role.toUpperCase();
  if (!isRole(normalizedRole)) {
    logger.error({ role, roles: ROLES }, "Unknown role");
    return 1;
  }
  const account = await repository.setRole(email.trim().toLowerCase(), normalizedRole);
  if (!account) {
    logger.error({ email }, "No account with this email");
    return 1;
  }
  logger.info({ userId: account.id, role: account.role }, "Role updated");
  return 0;
}

if (import.meta.main) {
  const [email, role] = process.argv.slice(2);
  if (!email || !role) {
    console.error(`Usage: bun run accounts:role <email> <${ROLES.join("|")}>`);
    process.exit(1);
  }
  try {
    process.exitCode = await setRole(accountRepository, email, role);
  } finally {
    await prisma.$disconnect();
  }
}
