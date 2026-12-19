import { expect, test } from "bun:test";
import type { Room } from "../game/runtime/room";
import { throttleByRoom } from "./throttle-by-room";

test("envoie le premier changement, puis regroupe les suivants par salle", async () => {
  const sent: string[] = [];
  const notify = throttleByRoom(20, ({ code }) => sent.push(code));
  const [a, b] = [{ code: "a" } as Room, { code: "b" } as Room];
  for (const room of [a, a, a, b]) notify(room);
  expect(sent).toEqual(["a", "b"]);
  await Bun.sleep(80);
  expect(sent).toEqual(["a", "b", "a"]);
});
