import { env } from "../../lib/env";
import { accountService } from "../auth/service";
import type { AdminAuthOptions } from "./admin-auth";

export const adminAuthOptions: AdminAuthOptions = {
  adminApiKey: () => env.adminApiKey,
  accounts: accountService,
};
