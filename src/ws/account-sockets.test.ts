import { describe, expect, test } from "bun:test";
import type { WSContext } from "hono/ws";
import { limits } from "../lib/limits";
import { registerAccountSocket, sendToAccount } from "./account-sockets";
import { POLICY_VIOLATION } from "./sockets";

function fakeSocket() {
  const sent: string[] = [];
  const closed: { code: number; reason: string }[] = [];
  const ws = {
    raw: {},
    send: (data: string) => sent.push(data),
    close: (code: number, reason: string) => closed.push({ code, reason }),
  } as unknown as WSContext;
  return { ws, sent, closed };
}

describe("sockets de compte", () => {
  test("ferme la plus ancienne connexion au-delà du plafond par compte", () => {
    const sockets = Array.from({ length: limits.accountSocketsMax + 1 }, fakeSocket);
    for (const { ws } of sockets) registerAccountSocket("capped", ws);

    expect(sockets[0]?.closed).toEqual([
      { code: POLICY_VIOLATION, reason: "Too many connections" },
    ]);
    for (const { closed } of sockets.slice(1)) expect(closed).toEqual([]);

    sendToAccount("capped", { type: "friends_changed" });
    expect(sockets[0]?.sent).toEqual([]);
    expect(sockets[1]?.sent).toHaveLength(1);
  });

  test("ne plafonne pas les comptes entre eux", () => {
    const first = fakeSocket();
    registerAccountSocket("a", first.ws);
    for (let i = 0; i < limits.accountSocketsMax; i++) registerAccountSocket("b", fakeSocket().ws);
    expect(first.closed).toEqual([]);
  });
});
