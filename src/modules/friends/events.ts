type FriendsListener = (userIds: readonly string[]) => void;

export type FriendEvents = ReturnType<typeof createFriendEvents>;

export function createFriendEvents() {
  const listeners = new Set<FriendsListener>();
  return {
    onFriendsChanged(listener: FriendsListener) {
      listeners.add(listener);
    },
    friendsChanged(userIds: readonly string[]) {
      for (const listener of listeners) listener(userIds);
    },
  };
}

export const friendEvents = createFriendEvents();
