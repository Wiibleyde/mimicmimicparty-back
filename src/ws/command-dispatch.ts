import type { WSContext } from "hono/ws";
import type { Session } from "../game/runtime/room";
import type { StartOptions } from "../game/runtime/room-results";
import type { logger } from "../lib/logger";
import { roomManager } from "../modules/rooms/manager";
import { takeService } from "../modules/takes/service";
import {
  favoriteErrors,
  guessErrors,
  nextErrors,
  playAgainErrors,
  playbackErrors,
  replayErrors,
  revealPlayerErrors,
  settingsErrors,
  startErrorMessage,
  startErrors,
  submitErrors,
  voteControlErrors,
} from "./error-messages";
import type { ClientMessage } from "./protocol";
import { replayTakes } from "./room-messages";
import { broadcast, send, sendError } from "./sockets";

type Log = typeof logger;

function startGame(
  ws: WSContext,
  { code, playerId }: Session,
  options: StartOptions | undefined,
  log: Log,
): Promise<void> {
  const withPacks = (roomManager.get(code)?.settings.packIds.length ?? 0) > 0;
  return roomManager.start(code, playerId, options).then((started) => {
    if (!started.ok) {
      log.warn({ errorCode: started.code }, "Game start refused");
      sendError(ws, started.code, startErrorMessage(started, withPacks));
      return;
    }
    log.info("Game started");
  });
}

export function dispatchCommand(
  message: ClientMessage,
  ws: WSContext,
  session: Session,
  log: Log,
): Promise<void> | undefined {
  const { code, playerId } = session;
  log.debug({ type: message.type }, "WebSocket message");
  switch (message.type) {
    case "ping":
      send(ws, { type: "pong", payload: { ts: message.payload.ts, serverTs: Date.now() } });
      break;
    case "start_game":
      return startGame(ws, session, message.payload, log);
    case "update_settings": {
      const updated = roomManager.updateSettings(code, playerId, message.payload);
      if (!updated.ok) sendError(ws, updated.code, settingsErrors[updated.code]);
      break;
    }
    case "next": {
      const next = roomManager.next(code, playerId);
      if (!next.ok) sendError(ws, next.code, nextErrors[next.code]);
      break;
    }
    case "leave":
      roomManager.leave(code, playerId);
      ws.close(1000, "Left the room");
      break;
    case "reveal_player": {
      const revealed = roomManager.revealPlayer(code, playerId, message.payload.playerId);
      if (!revealed.ok) sendError(ws, revealed.code, revealPlayerErrors[revealed.code]);
      break;
    }
    case "open_vote": {
      const { roundId, duration } = message.payload;
      const opened = roomManager.openVote(code, playerId, roundId, duration);
      if (!opened.ok) sendError(ws, opened.code, voteControlErrors[opened.code]);
      break;
    }
    case "close_vote": {
      const closed = roomManager.closeVote(code, playerId);
      if (!closed.ok) sendError(ws, closed.code, voteControlErrors[closed.code]);
      break;
    }
    case "favorite": {
      const { roundId, playerId: targetId } = message.payload;
      const favorite = roomManager.favorite(code, playerId, roundId, targetId);
      if (!favorite.ok) sendError(ws, "INVALID_FAVORITE", favoriteErrors[favorite.reason]);
      break;
    }
    case "rejoin":
      sendError(ws, "INVALID_MESSAGE", "Session déjà ouverte");
      break;
    case "lobby_ready": {
      const lobbyReady = roomManager.setLobbyReady(code, playerId, message.payload.ready);
      if (!lobbyReady.ok) sendError(ws, lobbyReady.code, startErrors[lobbyReady.code]);
      break;
    }
    case "play_again": {
      const replayed = roomManager.playAgain(code, playerId);
      if (!replayed.ok) sendError(ws, replayed.code, playAgainErrors[replayed.code]);
      break;
    }
    case "keep_takes": {
      takeService.replays.setKeepTakes(code, playerId, message.payload.keep);
      const room = roomManager.get(code);
      if (room?.game.phase === "finished") broadcast(room, replayTakes(room));
      break;
    }
    case "replay_control": {
      const replay = takeService.replays.control(code, playerId, message.payload);
      if (!replay.ok) {
        sendError(ws, "INVALID_REPLAY", replayErrors[replay.reason]);
        break;
      }
      broadcast(replay.room, { type: "replay_state", payload: replay.state });
      break;
    }
    case "ready": {
      const ready = roomManager.ready(code, playerId, message.payload.roundId);
      if (!ready.ok) sendError(ws, ready.code, "Aucun round en chargement avec cet id");
      break;
    }
    case "imitation_submitted": {
      const { roundId, features } = message.payload;
      const submitted = roomManager.submit(code, playerId, roundId, features);
      if (!submitted.ok) sendError(ws, submitted.code, submitErrors[submitted.code]);
      break;
    }
    case "guess": {
      const { roundId, choice } = message.payload;
      const guessed = roomManager.guess(code, playerId, roundId, choice);
      if (!guessed.ok) sendError(ws, guessed.code, guessErrors[guessed.code]);
      break;
    }
    case "playback_started": {
      const { roundId, playedAt } = message.payload;
      const played = roomManager.reportPlayback(code, playerId, roundId, playedAt);
      if (!played.ok) {
        sendError(ws, played.code, playbackErrors[played.code]);
        break;
      }
      log.info({ roundId, spreadMs: played.report.spreadMs }, "Playback reported");
      broadcast(played.room, { type: "playback_report", payload: played.report });
      break;
    }
  }
}
