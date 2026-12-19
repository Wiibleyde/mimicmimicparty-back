import { z } from "@hono/zod-openapi";
import type { AudienceClientMessage } from "./protocol";

const audienceMessageSchema: z.ZodType<AudienceClientMessage> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping"), payload: z.object({ ts: z.number() }) }),
  z.object({
    type: z.literal("rejoin"),
    payload: z.object({ code: z.string(), sessionToken: z.string() }),
  }),
  z.object({
    type: z.literal("overlay"),
    payload: z.object({ code: z.string(), token: z.string() }),
  }),
  z.object({
    type: z.literal("vote"),
    payload: z.object({ roundId: z.string(), targetPlayerId: z.string() }),
  }),
]);

/** Le public n'a que ces messages : une commande de joueur est refusée avant d'être lue. */
export function parseAudienceMessage(raw: string): AudienceClientMessage | undefined {
  try {
    return audienceMessageSchema.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
}
