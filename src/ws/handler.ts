import { upgradeWebSocket, websocket } from "@hono/bun";
import { type Span, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import { computeLeaderboard } from "../game/core/leaderboard";
import { revealedPlayerId, revealedScore, visibleScores } from "../game/core/machine";
import {
  type Room,
  roomManager,
  type Session,
  type StartRefusal,
} from "../game/runtime/room-manager";
import { roundResults } from "../game/scoring/take";
import { instruments } from "../infra/metrics";
import { errorReporter } from "../infra/sentry";
import { telemetryAttributes, tracer } from "../infra/telemetry";
import { errorBody } from "../lib/errors";
import { limits, type RateWindow } from "../lib/limits";
import { logger } from "../lib/logger";
import { playbackPath } from "../modules/sounds/service";
import { takeService } from "../modules/takes/service";
import {
  type ClientMessage,
  type ErrorCode,
  parseClientMessage,
  type ServerMessage,
  serialize,
} from "./protocol";

function send(ws: WSContext, message: ServerMessage) {
  ws.send(serialize(message));
}

function sendError(ws: WSContext, code: ErrorCode, message: string) {
  send(ws, { type: "error", payload: { code, message } });
}

function playersUpdated({ hostId, players }: Room): ServerMessage {
  return { type: "players_updated", payload: { hostId, players } };
}

function phaseChanged(room: Room): ServerMessage {
  const { phase, round, rounds } = room.game;
  return {
    type: "phase_changed",
    payload: {
      phase,
      round: round
        ? {
            id: round.id,
            index: round.index,
            total: rounds,
            soundId: round.soundId,
            soundUrl: round.soundId ? playbackPath(round.soundId) : null,
            startAt: round.startAt ?? null,
            skippedIds: [...round.skippedIds],
            revealOrder: [...round.revealOrder],
            revealedPlayerId: revealedPlayerId(round),
            takeUrl: takeService.revealedTakeUrl(room),
            revealedScore: revealedScore(room.game),
            scores: visibleScores(room.game),
          }
        : null,
      deadline: round?.deadline ?? null,
    },
  };
}

function readyProgress({ game }: Room): ServerMessage | undefined {
  const { round, playerIds } = game;
  if (!round) return undefined;
  return {
    type: "ready_progress",
    payload: { roundId: round.id, ready: round.readyIds.size, total: playerIds.length },
  };
}

function phaseMessages(room: Room): ServerMessage[] {
  const { phase, round, playerIds } = room.game;
  const messages: ServerMessage[] = [];
  if (phase === "loading" && round?.index === 0) messages.push({ type: "game_started" });
  messages.push(phaseChanged(room));
  const progress = readyProgress(room);
  if (phase === "loading" && progress) messages.push(progress);
  if (phase === "listening" && round?.startAt !== undefined) {
    messages.push({
      type: "round_started",
      payload: { roundId: round.id, startAt: round.startAt },
    });
  }
  if (phase === "results" && round) {
    messages.push({
      type: "round_results",
      payload: roundResults(round.id, playerIds, round.scores),
    });
  }
  if (phase === "results" || phase === "finished") {
    const entries = computeLeaderboard(room.game.roundTotals, playerIds);
    messages.push({ type: "leaderboard", payload: { entries } });
  }
  return messages;
}

const socketsByPlayer = new Map<string, WSContext>();

function broadcast(room: Room, message: ServerMessage) {
  for (const { id } of room.players) {
    const ws = socketsByPlayer.get(id);
    if (ws) send(ws, message);
  }
}

const startErrors = {
  NOT_HOST: "Seul l'hôte peut lancer la partie",
  GAME_ALREADY_STARTED: "La partie est déjà lancée",
  PLAYERS_NOT_READY: "Tous les joueurs doivent être prêts",
} as const;

function startErrorMessage(refusal: StartRefusal): string {
  if (refusal.code !== "NOT_ENOUGH_SOUNDS") return startErrors[refusal.code];
  const { available, required } = refusal;
  return `Pas assez de sons actifs dans le catalogue : ${available} pour ${required} nécessaires`;
}

roomManager.onPlayersChange((room) => broadcast(room, playersUpdated(room)));
roomManager.onConnectionChange((room, playerId, connected) => {
  const type = connected ? "player_reconnected" : "player_disconnected";
  broadcast(room, { type, payload: { playerId } });
});
roomManager.onPhaseChange((room) => {
  logger.info({ roomCode: room.code, phase: room.game.phase }, "Game phase changed");
  for (const message of phaseMessages(room)) broadcast(room, message);
});
roomManager.onReadyProgress((room) => {
  const progress = readyProgress(room);
  if (progress) broadcast(room, progress);
});

const playAgainErrors = {
  NOT_HOST: "Seul l'hôte peut relancer une partie",
  INVALID_PHASE: "La partie n'est pas terminée",
} as const;

const nextErrors = {
  NOT_HOST: "Seul l'hôte peut passer à la suite",
  INVALID_PHASE: "Rien à passer en dehors du reveal et des résultats",
} as const;

const PLAYER_SKIPPED_MESSAGE = "Joueur exclu de ce round, pas prêt à temps";

const submitErrors = {
  ROUND_NOT_FOUND: "Aucun round avec cet id",
  INVALID_PHASE: "Le round n'est pas en phase d'imitation",
  PLAYER_SKIPPED: PLAYER_SKIPPED_MESSAGE,
} as const;

const playbackErrors = {
  ROUND_NOT_FOUND: "Aucun round démarré avec cet id",
  PLAYER_SKIPPED: PLAYER_SKIPPED_MESSAGE,
} as const;

export const POLICY_VIOLATION = 1008;
const REJOIN_TIMEOUT_MS = 10_000;

export const websocketHandler = {
  ...websocket,
  idleTimeout: 60,
  sendPings: true,
  maxPayloadLength: limits.wsPayloadMaxBytes,
};

function messageQuota({ max, windowMs }: RateWindow) {
  let count = 0;
  let resetAt = 0;
  return () => {
    const now = Date.now();
    if (now >= resetAt) {
      count = 0;
      resetAt = now + windowMs;
    }
    return ++count <= max;
  };
}

export const wsRoutes = new Hono<{ Variables: { session: Session } }>().get(
  "/ws",
  async (c, next) => {
    if (c.req.query("rejoin") === undefined) {
      const session = roomManager.connect(c.req.query("token") ?? "");
      if (!session) {
        return c.json(errorBody("INVALID_TOKEN", "Token absent, invalide ou expiré"), 401);
      }
      c.set("session", session);
    }
    await next();
  },
  upgradeWebSocket((c) => {
    let session: Session | undefined = c.get("session");
    let log = logger.child({});
    let spanAttributes: Record<string, string> = {};
    let rejoinTimer: ReturnType<typeof setTimeout> | undefined;
    const withinQuota = messageQuota(limits.wsMessages);

    function bind(next: Session, ws: WSContext) {
      clearTimeout(rejoinTimer);
      session = next;
      const { code, playerId } = next;
      log = logger.child({ clientId: playerId, roomCode: code });
      spanAttributes = {
        [telemetryAttributes.roomCode]: code,
        [telemetryAttributes.playerId]: playerId,
      };
      const previous = socketsByPlayer.get(playerId);
      socketsByPlayer.set(playerId, ws);
      if (previous && previous.raw !== ws.raw) previous.close(1000, "Replaced by a new connection");
      instruments().connectedPlayers.add(1);
      log.info("WebSocket connected");
      send(ws, { type: "welcome", payload: { clientId: playerId } });
      const room = roomManager.get(code);
      if (!room) return;
      send(ws, playersUpdated(room));
      if (room.game.phase !== "lobby") for (const message of phaseMessages(room)) send(ws, message);
    }

    function rejoin(ws: WSContext, code: string, sessionToken: string) {
      const rejoined = roomManager.rejoin(code, sessionToken);
      if (!rejoined) {
        sendError(ws, "INVALID_SESSION", "Session absente, invalide ou expirée");
        ws.close(POLICY_VIOLATION, "Invalid session");
        return;
      }
      bind(rejoined, ws);
    }

    function startGame(ws: WSContext, { code, playerId }: Session, rounds?: number): Promise<void> {
      return roomManager.start(code, playerId, rounds).then((started) => {
        if (!started.ok) {
          log.warn({ errorCode: started.code }, "Game start refused");
          sendError(ws, started.code, startErrorMessage(started));
          return;
        }
        log.info("Game started");
      });
    }

    function dispatch(
      message: ClientMessage,
      ws: WSContext,
      { code, playerId }: Session,
    ): Promise<void> | undefined {
      log.debug({ type: message.type }, "WebSocket message");
      switch (message.type) {
        case "ping":
          send(ws, { type: "pong", payload: { ts: message.payload.ts, serverTs: Date.now() } });
          break;
        case "echo":
          send(ws, { type: "echo", payload: { text: message.payload.text } });
          break;
        case "start_game":
          return startGame(ws, { code, playerId }, message.payload?.rounds);
        case "next": {
          const next = roomManager.next(code, playerId);
          if (!next.ok) sendError(ws, next.code, nextErrors[next.code]);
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

    function receive(
      data: unknown,
      ws: WSContext,
      span: Span,
    ): { type: string; settled?: Promise<void> } {
      const { code, playerId } = session ?? { code: "", playerId: "" };
      const raw = typeof data === "string" ? data : Buffer.from(data as ArrayBuffer);
      const result = parseClientMessage(raw);
      if (!result.ok) {
        log.warn({ errorCode: result.code }, "Invalid WebSocket message");
        sendError(ws, result.code, result.message);
        return { type: "invalid" };
      }

      const { type } = result.message;
      if (!session) {
        if (result.message.type === "rejoin") {
          rejoin(ws, result.message.payload.code, result.message.payload.sessionToken);
        } else {
          sendError(ws, "INVALID_SESSION", "Envoie `rejoin` avant tout autre message");
          ws.close(POLICY_VIOLATION, "Rejoin required");
        }
        return { type };
      }
      const current = session;
      const fail = (err: unknown) => {
        log.error({ err, type }, "WebSocket message failed");
        errorReporter.capture(err, { clientId: playerId, roomCode: code, messageType: type });
        span.recordException(err as Error);
        span.setStatus({ code: SpanStatusCode.ERROR });
        sendError(ws, "INTERNAL_ERROR", "Erreur interne");
      };
      try {
        return { type, settled: dispatch(result.message, ws, current)?.catch(fail) };
      } catch (err) {
        fail(err);
        return { type };
      }
    }

    return {
      onOpen(_event, ws) {
        if (session) {
          bind(session, ws);
          return;
        }
        rejoinTimer = setTimeout(
          () => ws.close(POLICY_VIOLATION, "Rejoin timeout"),
          REJOIN_TIMEOUT_MS,
        );
        rejoinTimer.unref();
      },

      onMessage(event, ws) {
        if (!withinQuota()) {
          instruments().wsMessages.add(1, { [telemetryAttributes.wsMessageType]: "rate_limited" });
          ws.close(POLICY_VIOLATION, "Too many messages");
          return;
        }
        tracer.startActiveSpan(
          "ws",
          { kind: SpanKind.SERVER, attributes: spanAttributes },
          (span) => {
            const start = performance.now();
            const { type, settled } = receive(event.data, ws, span);
            const attributes = { [telemetryAttributes.wsMessageType]: type };
            span.updateName(`ws ${type}`);
            span.setAttributes(attributes);
            const finish = () => {
              span.end();
              instruments().wsMessages.add(1, attributes);
              instruments().wsMessageDuration.record(
                (performance.now() - start) / 1000,
                attributes,
              );
            };
            if (settled) settled.finally(finish);
            else finish();
          },
        );
      },

      onClose(event, ws) {
        clearTimeout(rejoinTimer);
        if (!session) return;
        const { code, playerId } = session;
        log.info({ closeCode: event.code }, "WebSocket disconnected");
        instruments().connectedPlayers.add(-1);
        if (socketsByPlayer.get(playerId)?.raw !== ws.raw) return;
        socketsByPlayer.delete(playerId);
        roomManager.disconnect(code, playerId);
      },
    };
  }),
  (c) => {
    const session = c.get("session");
    if (session) roomManager.leave(session.code, session.playerId);
    return c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426);
  },
);
