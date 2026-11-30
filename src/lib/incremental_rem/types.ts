import { z } from 'zod';
import { PluginRem } from '@remnote/plugin-sdk';
import type { LocalVideoFile } from '../local_video_ref';

export type ActionItemType =
  | 'pdf'
  | 'html'
  | 'youtube'
  | 'youtube-highlight'
  | 'local-video'
  | 'local-video-highlight'
  | 'video'
  | 'rem'
  | 'pdf-highlight'
  | 'html-highlight'
  | 'pdf-note'
  | 'unknown';

export type PDFActionItem = { type: 'pdf'; rem: PluginRem };
export type HTMLActionItem = { type: 'html'; rem: PluginRem };
export type YoutubeActionItem = {
  type: 'youtube';
  rem: PluginRem;
  url: string;
  /** A RemNote video Rem (Upload File › YouTube URL): RemNote's own player can show it too. */
  nativeAvailable?: boolean;
};
export type VideoActionItem = { type: 'video'; rem: PluginRem };
export type RemActionItem = { type: 'rem'; rem: PluginRem };
export type PDFHighlightActionItem = { type: 'pdf-highlight'; rem: PluginRem; extract: PluginRem };
export type HTMLHighlightActionItem = { type: 'html-highlight'; rem: PluginRem; extract: PluginRem };
export type YoutubeHighlightActionItem = {
  type: 'youtube-highlight';
  rem: PluginRem;       // parent YouTube video Rem
  extract: PluginRem;   // child extract Rem
  url: string;
  startTime: number;    // seconds
  endTime: number;      // seconds
  /** The parent is a RemNote video Rem, so RemNote's player can show the extract too. */
  nativeAvailable?: boolean;
};

/** A video file on this computer (the Local Video powerup); `url` is its local-video:// URL. */
export type LocalVideoActionItem = {
  type: 'local-video';
  rem: PluginRem;
  file: LocalVideoFile;
  url: string;
};
/** An extract of a local video: a VideoExtract whose URL is local-video://. */
export type LocalVideoHighlightActionItem = {
  type: 'local-video-highlight';
  rem: PluginRem;       // parent video Rem (the extract itself when it has no parent)
  extract: PluginRem;
  file: LocalVideoFile;
  url: string;
  startTime: number;    // seconds
  endTime: number;      // seconds
};

export type RemAndType =
  | PDFActionItem
  | HTMLActionItem
  | YoutubeActionItem
  | YoutubeHighlightActionItem
  | LocalVideoActionItem
  | LocalVideoHighlightActionItem
  | VideoActionItem
  | RemActionItem
  | PDFHighlightActionItem
  | HTMLHighlightActionItem;

