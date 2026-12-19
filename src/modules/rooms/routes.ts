import type { Context } from "hono";
import type { Admission, Room } from "../../game/runtime/room";
import { bearerToken } from "../../http/bearer-token";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { loadAccount } from "../auth/middleware";
import { accountService } from "../auth/service";
import { roomManager } from "./manager";
import { playerIdentity } from "./player-identity";
import {
  createRoomRoute,
  joinRoomRoute,
  overlayTokenRoute,
  roomPreviewRoute,
  watchRoomRoute,
} from "./route-definitions";

const joinErrors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  GAME_STARTED: { status: 409, message: "La partie a déjà commencé" },
  ROOM_FULL: { status: 409, message: "La salle est pleine" },
  NICKNAME_TAKEN: { status: 409, message: "Ce pseudo est déjà pris dans la salle" },
  COLOR_TAKEN: { status: 409, message: "Cette couleur est déjà prise dans la salle" },
  ALREADY_IN_ROOM: { status: 409, message: "Ce compte est déjà dans la salle" },
} as const;

const watchErrors = {
  ROOM_NOT_FOUND: joinErrors.ROOM_NOT_FOUND,
  NOT_WATCHABLE: { status: 409, message: "Cette salle n'accepte pas de spectateurs" },
  SPECTATORS_FULL: { status: 409, message: "Il n'y a plus de place pour les spectateurs" },
} as const;

const identityErrors = {
  NICKNAME_REQUIRED: {
    status: 400,
    body: errorBody("INVALID_REQUEST", "nickname: obligatoire sans compte"),
  },
  NICKNAME_RESERVED: {
    status: 409,
    body: errorBody(
      "NICKNAME_RESERVED",
      "Ce pseudo appartient à un compte : connecte-toi ou choisis-en un autre",
    ),
  },
} as const;

function rejectIdentity(c: Context, code: keyof typeof identityErrors) {
  const { status, body } = identityErrors[code];
  return c.json(body, status);
}

function toBody({ room, playerId, token, sessionToken }: Admission) {
  return {
    code: room.code,
    playerId,
    hostId: room.hostId,
    players: room.players,
    token,
    sessionToken,
  };
}

function toPreview(room: Room) {
  return {
    code: room.code,
    capacity: room.capacity,
    hostNickname: room.players.find((p) => p.id === room.hostId)?.nickname ?? "",
    players: room.players.map(({ nickname, color }) => ({ nickname, color })),
  };
}

const router = createRouter();
router.use("/rooms/create", rateLimit(limits.createRoomRate), loadAccount(accountService));
router.use("/rooms/:code/join", rateLimit(limits.joinRoomRate), loadAccount(accountService));
router.use("/rooms/:code/watch", rateLimit(limits.watchRoomRate));
router.get("/rooms/:code", rateLimit(limits.roomPreviewRate));

export const roomRoutes = router
  .openapi(createRoomRoute, async (c) => {
    const { nickname, color } = c.req.valid("json");
    const resolved = await playerIdentity(c, nickname);
    if (!resolved.ok) return rejectIdentity(c, resolved.code);
    const { identity } = resolved;
    const admission = roomManager.create(identity.nickname, color, { account: identity.account });
    return c.json(toBody(admission), 201);
  })
  .openapi(roomPreviewRoute, (c) => {
    const joinable = roomManager.findJoinable(c.req.valid("param").code);
    if (!joinable.ok) {
      const { status, message } = joinErrors[joinable.code];
      return c.json(errorBody(joinable.code, message), status);
    }
    return c.json(toPreview(joinable.room), 200);
  })
  .openapi(joinRoomRoute, async (c) => {
    const { nickname, color } = c.req.valid("json");
    const resolved = await playerIdentity(c, nickname);
    if (!resolved.ok) return rejectIdentity(c, resolved.code);
    const { identity } = resolved;
    const { code } = c.req.valid("param");
    const joined = roomManager.join(code, identity.nickname, color, identity.account);
    if (!joined.ok) {
      const { status, message } = joinErrors[joined.code];
      return c.json(errorBody(joined.code, message), status);
    }
    return c.json(toBody(joined), 201);
  })
  .openapi(overlayTokenRoute, (c) => {
    const { code } = c.req.valid("param");
    const session = roomManager.authenticate(code, bearerToken(c));
    if (!session) return c.json(errorBody("INVALID_SESSION", "Session absente ou invalide"), 401);
    const overlay = roomManager.overlayToken(code, session.playerId);
    if (!overlay.ok) {
      return c.json(errorBody(overlay.code, "Seul l'hôte peut afficher l'overlay"), 403);
    }
    c.header("Cache-Control", "no-store");
    return c.json({ token: overlay.token }, 200);
  })
  .openapi(watchRoomRoute, (c) => {
    const { code } = c.req.valid("param");
    const watched = roomManager.watch(code, c.req.valid("json").nickname);
    if (!watched.ok) {
      const { status, message } = watchErrors[watched.code];
      return c.json(errorBody(watched.code, message), status);
    }
    const { spectator, sessionToken } = watched;
    const { id: spectatorId, nickname } = spectator;
    return c.json({ code, spectatorId, nickname, sessionToken }, 201);
  });
