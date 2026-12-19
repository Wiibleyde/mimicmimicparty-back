import type { MiddlewareHandler } from "hono";
import { secureHeaders } from "hono/secure-headers";

const apiSecureHeaders = secureHeaders();
// Sons, prises, avatars et visuels de pack sont lus par <audio> et <img> depuis l'origine du front, en requête no-cors : same-origin les bloquerait.
const mediaSecureHeaders = secureHeaders({ crossOriginResourcePolicy: "cross-origin" });
const TAKE_PATH = /^\/rooms\/[^/]+\/rounds\/[^/]+\/takes\//;

const isMedia = (method: string, path: string) =>
  path.startsWith("/sounds/") ||
  path.startsWith("/avatars/") ||
  path.startsWith("/pack-covers/") ||
  (method === "GET" && TAKE_PATH.test(path));

export const appSecureHeaders: MiddlewareHandler = (c, next) =>
  (isMedia(c.req.method, c.req.path) ? mediaSecureHeaders : apiSecureHeaders)(c, next);
