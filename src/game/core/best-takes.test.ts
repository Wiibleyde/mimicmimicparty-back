import { expect, test } from "bun:test";
import { bestTakes } from "./best-takes";
import { leave, loaded, run, submit } from "./machine-fixtures";

const all = () => true;
const revealed = (a: number, b: number) =>
  run([...loaded, "tick", submit("a", 100, a), submit("b", 100, b)]).state;

test("garde les N meilleures prises, de la meilleure à la moins bonne", () => {
  const state = revealed(40, 70);
  expect(bestTakes(state, 2, all)).toEqual([
    { playerId: "b", score: 70 },
    { playerId: "a", score: 40 },
  ]);
  expect(bestTakes(state, 1, all)).toEqual([{ playerId: "b", score: 70 }]);
});

test("passe à la suivante quand la meilleure n'est pas éligible", () => {
  expect(bestTakes(revealed(40, 70), 1, (id) => id !== "b")).toEqual([
    { playerId: "a", score: 40 },
  ]);
});

test("ignore une prise à 0 et celle d'un joueur parti", () => {
  expect(bestTakes(revealed(0, 70), 2, all)).toEqual([{ playerId: "b", score: 70 }]);
  const { state } = run([leave("b")], undefined, revealed(40, 70));
  expect(bestTakes(state, 2, all)).toEqual([{ playerId: "a", score: 40 }]);
});
