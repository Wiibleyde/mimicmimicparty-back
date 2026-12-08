import type { Context } from "hono";
import type { PlayerAccount } from "../../game/runtime/room";
import { avatarUrl } from "../auth/account-view";

type PlayerIdentity = { nickname: string; account?: PlayerAccount };

export function playerIdentity(c: Context, nickname: string | undefined): PlayerIdentity | null {
  const account = c.get("account");
  if (account) {
    return {
      nickname: account.pseudo,
      account: { userId: account.id, avatarUrl: avatarUrl(account.avatarKey) },
    };
  }
  return nickname ? { nickname } : null;
}
