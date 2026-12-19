import type { Room } from "../game/runtime/room";
import { connectedSpectators, isWatchable } from "../game/runtime/spectator-membership";
import type { ServerMessage } from "./protocol";
import { phaseMessages, playersUpdated, settingsUpdated } from "./room-messages";

export function spectatorsUpdated(room: Room): ServerMessage {
  return { type: "spectators_updated", payload: { count: connectedSpectators(room) } };
}

/** Le public est anonyme : il ne reçoit pas les ids de compte des joueurs. */
export function audiencePlayers(room: Room): ServerMessage {
  return playersUpdated({
    ...room,
    players: room.players.map((player) => ({ ...player, userId: null })),
  });
}

/**
 * Les autres modes cachent des informations à certains joueurs : rien n'en sort vers le public.
 * Les joueurs n'acceptent la conservation de leurs prises que pour la salle : pas de `replay_takes`.
 */
export const audiencePhaseMessages = (room: Room): ServerMessage[] =>
  isWatchable(room) ? phaseMessages(room, "").filter(({ type }) => type !== "replay_takes") : [];

export const audienceSnapshot = (room: Room): ServerMessage[] => [
  audiencePlayers(room),
  settingsUpdated(room),
  spectatorsUpdated(room),
  ...audiencePhaseMessages(room),
];
