import type { Context } from "hono";

export const bearerToken = (c: Context) =>
  /^bearer\s+(.+)$/i.exec(c.req.header("Authorization") ?? "")?.[1] ?? "";
