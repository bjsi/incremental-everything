import { QueueInteractionScore } from '@remnote/plugin-sdk';
import { formatStabilityDays } from './utils';

/* The review figures of a card, from its repetition history alone. Shared by
   card_info_bar and its slim version for phones (card_info_bar_light), so the two
   show the same numbers. */

export interface ReviewStats {
  /** Gradeable repetitions (Again, Hard, Good, Easy) since the last reset. */
  reps: number;
  totalMinutes: number;
  lapses: number;
  cardAgeText: string;
  /** Time per year of coverage (or of age, when the card is due); '' when unknown. */
  costText: string;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MS_PER_YEAR = MS_PER_DAY * 365;

const GRADEABLE = [
  QueueInteractionScore.AGAIN,
  QueueInteractionScore.HARD,
  QueueInteractionScore.GOOD,
  QueueInteractionScore.EASY,
];

export function computeReviewStats(
  history: ReadonlyArray<{ date: number; score: number; responseTime?: number }> | null | undefined,
  nextRepetitionTime?: number | null,
  now: number = Date.now()
): ReviewStats {
  if (!history || history.length === 0) {
    return { reps: 0, totalMinutes: 0, lapses: 0, cardAgeText: '0 days', costText: '' };
  }

  const sorted = [...history].sort((a, b) => a.date - b.date);
  const lastResetIndex = sorted.map((h) => h.score).lastIndexOf(QueueInteractionScore.RESET);
  const afterReset = lastResetIndex !== -1 ? sorted.slice(lastResetIndex + 1) : sorted;

  const firstRepDate = afterReset.length > 0 ? afterReset[0].date : null;
  const cardAgeMs = firstRepDate ? now - firstRepDate : 0;
  const cardAgeText = formatStabilityDays(Math.max(0, Math.floor(cardAgeMs / MS_PER_DAY)));

  const gradeable = afterReset.filter((h) => GRADEABLE.includes(h.score));
  const lapses = gradeable.filter((h) => h.score === QueueInteractionScore.AGAIN).length;
  const totalMs = gradeable.reduce((acc, h) => acc + (h.responseTime || 0), 0);
  const totalMinutes = Math.round(totalMs / 6000) / 10; // ms → min, 1 decimal

  let costText = '';
  if (firstRepDate && totalMinutes > 0) {
    const nextMs = nextRepetitionTime ? new Date(nextRepetitionTime).getTime() : 0;
    const years = (nextMs > now ? nextMs - firstRepDate : cardAgeMs) / MS_PER_YEAR;
    if (years > 0) costText = `${(totalMinutes / years).toFixed(1)} min/year`;
  }

  return { reps: gradeable.length, totalMinutes, lapses, cardAgeText, costText };
}
