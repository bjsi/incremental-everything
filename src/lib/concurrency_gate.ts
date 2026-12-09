// lib/concurrency_gate.ts

/**
 * A counting gate: at most `limit` tasks run at once, the rest wait their turn in
 * order.
 */
export function createConcurrencyGate(limit: number) {
  let running = 0;
  const waiting: Array<() => void> = [];
  const release = () => {
    const next = waiting.shift();
    // Hand the slot straight to the next task, so `running` never dips and a
    // newcomer cannot jump the line.
    if (next) next();
    else running--;
  };
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (running < limit) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      release();
    }
  };
}
