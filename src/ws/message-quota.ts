import type { RateWindow } from "../lib/limits";

export function messageQuota({ max, windowMs }: RateWindow) {
  let count = 0;
  let resetAt = 0;
  return () => {
    const now = Date.now();
    if (now >= resetAt) {
      count = 0;
      resetAt = now + windowMs;
    }
    return ++count <= max;
  };
}
