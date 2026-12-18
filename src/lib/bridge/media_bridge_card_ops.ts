/**
 * Local Media Bridge — `card-rate`: an outside tool that practises RemNote's cards
 * itself (the Corpus Reader's own queue) records a rating on one card.
 *
 * The SDK's only write is `card.updateCardRepetitionStatus(score)`, which stores the
 * repetition dated NOW with no answer time (findings/PLUGIN_BRIDGE_AND_SDK.md,
 * "Writing reviews"). So the caller keeps the true date and answer time in its own
 * log, and this op answers the date RemNote stored, which is how the two are paired.
 *
 * Job: {remIds: [rem], cardType: 'f' | 'b' | <cloze id>, score: 0 | 0.5 | 1 | 1.5 | 'reset',
 *       since?: ms}
 *
 * `reset` (v1.0.310) is RemNote's own Reset: the card starts again. The Corpus Reader asks it
 * for a card whose edit changed what it asks ("Start this card again in RemNote").
 *
 * `since` makes a resend safe: when the card's last repetition is at or after it and
 * has the same score, the rating is taken as already recorded (the caller passes the
 * time of its first attempt) and nothing is written.
 *
 * After the rating the plugin's card priority cache is told, as after a rating in the queue
 * (batched: updateCardPriorityCacheAfterRating), so its due data follows.
 *
 * A Rem created a moment ago may not have its cards yet: the op waits a few seconds
 * for the card of that type to appear.
 */
import { Card, QueueInteractionScore, ReactRNPlugin } from '@remnote/plugin-sdk';
import type { BridgeOpJob, BridgeOpResult } from './media_bridge_ops';
import { updateCardPriorityCacheAfterRating } from '../card_priority/cache';
import { shouldUseLightMode } from '../mobileUtils';

const fail = (summary: string): BridgeOpResult => ({ ok: false, summary, message: summary });

const SCORES: Record<string, QueueInteractionScore> = {
  '0': QueueInteractionScore.AGAIN,
  '0.5': QueueInteractionScore.HARD,
  '1': QueueInteractionScore.GOOD,
  '1.5': QueueInteractionScore.EASY,
  // "Start this card again": the Corpus Reader's tick on an edit that changes what the card asks
  reset: QueueInteractionScore.RESET,
};
const SCORE_NAMES: Record<string, string> = { '0': 'Again', '0.5': 'Hard', '1': 'Good', '1.5': 'Easy', reset: 'Reset' };
const CARD_WAIT_MS = 12_000;

/** 'f' | 'b' | the cloze id, as RemNote stores a card's type (`c`). */
export function cardTypeKey(card: Pick<Card, 'type'>): string {
  const type = card.type as unknown;
  if (type === 'forward') return 'f';
  if (type === 'backward') return 'b';
  return String((type as { clozeId?: string } | undefined)?.clozeId ?? '');
}

const lastRep = (card: Card) => {
  const history = card.repetitionHistory ?? [];
  return history.length ? history[history.length - 1] : undefined;
};

export async function runCardRate(plugin: ReactRNPlugin, job: BridgeOpJob): Promise<BridgeOpResult> {
  const remId = job.remIds[0];
  const want = String(job.cardType ?? '');
  const scoreKey = String(job.score);
  if (!remId || !want) return fail('card-rate needs a rem and a card type (f, b or a cloze id)');
  if (!(scoreKey in SCORES)) return fail(`card-rate takes the scores 0, 0.5, 1, 1.5 and reset, not “${scoreKey}”`);
  const score = SCORES[scoreKey];
  const since = typeof job.since === 'number' && job.since > 0 ? job.since : undefined;

  const rem = await plugin.rem.findOne(remId);
  if (!rem) return fail('rem not found');

  // The card is looked up again through plugin.card: a Card from rem.getCards() carries the
  // rem namespace's caller, and its updateCardRepetitionStatus asks the host for
  // "rem.updateCardRepetitionStatus", which does not exist (SDK 0.0.46, seen 2026-12-02).
  let card: Card | undefined;
  const deadline = Date.now() + CARD_WAIT_MS;
  for (;;) {
    const found = ((await rem.getCards()) ?? []).find((c) => cardTypeKey(c) === want);
    card = found ? await plugin.card.findOne(found._id) : undefined;
    if (card || Date.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  if (!card) {
    const have = ((await rem.getCards()) ?? []).map(cardTypeKey).join(', ') || 'none';
    return fail(`the rem has no card of type “${want}” that RemNote shows (its cards: ${have})`);
  }

  const before = lastRep(card);
  if (since !== undefined && before && Number(before.date) >= since && before.score === score) {
    return {
      ok: true,
      already: true,
      summary: `already rated ${SCORE_NAMES[scoreKey]}`,
      cardId: card._id,
      date: Number(before.date),
      next: card.nextRepetitionTime ?? null,
      reps: (card.repetitionHistory ?? []).length,
    };
  }

  const count = (card.repetitionHistory ?? []).length;
  await card.updateCardRepetitionStatus(score);

  // The write is acknowledged before the card object here is refreshed: read it back.
  let after: Card | undefined;
  const readDeadline = Date.now() + 6_000;
  for (;;) {
    after = await plugin.card.findOne(card._id);
    if ((after?.repetitionHistory ?? []).length > count || Date.now() > readDeadline) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const stored = after ? lastRep(after) : undefined;
  if (!after || (after.repetitionHistory ?? []).length <= count || !stored) {
    return { ...fail('RemNote took the rating but the card does not show it yet'), cardId: card._id, unconfirmed: true };
  }
  // As a rating in the queue: the card cache's due data for this Rem, batched with the others.
  // Light Mode keeps no card cache.
  if (!(await shouldUseLightMode(plugin))) updateCardPriorityCacheAfterRating(plugin, rem._id);
  return {
    ok: true,
    summary: `rated ${SCORE_NAMES[scoreKey]}`,
    cardId: card._id,
    date: Number(stored.date),
    next: after.nextRepetitionTime ?? null,
    reps: (after.repetitionHistory ?? []).length,
  };
}
