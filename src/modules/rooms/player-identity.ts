import type { Context } from "hono";
import { normalizeNickname } from "../../game/runtime/nickname";
import type { PlayerAccount } from "../../game/runtime/room";
import { avatarUrl } from "../auth/account-view";
import type { AccountRepository } from "../auth/repository";
import { accountRepository } from "../auth/service";

type PlayerIdentity = { nickname: string; account?: PlayerAccount };

type IdentityResult =
  | { ok: true; identity: PlayerIdentity }
  | { ok: false; code: "NICKNAME_REQUIRED" | "NICKNAME_RESERVED" };

export async function playerIdentity(
  c: Context,
  nickname: string | undefined,
  accounts: Pick<AccountRepository, "findByPseudo"> = accountRepository,
): Promise<IdentityResult> {
  const account = c.get("account");
  if (account) {
    return {
      ok: true,
      identity: {
        nickname: account.pseudo,
        account: { userId: account.id, avatarUrl: avatarUrl(account.avatarKey) },
      },
    };
  }
  if (!nickname) return { ok: false, code: "NICKNAME_REQUIRED" };
  if (await accounts.findByPseudo(normalizeNickname(nickname)))
    return { ok: false, code: "NICKNAME_RESERVED" };
  return { ok: true, identity: { nickname } };
}
