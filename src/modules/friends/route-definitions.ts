import { createRoute, z } from "@hono/zod-openapi";
import { errorContent } from "../../http/openapi";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";
import { pseudoSchema } from "../auth/schemas";

const friendSchema = z.object({
  userId: z.uuid(),
  pseudo: z.string(),
  avatarUrl: z.string().nullable(),
});

const friendListSchema = z
  .object({
    friends: z.array(friendSchema.extend({ online: z.boolean() })),
    incoming: z.array(friendSchema).openapi({ description: "Demandes reçues, à accepter" }),
    outgoing: z.array(friendSchema).openapi({ description: "Demandes envoyées, en attente" }),
    blocked: z.array(friendSchema),
  })
  .openapi("FriendList");

const userParams = z.object({ userId: z.uuid() });
const done = { description: "Fait" };
const rateLimited = { description: "`TOO_MANY_REQUESTS`", content: errorContent };

export const listFriendsRoute = createRoute({
  method: "get",
  path: "/friends",
  security: sessionSecurity,
  responses: {
    200: {
      description: "Amis avec leur présence, demandes et comptes bloqués",
      content: { "application/json": { schema: friendListSchema } },
    },
    401: unauthenticated,
  },
});

export const sendRequestRoute = createRoute({
  method: "post",
  path: "/friends/requests",
  security: sessionSecurity,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ pseudo: pseudoSchema }) } },
    },
  },
  responses: {
    204: { description: "Demande envoyée, ou acceptée si ce joueur en avait envoyé une" },
    400: { description: "`INVALID_REQUEST` ou `CANNOT_FRIEND_SELF`", content: errorContent },
    401: unauthenticated,
    404: {
      description: "`USER_NOT_FOUND` : aucun compte avec ce pseudo, ou ce compte vous a bloqué",
      content: errorContent,
    },
    409: {
      description:
        "`ALREADY_FRIENDS`, `REQUEST_ALREADY_SENT` ou `USER_BLOCKED` (vous avez bloqué ce compte)",
      content: errorContent,
    },
    429: rateLimited,
  },
});

export const acceptRequestRoute = createRoute({
  method: "post",
  path: "/friends/requests/{userId}/accept",
  security: sessionSecurity,
  request: { params: userParams },
  responses: {
    204: done,
    401: unauthenticated,
    404: { description: "`REQUEST_NOT_FOUND`", content: errorContent },
    429: rateLimited,
  },
});

export const declineRequestRoute = createRoute({
  method: "delete",
  path: "/friends/requests/{userId}",
  security: sessionSecurity,
  request: { params: userParams },
  responses: {
    204: { description: "Demande reçue refusée, ou demande envoyée annulée" },
    401: unauthenticated,
    404: { description: "`REQUEST_NOT_FOUND`", content: errorContent },
  },
});

export const removeFriendRoute = createRoute({
  method: "delete",
  path: "/friends/{userId}",
  security: sessionSecurity,
  request: { params: userParams },
  responses: {
    204: done,
    401: unauthenticated,
    404: { description: "`FRIEND_NOT_FOUND`", content: errorContent },
  },
});

export const blockRoute = createRoute({
  method: "post",
  path: "/blocks/{userId}",
  security: sessionSecurity,
  request: { params: userParams },
  responses: {
    204: { description: "Compte bloqué, l'amitié ou la demande en cours est supprimée" },
    400: { description: "`CANNOT_BLOCK_SELF`", content: errorContent },
    401: unauthenticated,
    404: { description: "`USER_NOT_FOUND`", content: errorContent },
    429: rateLimited,
  },
});

export const unblockRoute = createRoute({
  method: "delete",
  path: "/blocks/{userId}",
  security: sessionSecurity,
  request: { params: userParams },
  responses: { 204: done, 401: unauthenticated },
});
