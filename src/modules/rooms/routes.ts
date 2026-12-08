import type { Admission, Room } from "../../game/runtime/room";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { roomManager } from "./manager";
import { createRoomRoute, joinRoomRoute, roomPreviewRoute } from "./route-definitions";

const joinErrors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  GAME_STARTED: { status: 409, message: "La partie a déjà commencé" },
  ROOM_FULL: { status: 409, message: "La salle est pleine" },
  NICKNAME_TAKEN: { status: 409, message: "Ce pseudo est déjà pris dans la salle" },
  COLOR_TAKEN: { status: 409, message: "Cette couleur est déjà prise dans la salle" },
} as const;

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
router.use("/rooms/create", rateLimit(limits.createRoomRate));
router.use("/rooms/:code/join", rateLimit(limits.joinRoomRate));
router.get("/rooms/:code", rateLimit(limits.roomPreviewRate));

export const roomRoutes = router
  .openapi(createRoomRoute, (c) => {
    const { nickname, color } = c.req.valid("json");
    return c.json(toBody(roomManager.create(nickname, color)), 201);
  })
  .openapi(roomPreviewRoute, (c) => {
    const joinable = roomManager.findJoinable(c.req.valid("param").code);
    if (!joinable.ok) {
      const { status, message } = joinErrors[joinable.code];
      return c.json(errorBody(joinable.code, message), status);
    }
    return c.json(toPreview(joinable.room), 200);
  })
  .openapi(joinRoomRoute, (c) => {
    const { nickname, color } = c.req.valid("json");
    const joined = roomManager.join(c.req.valid("param").code, nickname, color);
    if (!joined.ok) {
      const { status, message } = joinErrors[joined.code];
      return c.json(errorBody(joined.code, message), status);
    }
    return c.json(toBody(joined), 201);
  });
