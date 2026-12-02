/**
 * Flashcard ratings made in the Corpus Reader (PSCPP-Semantic-Search, reader/practice.py).
 *
 * The reader delivers a rating through the Local Media Bridge's `card-rate`, and a plugin
 * can only write a review as "now, answered in 0 s" (findings/PLUGIN_BRIDGE_AND_SDK.md).
 * The reader keeps the true answer time in its own log; the helper hands that log over
 * (`/reader/reviews`), and the Study Dashboard puts the time back on the review RemNote
 * holds. Only `responseTime` changes: the review's date stays RemNote's, because ghost
 * reps of deleted cards are told from live ones by their date.
 */
import { HISTORY_HELPER_URL } from './history_archive';

interface ReaderReview {
  rn_card?: string | null;
  remnote_date?: number | null;
  seconds?: number | null;
  state?: string;
}

/** card id → (review date in RemNote, ms → answer time, ms). */
let times = new Map<string, Map<number, number>>();
/** When the helper was last asked, in this realm (each widget has its own). */
let lastAsked = 0;
/** A review RemNote dated within this of the reader's record is the same one. */
const NEAR_MS = 5000;

export function setReaderReviews(reviews: ReaderReview[]) {
  const next = new Map<string, Map<number, number>>();
  for (const r of reviews) {
    if (r.state !== 'delivered' || !r.rn_card || typeof r.remnote_date !== 'number') continue;
    if (typeof r.seconds !== 'number' || r.seconds <= 0) continue;
    let byDate = next.get(r.rn_card);
    if (!byDate) next.set(r.rn_card, (byDate = new Map()));
    byDate.set(r.remnote_date, Math.round(r.seconds * 1000));
  }
  times = next;
}

/** The card's history with the reader's answer times on the reviews it delivered. */
export function withReaderTimes<T = any>(cardId: string, history: T[]): T[] {
  const byDate = times.get(cardId);
  if (!byDate || !history?.length) return history;
  return history.map((item) => {
    const rep = item as { date?: number; responseTime?: number } | null;
    if (typeof rep?.date !== 'number' || (rep.responseTime ?? 0) > 0) return item;
    const at = rep.date;
    let ms = byDate.get(at);
    if (ms === undefined) {
      for (const [date, t] of byDate) if (Math.abs(date - at) <= NEAR_MS) { ms = t; break; }
    }
    return ms === undefined ? item : ({ ...rep, responseTime: ms } as T);
  });
}

/**
 * Asks the helper for the reader's log and keeps it for withReaderTimes. Quiet when the
 * helper or the reader is not running: the reviews then keep their 0 s.
 */
export async function loadReaderReviews(headers: Record<string, string>, timeoutMs = 2500): Promise<number> {
  lastAsked = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${HISTORY_HELPER_URL}/reader/reviews`, { method: 'POST', headers, body: '{}', signal: controller.signal });
    const body = await res.json();
    if (!body?.ok || !Array.isArray(body.reviews)) return 0;
    setReaderReviews(body.reviews);
    return times.size;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * For widgets that must not wait (the card info bar, the queue session): asks the helper
 * in the background, at most once per `maxAgeMs`, and returns at once. withReaderTimes
 * then uses whatever the last answer was, so the first card after a start shows RemNote's
 * 0 s and the following ones the reader's times.
 */
export function refreshReaderReviewsInBackground(getHeaders: () => Promise<Record<string, string>>, maxAgeMs = 5 * 60_000): void {
  if (Date.now() - lastAsked < maxAgeMs) return;
  lastAsked = Date.now();
  void getHeaders().then((headers) => loadReaderReviews(headers, 4000)).catch(() => 0);
}

// ---------------------------------------------------------------------------
// Time spent in the Corpus Reader itself: reading its chunks and listening to their audio.

/** One notes Rem, one kind, one hour: the reader's /api/study/time. */
export interface CorpusTimeRow {
  rem: string;
  kind: 'read' | 'listen';
  /** ms: the first moment of that hour's reading or listening. */
  at: number;
  seconds: number;
  book?: string;
}

/** The reader's reading and listening time, or null when the helper or the reader is not running. */
export async function fetchCorpusTime(headers: Record<string, string>, timeoutMs = 6000): Promise<CorpusTimeRow[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${HISTORY_HELPER_URL}/reader/time`, { method: 'POST', headers, body: '{}', signal: controller.signal });
    const body = await res.json();
    if (!body?.ok || !Array.isArray(body.rows) || body.reader) return null;
    return (body.rows as CorpusTimeRow[]).filter(
      (r) => r && typeof r.rem === 'string' && (r.kind === 'read' || r.kind === 'listen') && typeof r.at === 'number' && r.seconds > 0
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
