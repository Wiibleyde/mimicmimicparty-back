import type { TakeScore } from "../scoring/take";

export const wheelRuleIds = [
  "saturated",
  "double",
  "echo",
  "bonus",
  "transposed",
  "chopped",
  "fart",
] as const;

export type WheelRuleId = (typeof wheelRuleIds)[number];

const DOUBLE_FACTOR = 2;
const BONUS_POINTS = 50;

export function drawRule(random: () => number): WheelRuleId {
  return wheelRuleIds[Math.floor(random() * wheelRuleIds.length)] as WheelRuleId;
}

const isScored = (score: TakeScore) => score.pitch !== null || score.rhythm !== null;

/** Points du Son mystère : x2 pour tous, +50 pour ceux qui marquent déjà. */
export function applyRuleToPoints(rule: WheelRuleId | null, points: number): number {
  if (rule === "double") return points * DOUBLE_FACTOR;
  return rule === "bonus" && points > 0 ? points + BONUS_POINTS : points;
}

export function applyRule(rule: WheelRuleId | null, score: TakeScore): TakeScore {
  switch (rule) {
    case "double":
      return { ...score, total: score.total * DOUBLE_FACTOR };
    case "bonus":
      return isScored(score) ? { ...score, total: score.total + BONUS_POINTS } : score;
    default:
      return score;
  }
}
