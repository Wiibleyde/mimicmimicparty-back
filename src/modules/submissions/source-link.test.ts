import { describe, expect, test } from "bun:test";
import { isAcceptableSource } from "./source-link";

describe("isAcceptableSource", () => {
  test.each([
    "https://www.youtube.com/watch?v=abc",
    "https://youtu.be/abc",
    "https://m.youtube.com/watch?v=abc",
    "https://soundcloud.com/artiste/titre",
    "https://on.soundcloud.com/xyz",
    "https://snd.sc/xyz",
    "youtube.com/watch?v=abc",
    "ma chaîne préférée",
    "Note : vu dans une vidéo https://exemple.fr",
    "chat.mp3",
  ])("accepte %s", (source) => {
    expect(isAcceptableSource(source)).toBe(true);
  });

  test.each([
    ["un domaine hors liste", "https://example.test/chat"],
    ["http", "http://youtube.com/watch?v=abc"],
    ["un sous-domaine trompeur", "https://youtube.com.exemple.fr/watch"],
    ["un suffixe trompeur", "https://notyoutube.com/watch"],
    ["des identifiants dans l'URL", "https://youtube.com@exemple.fr/watch"],
    ["javascript", "javascript:alert(1)"],
    ["data", "data:text/html,x"],
    ["ftp", "ftp://youtube.com/x"],
    ["www sans liste", "www.exemple.fr/x"],
    ["une URL invalide", "https://"],
  ])("refuse %s", (_, source) => {
    expect(isAcceptableSource(source)).toBe(false);
  });
});
