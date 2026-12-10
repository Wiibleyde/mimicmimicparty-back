import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createMemoryAuditRepository } from "../audit/memory-repository";
import { createAuditLog } from "../audit/service";
import type { Role } from "../auth/types";
import type { AdminAuthOptions } from "./admin-auth";

export const ADMIN_KEY = "test-admin-key";
export const keyHeaders = { Authorization: `Bearer ${ADMIN_KEY}` };

export async function adminSetup() {
  const accounts = testAccounts();
  const auditRepository = createMemoryAuditRepository();
  const auth: AdminAuthOptions = { adminApiKey: () => ADMIN_KEY, accounts: accounts.service };

  async function signIn(pseudo: string, role: Role) {
    const registered = await accounts.service.register({
      email: `${pseudo.toLowerCase()}@example.test`,
      password: "password123",
      pseudo,
    });
    if (!registered.ok) throw new Error(registered.code);
    accounts.repository.save({ id: registered.account.id, role });
    return { id: registered.account.id, headers: sessionCookie(registered.token) };
  }

  return {
    auth,
    accounts,
    audit: createAuditLog(auditRepository),
    auditEntries: auditRepository.entries,
    admin: await signIn("Admin", "ADMIN"),
    moderator: await signIn("Modo", "MODERATOR"),
    player: await signIn("Joueur", "PLAYER"),
  };
}

export type AdminSetup = Awaited<ReturnType<typeof adminSetup>>;
