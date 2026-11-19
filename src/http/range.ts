import type { Context } from "hono";
import type { StoredFile } from "../infra/storage";

export type RangeRequest =
  | { kind: "full" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "unsatisfiable" };

const SINGLE_RANGE = /^bytes=(\d*)-(\d*)$/;

/** `end` est inclus, comme dans `Content-Range`. Une plage illisible ou multiple renvoie le fichier entier (RFC 9110). */
export function parseRange(header: string | undefined, size: number): RangeRequest {
  const match = header ? SINGLE_RANGE.exec(header.trim()) : null;
  if (!match) return { kind: "full" };
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return { kind: "full" };
  if (first === "") {
    const suffix = Number(last);
    if (suffix === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "partial", start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(first);
  const end = last === "" ? size - 1 : Number(last);
  if (last !== "" && end < start) return { kind: "full" };
  if (start >= size) return { kind: "unsatisfiable" };
  return { kind: "partial", start, end: Math.min(end, size - 1) };
}

/** Sert `file` en entier (200) ou la plage demandée par `Range` (206, 416 si hors du fichier). */
export async function sendRanged(
  c: Context,
  file: StoredFile,
  rangeHeader: string | undefined,
  headers: Record<string, string>,
) {
  const base = { ...headers, "Accept-Ranges": "bytes" };
  const range = parseRange(rangeHeader, file.size);
  if (range.kind === "unsatisfiable") {
    return c.body(null, 416, { ...base, "Content-Range": `bytes */${file.size}` });
  }
  // Octets plutôt qu'un flux : Bun ignore Content-Length sur un flux et répond en chunked.
  if (range.kind === "full") {
    return c.body(await file.slice(0, file.size).arrayBuffer(), 200, {
      ...base,
      "Content-Length": String(file.size),
    });
  }
  const { start, end } = range;
  return c.body(await file.slice(start, end + 1).arrayBuffer(), 206, {
    ...base,
    "Content-Length": String(end - start + 1),
    "Content-Range": `bytes ${start}-${end}/${file.size}`,
  });
}
