import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { limits } from "../../lib/limits";
import { errorBody } from "../errors";

const globalBodyLimit = bodyLimit({
  maxSize: limits.bodyMaxBytes,
  onError: (c) => c.json(errorBody("PAYLOAD_TOO_LARGE", "Requête trop volumineuse"), 413),
});

// L'ajout d'un son (5 Mio, après la vérification de la clé admin), la proposition d'un son et l'envoi d'un son personnel (5 Mio, après la vérification de la session), l'envoi d'une prise (512 Kio), celui d'un avatar (2 Mio, après la vérification de la session) et celui d'un visuel de pack (2 Mio, après la vérification admin) ont leur propre limite.
const OWN_BODY_LIMIT =
  /^\/(admin\/sounds|submissions|me\/sounds|rooms\/\d{5}\/rounds\/[^/]+\/take|me\/avatar|admin\/packs\/[^/]+\/cover)$/;

export const appBodyLimit: MiddlewareHandler = (c, next) =>
  (c.req.method === "POST" || c.req.method === "PUT") && OWN_BODY_LIMIT.test(c.req.path)
    ? next()
    : globalBodyLimit(c, next);
