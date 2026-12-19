type Busy = { ok: false; code: "SERVER_BUSY" };

export function createAnalysisQueue({
  maxRunning,
  maxWaiting,
}: {
  maxRunning: number;
  maxWaiting: number;
}) {
  let running = 0;
  const waiting: (() => void)[] = [];

  return async function enqueue<T>(run: () => Promise<T>): Promise<T | Busy> {
    if (running < maxRunning) {
      running++;
    } else {
      if (waiting.length >= maxWaiting) return { ok: false, code: "SERVER_BUSY" };
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    try {
      return await run();
    } finally {
      // La place passe directement au suivant : la libérer laisserait un nouvel arrivant doubler la file.
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
