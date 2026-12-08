import { createMemoryAccountRepository } from "../modules/auth/memory-repository";
import { createAccountService } from "../modules/auth/service";

export const fakePasswords = {
  hash: async (password: string) => `hashed:${password}`,
  verify: async (password: string, hash: string) => hash === `hashed:${password}`,
};

export function testAccounts(now = () => new Date()) {
  const repository = createMemoryAccountRepository();
  const service = createAccountService({ repository, passwords: fakePasswords, now });
  return { repository, service };
}

export const sessionCookie = (token: string) => ({ Cookie: `mmp_session=${token}` });

export function cookieToken(res: Response): string | undefined {
  return /mmp_session=([^;]*)/.exec(res.headers.get("Set-Cookie") ?? "")?.[1];
}
