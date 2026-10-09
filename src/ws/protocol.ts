export type ClientMessage =
  | { type: "ping"; payload: { ts: number } }
  | { type: "echo"; payload: { text: string } }
  | { type: "create_room"; payload: { nickname: string } }
  | { type: "join_room"; payload: { code: string; nickname: string } };

export type ServerMessage =
  | { type: "welcome"; payload: { clientId: string } }
  | { type: "pong"; payload: { ts: number } }
  | { type: "echo"; payload: { text: string } }
  | {
      type: "room_joined";
      payload: {
        code: string;
        playerId: string;
        hostId: string;
        players: { id: string; nickname: string }[];
      };
    }
  | { type: "error"; payload: { code: ErrorCode; message: string } };

export type ErrorCode =
  | "INVALID_JSON"
  | "INVALID_MESSAGE"
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "NICKNAME_TAKEN"
  | "ALREADY_IN_ROOM";

export const NICKNAME_MAX_LENGTH = 20;

export type ParseResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; code: ErrorCode; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseNickname(payload: unknown): string | undefined {
  const nickname =
    isRecord(payload) && typeof payload.nickname === "string" ? payload.nickname.trim() : "";
  return nickname && nickname.length <= NICKNAME_MAX_LENGTH ? nickname : undefined;
}

export function parseClientMessage(raw: string | Buffer): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(typeof raw === "string" ? raw : raw.toString());
  } catch {
    return { ok: false, code: "INVALID_JSON", message: "Message is not valid JSON" };
  }

  if (!isRecord(data) || typeof data.type !== "string") {
    return { ok: false, code: "INVALID_MESSAGE", message: "Message must have a string `type`" };
  }

  const payload = data.payload;

  switch (data.type) {
    case "ping":
      if (isRecord(payload) && typeof payload.ts === "number") {
        return { ok: true, message: { type: "ping", payload: { ts: payload.ts } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`ping` requires a numeric `payload.ts`",
      };
    case "echo":
      if (isRecord(payload) && typeof payload.text === "string") {
        return { ok: true, message: { type: "echo", payload: { text: payload.text } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: "`echo` requires a string `payload.text`",
      };
    case "create_room": {
      const nickname = parseNickname(payload);
      if (nickname) {
        return { ok: true, message: { type: "create_room", payload: { nickname } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: `\`create_room\` requires a \`payload.nickname\` of 1 to ${NICKNAME_MAX_LENGTH} characters`,
      };
    }
    case "join_room": {
      const code = isRecord(payload) && typeof payload.code === "string" ? payload.code.trim() : "";
      const nickname = parseNickname(payload);
      if (code && nickname) {
        return { ok: true, message: { type: "join_room", payload: { code, nickname } } };
      }
      return {
        ok: false,
        code: "INVALID_MESSAGE",
        message: `\`join_room\` requires a \`payload.code\` and a \`payload.nickname\` of 1 to ${NICKNAME_MAX_LENGTH} characters`,
      };
    }
    default:
      return { ok: false, code: "INVALID_MESSAGE", message: `Unknown message type: ${data.type}` };
  }
}

export function serialize(message: ServerMessage): string {
  return JSON.stringify(message);
}
