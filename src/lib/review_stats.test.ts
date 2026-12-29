/**
 * Tests for the card's review figures (lib/review_stats) and for the on-demand
 * registration of cluster_extra_detail in Super Light Mode.
 * Run with `npm test`.
 */
import './sdk_test_env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QueueInteractionScore as S } from '@remnote/plugin-sdk';
import { computeReviewStats } from './review_stats';
import { clusterExtraDetailOnDemand } from './cluster_extra_detail';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

describe('computeReviewStats', () => {
  it('no history: zeros', () => {
    assert.deepEqual(computeReviewStats([], null, NOW), {
      reps: 0, totalMinutes: 0, lapses: 0, cardAgeText: '0 days', costText: '',
    });
  });

  it('counts gradeable reps, lapses, time and age since the last reset', () => {
    const history = [
      { date: NOW - 400 * DAY, score: S.AGAIN, responseTime: 60_000 },
      { date: NOW - 300 * DAY, score: S.RESET },
      { date: NOW - 10 * DAY, score: S.AGAIN, responseTime: 30_000 },
      { date: NOW - 5 * DAY, score: S.GOOD, responseTime: 30_000 },
      { date: NOW - 4 * DAY, score: S.TOO_EARLY, responseTime: 99_000 },
    ];
    const due = computeReviewStats(history, NOW - DAY, NOW);
    assert.equal(due.reps, 2);
    assert.equal(due.lapses, 1);
    assert.equal(due.totalMinutes, 1);
    assert.equal(due.cardAgeText, '10.0d');
    assert.equal(due.costText, '36.5 min/year');
    // Scheduled ahead: the cost is spread over the coverage, 10 + 355 days.
    assert.equal(computeReviewStats(history, NOW + 355 * DAY, NOW).costText, '1.0 min/year');
  });
});

describe('clusterExtraDetailOnDemand', () => {
  it('registers once, unregisters once, in order', async () => {
    const calls: string[] = [];
    const plugin: any = {
      app: {
        registerWidget: async () => {
          await new Promise((r) => setTimeout(r, 5));
          calls.push('register');
        },
        unregisterWidget: async () => void calls.push('unregister'),
      },
    };
    const apply = clusterExtraDetailOnDemand(plugin);
    void apply(false);
    void apply(true);
    void apply(true);
    void apply(false);
    await apply(false);
    assert.deepEqual(calls, ['register', 'unregister']);
    await apply(true);
    assert.deepEqual(calls, ['register', 'unregister', 'register']);
  });
});