export const IncrementalRep = z.object({
  /**
   * Date of the repetition (when actually reviewed)
   */
  date: z.number(),
  /**
   * The scheduled time of the repetition
   * This is the time when the repetition should have happened
   */
  scheduled: z.number(),
  /**
   * The interval in days that was set for the next review
   */
  interval: z.number().optional(),
  /**
   * True when this entry moved the next-rep date WITHOUT choosing a new interval
   * for the item — the queue's swipe-to-tomorrow / swipe-to-today gestures. The
   * multiplier scheduler skips such an entry when it looks for the interval the
   * item is on, so "carry on tomorrow" does not collapse a long interval to 1.
   */
  keepsInterval: z.boolean().optional(),
  /**
   * Time spent reviewing in seconds
   */
  reviewTimeSeconds: z.number().optional(),
  /**
   * Whether this review was done before the scheduled date
   */
  wasEarly: z.boolean().optional(),
  /**
   * How many days early (negative) or late (positive) the review was
   * Negative = early, Positive = late, 0 = on time
   */
  daysEarlyOrLate: z.number().optional(),
  /**
   * Event type for this history entry:
   * - undefined or 'rep': A regular repetition/review (Next button)
   * - 'rescheduledInQueue': Rescheduled during queue review (Ctrl+J in queue) - counts for interval
   * - 'rescheduledInEditor': Rescheduled from editor (Ctrl+J in editor) - doesn't count for interval
   * - 'manualDateReset': User manually changed the date slot - doesn't count for interval
   * - 'executeRepetition': Execute Repetition command in editor - counts for interval
   * - 'madeIncremental': Marker for when the Rem was made Incremental
   * - 'dismissed': Marker for when the Rem was dismissed
   * - 'importedRep': A review imported from a flashcard whose rem was removed by
   *   'Preserve history & remove'. COUNTS for study-time/rep statistics (the
   *   Study Dashboard) but is intentionally IGNORED by the scheduler for
   *   next-interval computation, since it never belonged to this rem's own
   *   incremental schedule. See context.flashcardName / context.flashcardScore.
   * - 'externalRep': A study session recorded after the fact by the user from the
   *   Repetition History popup ("Add session") — reading done away from RemNote.
   *   It is a genuine repetition of this rem, so it counts for BOTH statistics and
   *   the scheduler's rep count, exactly like 'executeRepetition'.
   * - 'transferred': Marker written on the DESTINATION rem by 'Transfer Incremental
   *   data to parent Rem' (lib/incremental_rem/transfer.ts). The history above it in
   *   the array was studied on a DIFFERENT rem — the one named in
   *   context.transferredFromName — and moved here wholesale. A marker, like
   *   'madeIncremental': it counts for neither statistics nor the scheduler (both
   *   predicates below whitelist, so it is excluded by construction). It is
   *   deliberately NOT a 'madeIncremental' marker, which would reset the scheduler's
   *   rep count and throw away the interval progression the transfer exists to keep.
   * - 'priorityChange': The priority was changed WITHOUT a review or a reschedule —
   *   the Alt+P popup, Quick Priority, an inline edit in a list view. A marker, like
   *   'madeIncremental': it counts for neither statistics nor the scheduler (both
   *   predicates below whitelist, so it is excluded by construction), and exists so
   *   those gestures stop being invisible. Carries `previousPriority` and
   *   `priorityEvent`; the reschedule and review paths do NOT emit one, because the
   *   entry they already write records the new priority itself.
   * - 'movedRep': Study time moved here from a review of ANOTHER rem with "Move to
   *   another Rem" in the Repetition History popup (lib/history_move.ts) — the
   *   session came up as that rem in the queue, but what was read was this one.
   *   It counts for STATISTICS only (time, rep count). The scheduler, the same-day
   *   rule and Priority Queue cooling ignore it: this rem's schedule never saw it.
   *   The review it came from stays on the source rem with `context.movedTo`, so
   *   the source's schedule is untouched too (see entryCountsForStats).
   *
   * The scheduler uses this to count only review events since the last 'madeIncremental' event.
   */
  eventType: z.enum([
    'rep',
    'rescheduledInQueue',
    'rescheduledInEditor',
    'manualDateReset',
    'executeRepetition',
    'madeIncremental',
    'dismissed',
    'importedRep',
    'externalRep',
    'priorityChange',
    'transferred',
    'movedRep'
  ]).optional(),
  /**
   * The absolute priority (0-100) at the time of this repetition
   */
  priority: z.number().min(0).max(100).optional(),
  /**
   * The priority this rem held immediately BEFORE this entry, so a
   * 'priorityChange' row can read "60 → 45" without the reader having to hunt
   * backwards for the last entry that happened to carry a priority (markers and
   * slot-edit events often carry none).
   */
  previousPriority: z.number().min(0).max(100).optional(),
  /**
   * Which gesture changed the priority, for 'priorityChange' entries — one of
   * the PriorityChangeEvent codes in lib/priority_history.ts, the same
   * vocabulary the CardPriority history uses. Stored as a plain string rather
   * than a zod enum so adding a code there cannot invalidate history already
   * written to a rem.
   */
  priorityEvent: z.string().optional(),
  /**
   * The next-repetition timestamp (ms) scheduled at this point. Stamped on the
   * most-recent entry at every scheduling write. Used as a reliable read-time
   * fallback for the next-rep date when the Daily Doc reference in nextRepDateSlotCode
   * can't be resolved (some daily-doc rems expose an empty 'Date' property). The Daily
   * Doc reference stays authoritative on read so manual date edits still win — this is
   * only consulted when that reference fails to round-trip.
   */
  nextRepMs: z.number().optional(),
  /**
   * Free-form USER-authored notes/observations attached to this history entry
   * (e.g. why the rem was rescheduled or dismissed, context for the review).
   * Machine-generated metadata goes in `context`, never here.
   * Persisted in both the Incremental 'History' slot and the Dismissed 'History' slot.
   */
  notes: z.string().optional(),
  /**
   * MACHINE-generated snapshot of the reading-session state at the time of this
   * history entry. Unlike the live synced-storage keys (current page, page range,
   * bookmarks — see lib/pdfUtils.ts), this is stored inside the rem's powerup slot,
   * so it survives synced-storage loss and records the historical trajectory
   * (what page the user was on at EACH rep, not just now). All fields optional;
   * omit the whole object when there is nothing meaningful to snapshot.
   */
  context: z
    .object({
      /** Current page at the time of this entry (PDF reader). */
      page: z.number().optional(),
      /** Active page range at the time of this entry. end 0/undefined = unbounded. */
      rangeStart: z.number().optional(),
      rangeEnd: z.number().optional(),
      /** Name of the active PDF source (ranges/pages are per-PDF). */
      pdfName: z.string().optional(),
      /** Text of the last bookmark/highlight rem from this session, if any. */
      bookmark: z.string().optional(),
      /**
       * Read point of a rem-type IncRem (a bookmarked descendant in its own
       * outline, see lib/remReadPoint.ts) at the time of this entry: its text,
       * and its id so the row can lead back to it.
       */
      readPoint: z.string().optional(),
      readPointRemId: z.string().optional(),
      /**
       * Playback position in seconds, where the video was left (any video
       * IncRem: RemNote video, local video, YouTube link, Video Extract). For an
       * extract it is a time in the whole video, between videoStart and videoEnd.
       */
      videoTime: z.number().optional(),
      /** A Video Extract's segment, in seconds of the whole video. Omitted for whole videos. */
      videoStart: z.number().optional(),
      videoEnd: z.number().optional(),
      /** The whole video's length in seconds, when known (only RemNote's player records it). */
      videoDuration: z.number().optional(),
      /** Playback speed in the plugin's player; omitted at 1×. */
      videoRate: z.number().optional(),
      /**
       * Name of the source flashcard, when this rep was imported from a card
       * removed by 'Preserve history & remove' (eventType 'importedRep').
       */
      flashcardName: z.string().optional(),
      /**
       * The flashcard review's QueueInteractionScore (AGAIN/HARD/GOOD/EASY…),
       * preserved so the imported rep can show how the card was graded.
       */
      flashcardScore: z.number().optional(),
      /**
       * Id of the rem this history was transferred FROM (eventType 'transferred').
       * The rem still exists — only its Incremental data moved — so this stays a
       * usable link back to where the reviews were actually done.
       */
      transferredFromId: z.string().optional(),
      /**
       * That rem's text at the moment of the transfer, so the history reads
       * "Transferred from …" without a lookup (and still does if the rem is
       * later renamed or deleted).
       */
      transferredFromName: z.string().optional(),
      /** The web page read, for a session the Chrome Companion recorded ('externalRep'). */
      webUrl: z.string().optional(),
      /**
       * On an 'externalRep' another plugin logged through the session bridge
       * (lib/bridge/external_session_bridge.ts): the key it gave, e.g. "sierra-exam:<id>".
       * A second request with the same key adds nothing.
       */
      externalKey: z.string().optional(),
      /**
       * A queue review whose page was opened with Open URL (Use Companion): when
       * it was clicked. The Companion then swaps the wall-clock time after it for
       * the reading it measured.
       */
      companionHandoffAt: z.number().optional(),
      /** That reading, in seconds, once the Companion has added it. Set at most once. */
      companionSeconds: z.number().optional(),
      /** On a Companion session: the queue's own seconds, added when Next found the sitting recorded. */
      queueSeconds: z.number().optional(),
      /**
       * On a review whose time was moved to other rems (lib/history_move.ts): one
       * record per move — where to, how many seconds, and when (`at`, which also
       * names the 'movedRep' entry written on the target). The entry keeps its
       * place and its scheduling fields; only `reviewTimeSeconds` shrank.
       */
      movedTo: z
        .array(
          z.object({
            remId: z.string(),
            name: z.string().optional(),
            seconds: z.number(),
            at: z.number(),
          })
        )
        .optional(),
      /** On a 'movedRep' entry: the rem whose review the time came from. */
      movedFromId: z.string().optional(),
      /** That rem's text at the moment of the move. */
      movedFromName: z.string().optional(),
      /** On a 'movedRep' entry: when it was moved, matching `movedTo[].at` on the source. */
      movedAt: z.number().optional(),
    })
    .optional(),
});

