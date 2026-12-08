import type { Account } from "../auth/types";

export type AvatarError = "UNSUPPORTED_FORMAT" | "INVALID_IMAGE" | "IMAGE_DIMENSIONS_TOO_LARGE";

export type ProfileResult<E extends string> =
  | { ok: true; account: Account }
  | { ok: false; code: E };
