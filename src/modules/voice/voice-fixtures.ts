import { createRoomManager } from "../../game/runtime/room-manager";
import type { VoiceServer } from "../../infra/livekit";
import { testAccounts } from "../../testing/account-fixtures";
import { createMemoryAuditRepository } from "../audit/memory-repository";
import { createAuditLog } from "../audit/service";
import { createModerationEvents } from "../moderation/events";
import { createVoiceRoutes } from "./routes";
import { createVoiceService } from "./service";

/** Remplace LiveKit : garde les droits de chaque participant et lit des webhooks non signés. */
export function fakeVoiceServer() {
  const rights = new Map<string, boolean>();
  const removed: string[] = [];
  const closed: string[] = [];
  const server: VoiceServer = {
    url: "ws://voice.test",
    openRoom: async () => {},
    closeRoom: async (room) => {
      closed.push(room);
    },
    joinToken: async (room, identity) => `${room}:${identity}`,
    setCanPublish: async (_room, identity, canPublish) => {
      rights.set(identity, canPublish);
    },
    removeParticipant: async (_room, identity) => {
      rights.delete(identity);
      removed.push(identity);
    },
    readWebhook: async (body, authorization) => {
      if (authorization !== "signed") throw new Error("invalid signature");
      return JSON.parse(body);
    },
  };
  return { server, rights, removed, closed };
}

export function voiceSetup({
  configured = true,
  isMuted = async () => false,
}: {
  configured?: boolean;
  isMuted?: (userId: string) => Promise<boolean>;
} = {}) {
  const rooms = createRoomManager(
    {
      soundPool: async () => ({ ok: true, soundIds: ["a", "b", "c", "d"] }),
      referenceFeatures: async () => new Map(),
      soundNames: async () => new Map(),
    },
    { random: () => 0 },
  );
  const voice = fakeVoiceServer();
  const audit = createMemoryAuditRepository();
  const sanctions = createModerationEvents();
  const service = createVoiceService({
    rooms,
    server: configured ? voice.server : undefined,
    isMuted,
    sanctions,
    audit: createAuditLog(audit),
  });
  const accounts = testAccounts();
  const router = createVoiceRoutes(service, accounts.service);
  const host = rooms.create("Alice", undefined, {
    account: { userId: "u-alice", avatarUrl: null },
  });
  const { room } = host;
  const guest = rooms.join(room.code, "Bob");
  if (!guest.ok) throw new Error(guest.code);

  const webhook = (event: string, identity: string, sid = `PA_${identity}`, code = room.code) =>
    service.receiveWebhook(
      JSON.stringify({ event, room: { name: code }, participant: { identity, sid } }),
      "signed",
    );

  return { rooms, room, host, guest, voice, sanctions, audit, accounts, service, router, webhook };
}

export type VoiceSetup = ReturnType<typeof voiceSetup>;

export const requestToken = (
  { router, room }: VoiceSetup,
  sessionToken: string,
  code = room.code,
) =>
  router.request("/voice/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ code }),
  });

/** Laisse passer les appels à LiveKit en file. */
export const settle = () => Bun.sleep(0);
