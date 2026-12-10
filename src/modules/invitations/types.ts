export type Invitation = {
  id: string;
  roomCode: string;
  from: { userId: string; pseudo: string; avatarUrl: string | null };
  toUserId: string;
  expiresAt: number;
};

export type InviteError =
  | "ROOM_NOT_FOUND"
  | "NOT_IN_ROOM"
  | "GAME_STARTED"
  | "ROOM_FULL"
  | "ALREADY_IN_ROOM"
  | "FRIEND_NOT_FOUND"
  | "FRIEND_OFFLINE";

export type InviteResult = { ok: true; invitation: Invitation } | { ok: false; code: InviteError };
