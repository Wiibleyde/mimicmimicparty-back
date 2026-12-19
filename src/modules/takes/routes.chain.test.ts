import { describe, expect, test } from "bun:test";
import { activePlayerId } from "../../game/core/chain-selectors";
import { waitFor } from "../../testing/wait-for";
import { type Ctx, errorCode, imitating, submitTake, takePath, upload } from "./routes-fixtures";

const tokenOf = ({ host, guests }: Ctx, playerId: string) =>
  [host, ...guests].find((p) => p.playerId === playerId)?.sessionToken ?? "";

describe("prises en mode Téléphone sans fil", () => {
  test("relaie la prise du maillon au joueur suivant, et seulement pendant son tour", async () => {
    const ctx = await imitating({ chain: true, guestNames: ["Bob", "Carol"] });
    const first = activePlayerId(ctx.room.game) ?? "";
    const waiting = [ctx.host, ...ctx.guests].find((p) => p.playerId !== first);

    const refused = await upload(ctx, { token: waiting?.sessionToken });
    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("INVALID_PHASE");
    expect((await upload(ctx, { token: tokenOf(ctx, first) })).status).toBe(201);
    expect((await ctx.router.request(takePath(ctx, first))).status).toBe(404);

    submitTake(ctx, first);
    expect(ctx.room.game.phase).toBe("loading");
    expect(ctx.service.sourceTakeUrl(ctx.room)).toBe(takePath(ctx, first));
    expect((await ctx.router.request(takePath(ctx, first))).status).toBe(200);

    const second = activePlayerId(ctx.room.game) ?? "";
    ctx.rooms.ready(ctx.room.code, second, ctx.roundId);
    await waitFor(() => ctx.room.game.phase === "imitating");
    expect((await upload(ctx, { token: tokenOf(ctx, second) })).status).toBe(201);
    submitTake(ctx, second);
    expect(ctx.service.sourceTakeUrl(ctx.room)).toBe(takePath(ctx, second));
    expect((await ctx.router.request(takePath(ctx, first))).status).toBe(404);
  });
});
