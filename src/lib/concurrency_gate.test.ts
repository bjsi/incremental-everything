/**
 * Tests for the counting gate that bounds the scope builder's fan-out. Run with `npm test`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createConcurrencyGate } from './concurrency_gate';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('createConcurrencyGate', () => {
  it('never runs more than the limit at once, and runs everything', async () => {
    const gate = createConcurrencyGate(3);
    let running = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        gate(async () => {
          running++;
          peak = Math.max(peak, running);
          await tick();
          running--;
          return i * 2;
        })
      )
    );
    assert.equal(peak, 3);
    assert.deepEqual(results, Array.from({ length: 20 }, (_, i) => i * 2));
  });

  it('starts tasks in the order they arrived', async () => {
    const gate = createConcurrencyGate(1);
    const started: number[] = [];
    await Promise.all(
      [0, 1, 2, 3].map((i) =>
        gate(async () => {
          started.push(i);
          await tick();
        })
      )
    );
    assert.deepEqual(started, [0, 1, 2, 3]);
  });

  it('frees the slot of a task that throws', async () => {
    const gate = createConcurrencyGate(1);
    await assert.rejects(gate(async () => {
      throw new Error('boom');
    }));
    assert.equal(await gate(async () => 'next'), 'next');
  });
});