export type IncrementalRep = z.infer<typeof IncrementalRep>;

/**
 * Whether a history entry counts as a real review for STATISTICS — the Study
 * Dashboard's time/rep totals. Includes imported flashcard reps ('importedRep').
 * Excludes slot-edit events ('rescheduledInEditor', 'manualDateReset') and
 * lifecycle markers ('madeIncremental', 'dismissed').
 *
 * Single source of truth: authoritative_aggregates and the history-transfer
 * collector both use this so the definition can't drift.
 */
export function repCountsForStats(eventType: IncrementalRep['eventType']): boolean {
  return (
    eventType === undefined ||
    eventType === 'rep' ||
    eventType === 'executeRepetition' ||
    eventType === 'rescheduledInQueue' ||
    eventType === 'importedRep' ||
    eventType === 'externalRep' ||
    eventType === 'movedRep'
  );
}

/**
 * Whether a review had time moved off it to other rems (lib/history_move.ts).
 */
export function hasMovedTime(rep: IncrementalRep): boolean {
  return (rep.context?.movedTo?.length ?? 0) > 0;
}

/**
 * Whether this ENTRY counts for statistics (time and rep totals, per-rem stats).
 * Prefer it over {@link repCountsForStats} wherever whole entries are at hand.
 *
 * The one difference: a review whose time was ALL moved to other rems no longer
 * counts here — its time and its rep now live on the targets as 'movedRep'
 * entries, and counting it twice would inflate the totals. A review that kept
 * part of its time still counts (it was split between two pieces of study).
 */
