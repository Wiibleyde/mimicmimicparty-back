import { describe, expect, test } from "bun:test";
import { parseAliases } from "./schemas";

describe("parseAliases", () => {
  test("découpe, nettoie et dédoublonne", () => {
    expect(parseAliases(" a, b,,a ")).toEqual(["a", "b"]);
    expect(parseAliases(undefined)).toEqual([]);
  });
});
