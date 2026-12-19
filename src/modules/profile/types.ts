import type { Account } from "../auth/types";

export type ProfileResult<E extends string> =
  | { ok: true; account: Account }
  | { ok: false; code: E };