export function entryCountsForStats(rep: IncrementalRep): boolean {
  if (!repCountsForStats(rep.eventType)) return false;
  if (hasMovedTime(rep) && !((rep.reviewTimeSeconds ?? 0) > 0)) return false;
  return true;
}

/**
 * Whether this entry was a sitting of THIS rem in the queue or the editor — the
 * reading of "when was it last reviewed" that Priority Queue cooling and the
 * Companion use. Stats entries minus 'movedRep' (time moved in from a review of
 * another rem); a review whose time was moved away still counts, since the rem
 * itself was dealt with.
 */
export function entryWasReviewHere(rep: IncrementalRep): boolean {
  return repCountsForStats(rep.eventType) && rep.eventType !== 'movedRep';
}

/** The seconds a review originally held, before any of it was moved to other rems. */
export function originalReviewSeconds(rep: IncrementalRep): number {
  const moved = (rep.context?.movedTo ?? []).reduce((sum, m) => sum + (m.seconds || 0), 0);
  return (rep.reviewTimeSeconds ?? 0) + moved;
}

/**
 * Whether a history entry counts for the SCHEDULER's next-interval computation.
 * Identical to {@link repCountsForStats} MINUS 'importedRep': imported flashcard
 * reps never belonged to this rem's own incremental schedule, so they must never
 * influence its intervals (even if the rem is later re-incrementalized).
 * 'externalRep' DOES count — a session studied away from RemNote is still a
 * repetition of this rem's own material.
 */
export function repCountsForScheduling(eventType: IncrementalRep['eventType']): boolean {
  return (
    eventType === undefined ||
    eventType === 'rep' ||
    eventType === 'executeRepetition' ||
    eventType === 'rescheduledInQueue' ||
    eventType === 'externalRep'
  );
}

/**
 * Priority used when a Rem's Priority slot cannot be read AND its history holds
 * no recorded priority either — i.e. when nothing is actually known about it.
 *
 * This is deliberately a named constant rather than a literal inside the read
 * path. It used to be a bare `let priority = 10` in `getIncrementalRemFromRem`,
 * which made a fabricated value indistinguishable from a stored one: after
 * RemNote's storage/sync overhaul detached some Priority slots, Rems whose real
 * priority was still on them displayed as P10 with nothing marking it a guess.
 * Anything reaching for this value must also honour `prioritySource`.
 */
export const UNREADABLE_PRIORITY_FALLBACK = 50;

/**
 * Where a resolved `priority` actually came from.
 *
 * - `slot`     — read from the Priority powerup slot. Trustworthy.
 * - `history`  — the slot was unreadable; this is the last priority the Rem
 *                recorded in its own repetition history. Trustworthy as a value,
 *                but the slot needs repairing.
 * - `fallback` — nothing was readable. The number is
 *                {@link UNREADABLE_PRIORITY_FALLBACK} and means nothing; it must
 *                not be written back or stamped into history.
 */
export const PrioritySource = z.enum(['slot', 'history', 'fallback']);
export type PrioritySource = z.infer<typeof PrioritySource>;

export const IncrementalRem = z.object({
  remId: z.string(),
  nextRepDate: z.number(),
  priority: z.number().min(0).max(100),
  /** Provenance of `priority`. Absent on cached objects written before this existed. */
  prioritySource: PrioritySource.optional(),
  history: z.array(IncrementalRep).optional(),
  /**
   * Timestamp (ms) when the Rem was first made Incremental.
   * Corresponds to the `originalIncrementalDateSlotCode` powerup slot.
   * Not set for rems that were re-incrementalized from a dismissed state.
   */
  createdAt: z.number().optional(),
});

export type IncrementalRem = z.infer<typeof IncrementalRem>;
