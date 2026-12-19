export type FriendshipStatus = "PENDING" | "ACCEPTED";

export type Friendship = { otherId: string; requesterId: string; status: FriendshipStatus };

export type FriendView = { userId: string; pseudo: string; avatarUrl: string | null };

export type FriendList = {
  friends: (FriendView & { online: boolean })[];
  incoming: FriendView[];
  outgoing: FriendView[];
  blocked: FriendView[];
};

export type RequestError =
  | "USER_NOT_FOUND"
  | "CANNOT_FRIEND_SELF"
  | "USER_BLOCKED"
  | "ALREADY_FRIENDS"
  | "REQUEST_ALREADY_SENT";

export type FriendResult<E extends string> = { ok: true } | { ok: false; code: E };
