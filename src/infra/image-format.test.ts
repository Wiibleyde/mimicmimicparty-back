import { expect, test } from "bun:test";
import { detectImageFormat } from "./image-format";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...part].map((char) => char.charCodeAt(0)) : part,
    ),
  );

test.each([
  ["png", bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a])],
  ["jpeg", bytes([0xff, 0xd8, 0xff, 0xe0])],
  ["webp", bytes("RIFF", [0, 0, 0, 0], "WEBP")],
  [null, bytes("GIF89a")],
  [null, bytes("RIFF", [0, 0, 0, 0], "WAVE")],
  [null, new Uint8Array()],
])("reconnaît %p d'après la signature", (format, data) => {
  expect(detectImageFormat(data)).toBe(format as never);
});
