import {
  AccessToken,
  RoomServiceClient,
  ServerError,
  TrackSource,
  type WebhookEvent,
  WebhookReceiver,
} from "livekit-server-sdk";
import type { VoiceSource } from "../game/core/voice-policy";
import { env } from "../lib/env";

const TOKEN_TTL = "1m";
const REQUEST_TIMEOUT_SECONDS = 3;
const EMPTY_ROOM_TIMEOUT_SECONDS = 60;

const TRACK_SOURCES = { microphone: TrackSource.MICROPHONE, camera: TrackSource.CAMERA };

export type VoiceServer = {
  url: string;
  openRoom(room: string): Promise<void>;
  closeRoom(room: string): Promise<void>;
  joinToken(room: string, identity: string): Promise<string>;
  setPublishSources(room: string, identity: string, sources: VoiceSource[]): Promise<void>;
  removeParticipant(room: string, identity: string): Promise<void>;
  /** Échoue si la signature ne correspond pas à la clé d'API. */
  readWebhook(body: string, authorization: string | undefined): Promise<WebhookEvent>;
};

type LivekitConfig = { url: string; apiUrl: string; apiKey: string; apiSecret: string };

async function ignoreMissing(request: Promise<unknown>) {
  try {
    await request;
  } catch (err) {
    if (!(err instanceof ServerError && err.code === "not_found")) throw err;
  }
}

export function createVoiceServer({ url, apiUrl, apiKey, apiSecret }: LivekitConfig): VoiceServer {
  const client = new RoomServiceClient(apiUrl, apiKey, apiSecret, {
    requestTimeout: REQUEST_TIMEOUT_SECONDS,
  });
  const webhooks = new WebhookReceiver(apiKey, apiSecret);

  return {
    url,

    async openRoom(room) {
      await client.createRoom({ name: room, emptyTimeout: EMPTY_ROOM_TIMEOUT_SECONDS });
    },

    closeRoom: (room) => ignoreMissing(client.deleteRoom(room)),

    // Sans droit de parole : il n'est donné qu'à l'arrivée (webhook), selon la phase du moment.
    joinToken(room, identity) {
      const token = new AccessToken(apiKey, apiSecret, { identity, ttl: TOKEN_TTL });
      token.addGrant({
        roomJoin: true,
        room,
        canPublish: false,
        canPublishData: false,
        canSubscribe: true,
      });
      return token.toJwt();
    },

    setPublishSources: (room, identity, sources) =>
      ignoreMissing(
        client.updateParticipant(room, identity, {
          permission: {
            canSubscribe: true,
            // Pour LiveKit, une liste vide avec `canPublish` autorise toutes les sources.
            canPublish: sources.length > 0,
            canPublishData: false,
            canPublishSources: sources.map((source) => TRACK_SOURCES[source]),
          },
        }),
      ),

    removeParticipant: (room, identity) => ignoreMissing(client.removeParticipant(room, identity)),

    readWebhook: (body, authorization) => webhooks.receive(body, authorization),
  };
}

const { url, apiUrl, apiKey, apiSecret } = env.livekit;

export const voiceServer =
  url && apiUrl && apiKey && apiSecret
    ? createVoiceServer({ url, apiUrl, apiKey, apiSecret })
    : undefined;
