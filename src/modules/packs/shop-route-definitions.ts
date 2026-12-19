import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, idParams, invalidRequest, jsonContent } from "../../http/openapi";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import { shopPackSchema } from "./shop-schemas";

const tooManyRequests = { description: "`TOO_MANY_REQUESTS`", content: errorContent };
const packList = (description: string) => ({
  description,
  content: jsonContent(z.object({ packs: z.array(shopPackSchema) })),
});

export const listShopPacksRoute = createRoute({
  method: "get",
  path: "/shop/packs",
  responses: {
    200: packList(
      "Packs `SHOP` publiés, par nom. `owned` vaut toujours `false` sans session valide",
    ),
    429: tooManyRequests,
  },
});

export const listOwnedShopPacksRoute = createRoute({
  method: "get",
  path: "/me/shop/packs",
  security: sessionSecurity,
  responses: {
    200: packList("Packs `SHOP` publiés que ce compte a obtenus, par nom"),
    401: unauthenticated,
    429: tooManyRequests,
  },
});

export const obtainShopPackRoute = createRoute({
  method: "post",
  path: "/me/shop/packs/{id}",
  security: sessionSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: "Pack obtenu, gratuitement. Sans effet si le compte l'avait déjà",
      content: jsonContent(shopPackSchema),
    },
    400: invalidRequest,
    401: unauthenticated,
    404: {
      description: "`PACK_NOT_FOUND` : pack inconnu, non publié ou pas de type `SHOP`",
      content: errorContent,
    },
    429: tooManyRequests,
  },
});
