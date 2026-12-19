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

export function applyRule(rule: WheelRuleId, score: TakeScore): TakeScore {
  switch (rule) {
    case "double":
      return { ...score, total: score.total * DOUBLE_FACTOR };
    case "bonus":
      return isScored(score) ? { ...score, total: score.total + BONUS_POINTS } : score;
    default:
      return score;
  }
}
