import { ReactRNPlugin } from '@remnote/plugin-sdk';
import { loadIncrementalRemCache, writeIncRemCaches, applyIncRemCacheChanges } from '../lib/incremental_rem/cache';
import { PriorityChangeEvent } from '../lib/priority_history';
import { incrementalQueueActiveKey, currentIncRemKey, powerupCode, pendingPrioritySaveKey, pendingCardPriorityRemovalKey, pendingPriorityDeltaQueueKey, incRemCacheReloadKey, pendingIntervalBatchSaveKey, pendingIncRemCreateTailKey, pendingReviewJobQueueKey, pendingIncRemTransferTailKey, pendingReadAloudJobsKey, pendingUpscaleJobsKey, pendingImageScanJobsKey, pendingFindSourcesJobsKey, pendingFindSourcesWritesKey, enableFlashcardPrioritisationId, priorityBandColorsReloadKey } from '../lib/consts';
import { getIESetting } from '../lib/settings';
import { withQueueMutex } from '../lib/mutex';
// Static import (NOT dynamic): a dynamic import() of highlightActions emits a separate
// webpack chunk whose loader runtime references import.meta, which the RemNote index
// sandbox evals as a classic script → "Cannot use 'import.meta' outside a module" +
// ChunkLoadError, silently killing the tail. highlightActions is already statically
// bundled into widget entries without issue, so bundling it here is safe and acyclic.
import { runIncRemCreateTail, IncRemCreateTailJob } from '../lib/highlightActions';
import { shouldUseLightMode } from '../lib/mobileUtils';
import { runReviewJob, ReviewJob, IncRemCacheChanges } from '../lib/incremental_rem/review_jobs';
import { runIncRemTransferTail, IncRemTransferTailJob } from '../lib/incremental_rem/transfer';
import { showNotice } from '../lib/notice';
import { pendingBatchJobs, ReadAloudJob, runReadAloudJob } from '../lib/read_aloud';
import { runUpscaleJob, UpscaleJob } from '../lib/upscale_image';
import { ImageScanJob, runImageScanJob } from '../lib/image_scan';
import { FindSourcesJob, FindSourcesWrite, runFindSourcesJob, runFindSourcesWrite } from '../lib/find_sources';

// Module-level flag to suppress IncRem cache reloads during batch writes.
// IMPORTANT: This is intentionally a plain JS variable, NOT session storage.
// plugin.track() only adds getSession/getSynced calls as reactive dependencies.
// A module-level variable is invisible to the reactive system — setting it true→false
// does NOT re-trigger plugin.track(), eliminating spurious IncRem cache reloads
// after every card priority save (which was the bug when using plugin_operation_active
// session storage for this check).
// Note: plugin_operation_active session storage is kept separately for events.ts
// GlobalRemChanged suppression (cross-iframe communication).
let incRemBatchActive = false;

// Whether the band-colour stylesheets have already been re-registered against a
// warm IncRem cache in this session. Module-level (not session storage) for the
// same reason as incRemBatchActive: it must not be a reactive dependency.
let bandColorsBumpedForWarmIncCache = false;

export function registerIncrementalRemTracker(plugin: ReactRNPlugin, opts?: { superLight?: boolean }) {
  // Super Light Mode (lib/super_light.ts): no IncRem cache to load, and no IncRem in
  // the queue to watch. The job watchers below stay: they write the Rem itself, and
  // their cache steps are no-ops there (lib/incremental_rem/cache.ts).
  const superLight = !!opts?.superLight;

  if (!superLight) plugin.track(async (rp) => {
    // Use module-level variable (non-reactive) — does NOT create a reactive dependency.
    // This watcher will only re-run when actual rem data changes, not when the flag changes.
    if (incRemBatchActive) return;

    // Lightweight reactive read: the tracker re-runs ONLY when this key is explicitly bumped
    // (e.g., after initIncrementalRem adds a powerup). We do NOT pass `rp` into the cache
    // loader because powerup.getPowerupByCode(rp) + taggedRem(rp) would subscribe the entire
    // powerup-membership list as a reactive dependency, causing a 2s reload on every rem
    // open/search. Reading this controlled key is the only subscription we want.
    await rp.storage.getSession(incRemCacheReloadKey);

    console.log('[Tracker] IncRem cache load triggered by plugin.track()');
    // Pass the non-reactive `plugin` reference (NOT `rp`) so that
    // powerup.getPowerupByCode() and taggedRem() inside the cache loader
    // do NOT register as reactive dependencies on the tracker.
    // Using `rp` here caused every rem open/search to re-trigger a full
    // 2s cache reload because `taggedRem()` subscribed the tracker to
    // the entire powerup membership list.
    const loaded = await loadIncrementalRemCache(plugin);
    console.log('[Tracker] IncRem cache load completed.');

    // The band badge colours rank each band against the live IncRem priority
    // distribution, and that distribution comes from the cache this load just
    // wrote. The stylesheets are registered during activation — a full load was
    // measured at 29s on this KB — so without this bump every IncRem badge and
    // PDF marker spends the session on the ABSOLUTE fallback scale (band
    // midpoint), silently disagreeing with the Priority Editor's relative colour
    // for the same rem.
    //
    // Once per session, on the cold→warm transition only. The colour mapping is
    // a snapshot by design (see computeBandPercentiles), later reloads move a
    // 5k-item distribution too little to be worth re-registering four
    // stylesheets for, and the "Refresh priority badges" command already bumps
    // this key for the case where priorities really did move in bulk.
    if (!bandColorsBumpedForWarmIncCache && loaded.length > 0) {
      bandColorsBumpedForWarmIncCache = true;
      await plugin.storage.setSession(priorityBandColorsReloadKey, Date.now());
      console.log(
        `[PriorityBands] IncRem cache warm (${loaded.length} IncRems) — re-registering band stylesheets on the relative scale`
      );
    }
  });

  // Track queue state and current rem to detect when powerup is removed
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let lastCheckedRemId: string | null = null;
  let pollCount = 0;
  const MAX_POLLS_PER_REM = 60; // 60 polls * 500ms = 30 seconds max per item

  if (!superLight) plugin.track(async (rp) => {
    const isQueueActive = await rp.storage.getSession<boolean>(incrementalQueueActiveKey);
    const currentRemId = await rp.storage.getSession<string>(currentIncRemKey);

    // Clear existing interval if any
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }

    // Only start polling if queue is active and we have a current rem
    if (isQueueActive && currentRemId) {
      // Reset counters when rem changes
      if (currentRemId !== lastCheckedRemId) {
        lastCheckedRemId = currentRemId;
        pollCount = 0;
      }

      // Start polling for this rem
      intervalId = setInterval(async () => {
        try {
          pollCount++;

          // Stop polling after 30 seconds for the same rem
          if (pollCount > MAX_POLLS_PER_REM) {
            if (intervalId) {
              clearInterval(intervalId);
              intervalId = null;
            }
            return;
          }

          const rem = await plugin.rem.findOne(currentRemId);
          if (!rem) {
            // Rem was deleted while in the queue -> skip it and move on.
            await plugin.queue.removeCurrentCardFromQueue(true);
            if (intervalId) {
              clearInterval(intervalId);
              intervalId = null;
            }
            return;
          }

          const hasPowerup = await rem.hasPowerup(powerupCode);

          if (!hasPowerup) {
            // NOTE: Do NOT call removeCurrentCardFromQueue here.
            // QueueComponent's hasIncrementalPowerup hook in queue.tsx now
            // handles queue advancement reactively. Calling it here too
            // causes a double popCard that skips the next flashcard.
            console.log('[Tracker] Powerup gone for', currentRemId, '— letting QueueComponent handle advancement');
            if (intervalId) {
              clearInterval(intervalId);
              intervalId = null;
            }
          }
        } catch (error) {
          // Silently handle errors
        }
      }, 500);
    } else {
      // Queue not active, reset state
      lastCheckedRemId = null;
      pollCount = 0;
    }
  });

  // Background inheritance cascade watcher.
  // All cascade triggers write to 'pendingInheritanceCascade'. This watcher:
  //   1. Clears the key immediately (prevents re-triggering on the next track() tick).
  //   2. Runs ONE batched cascade covering every queued remId.
  //   3. If a cascade is already running, new remIds join the queue and are drained
  //      by the in-flight run's finally-block — still as a single batched pass.
  // Note: No debounce is needed here. Rapid Opt+Ctrl+Up/Down keypresses are handled
  // upstream by the delta-queue watcher (atomic append + mutex + summed deltas), so
  // by the time a remId arrives here it already represents a deduplicated, net write.
  //
  // PERF (why batched, not one-cascade-per-rem): bulk flows enqueue one root per
  // modified rem, and a 625-rem batch card-priority run repeated the whole per-root
  // setup 625 times (~17 minutes of background cascades) — back when that setup was
  // a full plugin.card.getAll(). recalculateTreeInheritanceBatch resolves the
  // has-cards index once and deduplicates the union of all roots' descendants.
  let cascadeRunning = false;
  let pendingCascadeRemIds = new Set<string>();

  const runCascade = async (remIds: string[]) => {
    // Set BEFORE the first await: the watcher below checks this synchronously to
    // decide queue-vs-run, and any gap here lets a second cascade start concurrently.
    cascadeRunning = true;
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);
    try {
      // Drain in a loop rather than recursing from the finally-block. Suppression
      // stays UP for the whole drain — the old recursive version cleared
      // plugin_operation_active between every root, briefly un-suppressing
      // GlobalRemChanged hundreds of times mid-bulk-operation.
      let roots = remIds;
      while (roots.length > 0) {
        const { recalculateTreeInheritanceBatch } = await import('../lib/card_priority');
        const { flushCacheUpdatesNow } = await import('../lib/card_priority/cache');

        const rems = (
          await Promise.all(roots.map((id) => plugin.rem.findOne(id)))
        ).filter((r): r is NonNullable<typeof r> => !!r);

        if (rems.length > 0) {
          console.log(
            `[Tracker] Background inheritance cascade started for ${rems.length} root(s)` +
              (rems.length === 1 ? `: ${rems[0]._id}` : '')
          );
          const t = performance.now();
          const updated = await recalculateTreeInheritanceBatch(
            plugin as any,
            rems,
            (done, total) => {
              // Only worth logging on the long bulk runs; single-rem cascades stay quiet.
              if (total >= 500 && done % 500 === 0) {
                console.log(`[Tracker] Cascade progress: ${done}/${total} descendants`);
              }
            }
          );
          // Only when the walk re-inherited something: flushCacheUpdatesNow forces
          // a full percentile recalculation over the whole card-priority cache even
          // with nothing pending, and most cascades (IncRems with no flashcards
          // below them) change nothing. The rems the walk did change are already
          // queued by updateCardPriorityCache.
          if (updated > 0) await flushCacheUpdatesNow(plugin as any);
          // `updated` counts DESCENDANT flashcards whose inherited priority was
          // rewritten. The roots were already written by whoever queued the cascade.
          console.log(
            `[Tracker] Background inheritance cascade complete in ${Math.round(performance.now() - t)}ms ` +
              `(${rems.length} root(s); ${updated} descendant card priorit${updated === 1 ? 'y' : 'ies'} re-inherited)`
          );
        }

        // Anything queued while we were running gets its own batched pass.
        roots = [...pendingCascadeRemIds];
        pendingCascadeRemIds.clear();
        if (roots.length > 0) {
          console.log('[Tracker] Cascade queue: draining', roots.length, 'queued remId(s)');
        }
      }
    } catch (err) {
      console.error('[Tracker] Background inheritance cascade failed:', err);
    } finally {
      cascadeRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  };

  plugin.track(async (rp) => {
    const pending = await rp.storage.getSession<string | string[]>('pendingInheritanceCascade');
    if (!pending || (Array.isArray(pending) && pending.length === 0)) return;

    // Clear immediately to prevent re-trigger on the next track() tick
    await plugin.storage.setSession('pendingInheritanceCascade', null);

    // Skip the whole walk when flashcard prioritisation is off. The cascade only
    // ever writes 'inherited' and 'default' sources (IncRem descendants are
    // skipped — an IncRem owns its own priority), and setCardPriority refuses
    // both while the opt-in is off, so every write in the walk would be a no-op.
    // Checking once here saves getDescendants + a has-cards lookup + an ancestor
    // walk per descendant, rather than discovering it one refused write at a time.
    //
    // Gating here rather than at each trigger is deliberate — six sites enqueue
    // cascades and only four of them ever checked light mode, so the other two
    // leaked full cascades into Light Mode.
    if (!(await getIESetting(plugin, enableFlashcardPrioritisationId))) {
      console.log('[Tracker] Cascade skipped — flashcard prioritisation is off');
      return;
    }

    const remIds = Array.isArray(pending) ? pending : [pending];

    if (cascadeRunning) {
      // Cascade already in progress — add all to the queue. The in-flight run's
      // drain loop picks them up as one batch.
      for (const id of remIds) pendingCascadeRemIds.add(id);
      console.log('[Tracker] Cascade queued (cascade running) for', remIds.length, 'remId(s)');
      return;
    }

    console.log('[Tracker] Cascade triggered for', remIds.length, 'remId(s)');
    await runCascade([...new Set(remIds)]);
  });

  // Pending priority save watcher
  // priority_light.tsx writes a job here before closing, so that DB writes survive popup teardown.
  // This watcher runs in the persistent index widget, sets plugin_operation_active to suppress
  // GlobalRemChanged during writes, then triggers the inheritance cascade if needed.
  let prioritySaveRunning = false;
  plugin.track(async (rp) => {
    const job = await rp.storage.getSession<{
      remId?: string;
      /** Batch form (Opt+P / Ctrl+Opt+P over a multi-rem selection). */
      remIds?: string[];
      incPriority: number | null;
      cardPriority: number | null;
      cardSource: string;
      needsAddPowerup?: boolean;
      triggerCascade: boolean;
      /**
       * Which gesture produced this job, for the priority histories — see
       * lib/priority_history.ts. Every producer of this key is a popup, so it
       * defaults to 'popup' rather than 'other'.
       */
      event?: PriorityChangeEvent;
    }>(pendingPrioritySaveKey);

    if (!job || prioritySaveRunning) return;

    prioritySaveRunning = true;
    // Clear the job immediately so we don't re-trigger
    await plugin.storage.setSession(pendingPrioritySaveKey, null);
    // Suppress GlobalRemChanged (cross-iframe) and IncRem cache reload (module-level).
    // incRemBatchActive is non-reactive: clearing it in finally does NOT re-trigger plugin.track().
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);

    // Batch form: the chosen priorities applied across a multi-rem selection,
    // routed per rem by what that rem already is — mirroring which sections the
    // single-rem popup would have shown for it:
    //   has Incremental powerup        -> IncRem priority slot
    //   has cards / cardPriority tag   -> card priority slot
    //   neither                        -> skipped
    // Two deliberate differences from the single-rem popup: an IncRem with no
    // cards gets ONLY the IncRem slot (tagging it cardPriority would add a slot
    // it does not need and put the value in the wrong place), and a bare rem is
    // never tagged cardPriority just to act as an inheritance anchor. Bulk edits
    // should not create powerups the user did not ask for; the single-rem popup
    // remains the place to set up an inheritance anchor deliberately.
    if (job.remIds?.length) {
      console.log(`[Tracker] pendingPrioritySave (batch) picked up for ${job.remIds.length} rems`);
      const batchStartedAt = Date.now();
      const cascadeRemIds: string[] = [];
      // One IncRem cache write for the whole batch. Writing it per rem moved the
      // ~8MB cache across the bridge three times per rem, and every write re-fired
      // each visible priority badge, which reads that same cache: ~15 s per rem,
      // measured on a 17-rem selection.
      const incCacheChanges: IncRemCacheChanges = new Map();
      let wroteCardPriority = false;
      try {
        const { setCardPriority } = await import('../lib/card_priority');
        const { updateCardPriorityCache, flushPendingCardPriorityUpdates } = await import('../lib/card_priority/cache');
        const { getIncrementalRemFromRem, setIncRemPriority } = await import('../lib/incremental_rem');

        for (const remId of job.remIds) {
          const rem = await plugin.rem.findOne(remId);
          if (!rem) {
            console.warn('[Tracker] pendingPrioritySave (batch): rem not found', remId);
            continue;
          }

          const [hasIncPowerup, hasCardPowerup] = await Promise.all([
            rem.hasPowerup(powerupCode),
            rem.hasPowerup('cardPriority'),
          ]);

          if (job.incPriority !== null && hasIncPowerup) {
            await setIncRemPriority(plugin as any, rem, job.incPriority, {
              event: job.event ?? 'popup',
            });
            const updatedIncRem = await getIncrementalRemFromRem(plugin as any, rem);
            if (updatedIncRem) incCacheChanges.set(remId, updatedIncRem);
            cascadeRemIds.push(remId);
          }

          // Only rems that already carry the powerup, or that have real cards to
          // prioritise, are card targets. The powerup is still added for a card
          // rem seeing its first assignment — that is the value's home, not an
          // inheritance anchor.
          const isCardTarget =
            hasCardPowerup || (job.cardPriority !== null && (await rem.getCards()).length > 0);

          if (job.cardPriority !== null && isCardTarget) {
            if (!hasCardPowerup) {
              await rem.addPowerup('cardPriority');
            }
            await setCardPriority(plugin as any, rem, job.cardPriority, job.cardSource as any, true, {
              event: job.event ?? 'popup',
            });
            // Awaited and deferred: queued before the single flush after the loop.
            await updateCardPriorityCache(plugin as any, rem._id, true, {
              remId: rem._id,
              priority: job.cardPriority,
              source: job.cardSource,
            } as any, { deferFlush: true });
            wroteCardPriority = true;
            cascadeRemIds.push(remId);
          }
        }

        const writtenAt = Date.now();
        await applyIncRemCacheChanges(plugin, incCacheChanges);
        const incCachedAt = Date.now();
        // Only when a card priority was written: an IncRem-only batch has no use
        // for a pass over the card-priority cache.
        if (wroteCardPriority) await flushPendingCardPriorityUpdates(plugin as any);
        const cachedAt = Date.now();

        if (job.triggerCascade && cascadeRemIds.length) {
          // The cascade watcher accepts an array, so all touched rems cascade
          // in one pass rather than the last one winning. It applies the
          // flashcard-prioritisation gate itself.
          await plugin.storage.setSession(
            'pendingInheritanceCascade',
            Array.from(new Set(cascadeRemIds))
          );
        }

        console.log(
          `[Tracker] pendingPrioritySave (batch) complete for ${job.remIds.length} rems in ` +
            `${cachedAt - batchStartedAt} ms (writes ${writtenAt - batchStartedAt} ms, ` +
            `IncRem cache ${incCachedAt - writtenAt} ms, card cache ` +
            `${wroteCardPriority ? `${cachedAt - incCachedAt} ms` : 'skipped'})`
        );
      } catch (err) {
        console.error('[Tracker] pendingPrioritySave (batch) failed:', err);
      } finally {
        prioritySaveRunning = false;
        incRemBatchActive = false;
        await plugin.storage.setSession('plugin_operation_active', false);
      }
      return;
    }

    console.log('[Tracker] pendingPrioritySave picked up for remId:', job.remId);
    try {
      const rem = job.remId ? await plugin.rem.findOne(job.remId) : undefined;
      if (!rem) {
        console.warn('[Tracker] pendingPrioritySave: rem not found', job.remId);
        return;
      }

      // 1. IncRem priority write
      if (job.incPriority !== null) {
        const { updateIncrementalRemCache } = await import('../lib/incremental_rem/cache');
        const { getIncrementalRemFromRem, setIncRemPriority } = await import('../lib/incremental_rem');
        await setIncRemPriority(plugin as any, rem, job.incPriority, {
          event: job.event ?? 'popup',
        });
        const updatedIncRem = await getIncrementalRemFromRem(plugin as any, rem);
        if (updatedIncRem) await updateIncrementalRemCache(plugin as any, updatedIncRem);
        console.log(`[Tracker] IncRem priority written: ${job.incPriority}`);
      }

      // 2. Card priority write (addPowerup first if this is a first-time assignment)
      if (job.cardPriority !== null) {
        if (job.needsAddPowerup) {
          await rem.addPowerup('cardPriority');
        }
        const { setCardPriority } = await import('../lib/card_priority');
        await setCardPriority(plugin as any, rem, job.cardPriority, job.cardSource as any, true, {
          event: job.event ?? 'popup',
        });
        const { updateCardPriorityCache, whenCardPriorityCacheFlushed } = await import('../lib/card_priority/cache');
        // Awaited, then waited on — not followed by flushCacheUpdatesNow. The call
        // reads the Rem's card data back before queueing the entry, and starts the
        // flush itself; forcing a flush alongside it wrote the cache once with the
        // OLD value (nothing queued yet) and then a second time with the new one,
        // two full passes over the ~8MB cache before the card info bar caught up.
        await updateCardPriorityCache(plugin as any, rem._id, true, {
          remId: rem._id,
          priority: job.cardPriority,
          source: job.cardSource,
        } as any);
        await whenCardPriorityCacheFlushed();
        console.log(`[Tracker] Card priority written: ${job.cardPriority}`);
      }

      // 3. Trigger inheritance cascade if requested (handled by existing cascade watcher)
      if (job.triggerCascade) {
        // Set pendingInheritanceCascade BEFORE clearing incRemBatchActive/plugin_operation_active,
        // so the cascade watcher can immediately re-set both flags when it fires.
        await plugin.storage.setSession('pendingInheritanceCascade', job.remId);
      }

      console.log('[Tracker] pendingPrioritySave complete for remId:', job.remId);
    } catch (err) {
      console.error('[Tracker] pendingPrioritySave failed:', err);
    } finally {
      prioritySaveRunning = false;
      incRemBatchActive = false; // non-reactive clear — does NOT re-trigger plugin.track()
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });

  // Pending interval+priority batch save watcher.
  // priority_interval.tsx writes a job { remIds, priority, interval } here before closing.
  // This watcher runs in the persistent index iframe — safe from popup teardown.
  let intervalBatchSaveRunning = false;
  plugin.track(async (rp) => {
    const job = await rp.storage.getSession<{
      remIds: string[];
      priority: number;
      interval: number;
      /**
       * Rems made Incremental moments ago, whose priority popup this save is
       * closing. For these the chosen priority/interval is folded INTO the
       * 'madeIncremental' marker rather than appended as a separate
       * 'rescheduledInEditor' entry — one user action, one history entry.
       */
      foldRemIds?: string[];
      /** Present only when the user changed the scheduler in the popup. */
      scheduler?: import('../lib/scheduler_core').SchedulerChoice;
    }>(pendingIntervalBatchSaveKey);

    if (!job || intervalBatchSaveRunning) return;

    intervalBatchSaveRunning = true;
    // Clear immediately to prevent re-trigger on the next track() tick.
    await plugin.storage.setSession(pendingIntervalBatchSaveKey, null);
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);

    console.log(`[Tracker] intervalBatchSave: ${job.remIds.length} rem(s), priority=${job.priority}, interval=${job.interval}`);
    try {
      const { getIncrementalRemFromRem, setIncRemPriority } = await import('../lib/incremental_rem');
      const { updateSRSDataForRem } = await import('../lib/scheduler');
      const { updateIncrementalRemCache } = await import('../lib/incremental_rem/cache');
      const { allIncrementalRemKey } = await import('../lib/consts');

      const patchedIncRems: import('../lib/incremental_rem/types').IncrementalRem[] = [];

      for (const remId of job.remIds) {
        const rem = await plugin.rem.findOne(remId);
        if (!rem) { console.warn('[Tracker] intervalBatchSave: rem not found', remId); continue; }

        // 1. Write priority powerup property.
        // recordHistory: false — this path writes the whole history array itself
        // below (either a 'rescheduledInEditor' entry or a fold into the
        // 'madeIncremental' marker), from a snapshot taken after this call.
        await setIncRemPriority(plugin as any, rem, job.priority, { recordHistory: false });

        if (job.scheduler) {
          const { applySchedulerChoice } = await import('../lib/scheduler_choice');
          await applySchedulerChoice(plugin as any, rem, job.scheduler);
        }

        // 2. Compute and write SRS schedule
        const incRem = await getIncrementalRemFromRem(plugin as any, rem);
        if (!incRem) continue;

        const newNextRepDate = Date.now() + job.interval * 1000 * 60 * 60 * 24;
        const scheduledDate = incRem.nextRepDate || Date.now();
        const actualDate = Date.now();
        const daysDifference = (actualDate - scheduledDate) / (1000 * 60 * 60 * 24);
        const wasEarly = daysDifference < 0;
        const daysEarlyOrLate = Math.round(daysDifference * 10) / 10;

        const history = incRem.history || [];
        const lastEntry = history[history.length - 1];

        // Fold into the creation marker when this save is the tail of a
        // "make incremental → choose priority" action and nothing has happened to
        // the rem since. The marker keeps its own date (when the rem was made
        // incremental) and gains the values the user just picked, so the history
        // shows a single 'madeIncremental' entry carrying the real priority
        // instead of a default-priority marker plus a phantom reschedule.
        const foldIntoCreationMarker =
          job.foldRemIds?.includes(remId) === true &&
          lastEntry?.eventType === 'madeIncremental';

        const newHistory = foldIntoCreationMarker
          ? [
              ...history.slice(0, -1),
              {
                ...lastEntry,
                interval: job.interval,
                priority: job.priority,
                nextRepMs: newNextRepDate,
              },
            ]
          : [
              ...history,
              {
                date: actualDate,
                scheduled: scheduledDate,
                interval: job.interval,
                wasEarly,
                daysEarlyOrLate,
                reviewTimeSeconds: undefined as number | undefined,
                priority: job.priority,
                eventType: 'rescheduledInEditor' as const,
              },
            ];

        await updateSRSDataForRem(plugin as any, remId, newNextRepDate, newHistory);

        patchedIncRems.push({
          ...incRem,
          priority: job.priority,
          nextRepDate: newNextRepDate,
          history: newHistory,
        });
      }

      // 3. Batch-write updated IncRem cache entries (one read + one write for all N rems)
      // Not in Super Light Mode: the Rems written above are the only copy there.
      if (patchedIncRems.length > 0 && !superLight) {
        const allRems: import('../lib/incremental_rem/types').IncrementalRem[] =
          (await plugin.storage.getSession(allIncrementalRemKey)) || [];
        const patchMap = new Map(patchedIncRems.map(r => [r.remId, r]));
        const merged = allRems.map(r => patchMap.get(r.remId) ?? r);
        for (const p of patchedIncRems) {
          if (!merged.find(r => r.remId === p.remId)) merged.push(p);
        }
        // Must go through writeIncRemCaches, not a bare setSession: this patches
        // `priority` and `nextRepDate` and can add rems, all of which the slim
        // selection projection mirrors. A direct write here would leave queue
        // selection ordering by stale priorities and blind to rems created by
        // the batch-save path until the next full cache load.
        await writeIncRemCaches(plugin, merged);
      }

      // 4. Trigger inheritance cascade for ALL saved rems (each cascade walks its
      // own subtree). The cascade watcher accepts an array and drains them in
      // sequence. Passing all of them matters for the extract-with-priority flow,
      // which skips the creation-time cascade and relies entirely on this save —
      // a single-rem (last only) trigger would leave the other batch rems
      // un-cascaded.
      //
      // No light-mode gate here any more. It existed because the cascade loaded
      // the entire card DB (~29s per save on large libraries); it now resolves
      // its has-cards index from the card-priority cache, or from per-rem
      // rem.getCards() when that cache is absent — which is exactly the light-mode
      // case. The watcher applies the flashcard-prioritisation gate for every
      // trigger site, so the decision lives in one place.
      if (job.remIds.length > 0) {
        await plugin.storage.setSession('pendingInheritanceCascade', job.remIds);
      }

      console.log('[Tracker] intervalBatchSave complete');
    } catch (err) {
      console.error('[Tracker] intervalBatchSave failed:', err);
    } finally {
      intervalBatchSaveRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });

  // Deferred "create IncRem" tail watcher.
  // createRemUnderParent (parent-selector popup) writes a job here right before opening
  // the priority popup. The ~3s of non-essential writes (IncRem cache re-add, pdfextract
  // tag, last-destination memory, reading bookmark, highlight cleanup) then run HERE in
  // the persistent index widget — off the popup's critical path, surviving popup
  // teardown, and suppressed via plugin_operation_active + incRemBatchActive so they
  // don't trigger the reactive cascade/priority-recompute storm.
  let incRemCreateTailRunning = false;
  plugin.track(async (rp) => {
    const job = await rp.storage.getSession<IncRemCreateTailJob>(pendingIncRemCreateTailKey);
    if (!job || incRemCreateTailRunning) return;

    incRemCreateTailRunning = true;
    // Clear immediately so we don't re-trigger on the next track() tick.
    await plugin.storage.setSession(pendingIncRemCreateTailKey, null);
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);

    console.log('[Tracker] incRemCreateTail picked up for newRemId:', job.newRemId);
    try {
      await runIncRemCreateTail(plugin, job);
      console.log('[Tracker] incRemCreateTail complete for newRemId:', job.newRemId);
    } catch (err) {
      console.error('[Tracker] incRemCreateTail failed:', err);
    } finally {
      incRemCreateTailRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });

  // IncRem review job watcher (lib/incremental_rem/review_jobs.ts): queue Next /
  // Today-Tomorrow drag / Dismiss, Ctrl+D, Cmd+→, Reschedule (Ctrl+J), Execute Repetition
  // and the Editor Review Timer all append a job and move on at once; the writes run here, suppressed.
  // Drained in a loop so a job appended while another is running is not left
  // behind; each round patches the IncRem cache once for all its jobs. The id set
  // guards against a job read twice (an append racing the clear writes the old
  // entries back along with the new one).
  let reviewJobsRunning = false;
  const doneReviewJobIds = new Set<string>();
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<ReviewJob[]>(pendingReviewJobQueueKey);
    if (!queued || queued.length === 0 || reviewJobsRunning) return;

    reviewJobsRunning = true;
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);
    const cascadeRemIds: string[] = [];
    try {
      while (true) {
        const current = (await plugin.storage.getSession<ReviewJob[]>(pendingReviewJobQueueKey)) || [];
        if (current.length === 0) break;
        await plugin.storage.setSession(pendingReviewJobQueueKey, null);
        const jobs = current.filter((j) => !doneReviewJobIds.has(j.id));

        const cacheChanges: IncRemCacheChanges = new Map();
        for (const job of jobs) {
          doneReviewJobIds.add(job.id);
          console.log(`[Tracker] reviewJob ${job.kind} picked up for remId:`, job.remId);
          try {
            const { cascadeRemId } = await runReviewJob(plugin, job, cacheChanges);
            if (cascadeRemId) cascadeRemIds.push(cascadeRemId);
            console.log(`[Tracker] reviewJob ${job.kind} complete for remId:`, job.remId);
          } catch (err) {
            console.error(`[Tracker] reviewJob ${job.kind} failed:`, err);
            const isDismissal = job.kind === 'dismiss';
            // A notice, not a popup: the job runs after the surface moved on, and a
            // popup would replace whatever the user has open by now.
            await showNotice(plugin, {
              title: isDismissal ? 'Dismissal not saved' : 'Repetition not saved',
              message: isDismissal
                ? `"${job.remName || job.remId}" could not be dismissed.`
                : `The review of "${job.remName || job.remId}" could not be recorded.`,
              detail: err instanceof Error ? err.message : String(err),
              tone: 'error',
            });
          }
        }

        try {
          await applyIncRemCacheChanges(plugin, cacheChanges);
        } catch (err) {
          console.error('[Tracker] reviewJob cache patch failed:', err);
        }
      }

      // Same follow-up the priority popup schedules when an IncRem priority
      // changes: inherited card priorities below it are recomputed. Set BEFORE
      // the flags clear so the cascade watcher picks it up under suppression.
      if (cascadeRemIds.length > 0) {
        await plugin.storage.setSession('pendingInheritanceCascade', cascadeRemIds);
      }
    } finally {
      reviewJobsRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });

  // Transfer Incremental Data to Parent follow-up (lib/incremental_rem/transfer.ts):
  // the command commits both Rems and appends a job; the cache patch, band syncs,
  // host indexes and cascade run here. Same drain loop as the review jobs, with one
  // cache write per round.
  let transferTailRunning = false;
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<IncRemTransferTailJob[]>(pendingIncRemTransferTailKey);
    if (!queued || queued.length === 0 || transferTailRunning) return;

    transferTailRunning = true;
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);
    const cascadeRemIds: string[] = [];
    try {
      while (true) {
        const jobs = (await plugin.storage.getSession<IncRemTransferTailJob[]>(pendingIncRemTransferTailKey)) || [];
        if (jobs.length === 0) break;
        await plugin.storage.setSession(pendingIncRemTransferTailKey, null);

        const cacheChanges: IncRemCacheChanges = new Map();
        for (const job of jobs) {
          console.log('[Tracker] transferTail picked up for destination:', job.destinationId);
          try {
            const { cascadeRemId } = await runIncRemTransferTail(plugin, job, cacheChanges);
            if (cascadeRemId) cascadeRemIds.push(cascadeRemId);
            console.log(`[Tracker] transferTail complete for "${job.destinationName}"`);
          } catch (err) {
            console.error('[Tracker] transferTail failed:', err);
          }
        }

        try {
          await applyIncRemCacheChanges(plugin, cacheChanges);
        } catch (err) {
          console.error('[Tracker] transferTail cache patch failed:', err);
        }
      }

      // Set BEFORE the flags clear so the cascade watcher picks it up under suppression.
      if (cascadeRemIds.length > 0) {
        await plugin.storage.setSession('pendingInheritanceCascade', cascadeRemIds);
      }
    } finally {
      transferTailRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });

  // Read aloud jobs (lib/read_aloud.ts): the popup starts the helper's synthesis, queues
  // the task here and closes. Each job waits on the helper for minutes, so they run side
  // by side, not in a drain loop, and WITHOUT plugin_operation_active: the user keeps
  // editing meanwhile, and the audio rem is an ordinary insert.
  const startedReadAloudJobs = new Set<string>();
  // Batch Mode jobs (half price, minutes to hours) outlive a reload of RemNote: those still
  // waiting on this device are picked up again at start.
  void pendingBatchJobs(plugin)
    .then((jobs) => {
      for (const job of jobs) {
        if (startedReadAloudJobs.has(job.id)) continue;
        startedReadAloudJobs.add(job.id);
        console.log('[Tracker] readAloud batch job resumed for remId:', job.target.remId);
        void runReadAloudJob(plugin, job);
      }
    })
    .catch((err) => console.error('[Tracker] readAloud batch jobs not resumed:', err));
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<ReadAloudJob[]>(pendingReadAloudJobsKey);
    if (!queued || queued.length === 0) return;
    await plugin.storage.setSession(pendingReadAloudJobsKey, null);
    for (const job of queued) {
      if (startedReadAloudJobs.has(job.id)) continue;
      startedReadAloudJobs.add(job.id);
      console.log('[Tracker] readAloud job picked up for remId:', job.target.remId);
      void runReadAloudJob(plugin, job);
    }
  });

  // Upscale jobs (lib/upscale_image.ts): the same hand-off for "Upscale image with
  // ChatGPT". A job waits on ChatGPT for a minute or more per image, then posts a notice
  // whose Review button opens the comparison; nothing touches the rem until approved.
  const startedUpscaleJobs = new Set<string>();
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<UpscaleJob[]>(pendingUpscaleJobsKey);
    if (!queued || queued.length === 0) return;
    await plugin.storage.setSession(pendingUpscaleJobsKey, null);
    for (const job of queued) {
      if (startedUpscaleJobs.has(job.id)) continue;
      startedUpscaleJobs.add(job.id);
      console.log('[Tracker] upscale job picked up for remId:', job.remId);
      void runUpscaleJob(plugin, job);
    }
  });

  // Whole-KB image scans (lib/image_scan.ts): "Tag Rems With Images" and its cleanup on
  // the whole knowledge base, queued by the popup, which closes at once. Up to an hour of
  // tag writes, reported as a progress notice that the result replaces. The run takes its
  // own suppression lease; a second job while one runs is refused with a notice.
  const startedImageScanJobs = new Set<string>();
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<ImageScanJob[]>(pendingImageScanJobsKey);
    if (!queued || queued.length === 0) return;
    await plugin.storage.setSession(pendingImageScanJobsKey, null);
    for (const job of queued) {
      if (startedImageScanJobs.has(job.id)) continue;
      startedImageScanJobs.add(job.id);
      console.log('[Tracker] image scan job picked up:', job.mode);
      void runImageScanJob(plugin, job);
    }
  });

  // Find Sources (lib/find_sources): searches queued by the command run here, one job at a
  // time (each Rem waits ~25 s on the corpus provider), and post a notice whose Review
  // opens the popup; the popup's accepted passages come back here to be pinned.
  const startedFindSources = new Set<string>();
  let findSourcesChain = Promise.resolve();
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<FindSourcesJob[]>(pendingFindSourcesJobsKey);
    if (!queued || queued.length === 0) return;
    await plugin.storage.setSession(pendingFindSourcesJobsKey, null);
    for (const job of queued) {
      if (startedFindSources.has(job.id)) continue;
      startedFindSources.add(job.id);
      console.log('[Tracker] Find Sources job picked up:', job.items.length, 'Rem(s)');
      findSourcesChain = findSourcesChain
        .then(() => runFindSourcesJob(plugin, job))
        .catch((e) => console.error('[Tracker] Find Sources job failed', e));
    }
  });
  plugin.track(async (rp) => {
    const queued = await rp.storage.getSession<FindSourcesWrite[]>(pendingFindSourcesWritesKey);
    if (!queued || queued.length === 0) return;
    await plugin.storage.setSession(pendingFindSourcesWritesKey, null);
    for (const write of queued) {
      if (startedFindSources.has(write.id)) continue;
      startedFindSources.add(write.id);
      void runFindSourcesWrite(plugin, write).catch((e) => console.error('[Tracker] Find Sources write failed', e));
    }
  });

  // Pending card-priority removal watcher.
  // priority.tsx writes the remId here before closing the popup (fire-and-forget).
  // This watcher performs the actual removePowerup + cache refresh in the
  // persistent index widget, safely wrapped in plugin_operation_active suppression.
  let cardPriorityRemovalRunning = false;
  plugin.track(async (rp) => {
    const remId = await rp.storage.getSession<string>(pendingCardPriorityRemovalKey);
    if (!remId || cardPriorityRemovalRunning) return;

    cardPriorityRemovalRunning = true;
    // Clear immediately so we don't re-trigger.
    await plugin.storage.setSession(pendingCardPriorityRemovalKey, null);
    incRemBatchActive = true;
    await plugin.storage.setSession('plugin_operation_active', true);

    console.log('[Tracker] pendingCardPriorityRemoval picked up for remId:', remId);
    try {
      const rem = await plugin.rem.findOne(remId);
      if (!rem) {
        console.warn('[Tracker] pendingCardPriorityRemoval: rem not found', remId);
        return;
      }
      await rem.removePowerup('cardPriority');
      // Patch the card-priority cache to evict the removed entry.
      const { updateCardPriorityCache } = await import('../lib/card_priority/cache');
      await updateCardPriorityCache(plugin as any, remId, false, undefined, { reason: 'priority-removal' });
      // Signal card-priority display widgets to refresh.
      const { cardPriorityCacheRefreshKey } = await import('../lib/consts');
      await plugin.storage.setSession(cardPriorityCacheRefreshKey, Date.now());
      console.log('[Tracker] pendingCardPriorityRemoval complete for remId:', remId);
    } catch (err) {
      console.error('[Tracker] pendingCardPriorityRemoval failed:', err);
    } finally {
      cardPriorityRemovalRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });
  // -----------------------------------------------------------------------
  // Delta-queue watcher for Quick Increase/Decrease Priority commands.
  //
  // Why a queue and not the single pendingPrioritySaveKey slot?
  // Each keypress fires handleQuickPriorityChange, which used to write an
  // *absolute* priority value to a single session-storage slot.  With rapid
  // presses the slot was overwritten before the tracker could read it,
  // so only the last keypress "won".
  //
  // Now each keypress atomically APPENDS a tiny {remId, incDelta, cardDelta}
  // entry to an array.  This watcher:
  //   1. Snapshots the entire queue and clears it in one atomic read+write
  //      using a shared mutex lock to prevent overwriting rapid keystrokes.
  //   2. Groups entries by remId and sums their deltas.
  //   3. Reads the *current live DB value* once per rem.
  //   4. Applies the net delta and performs a single DB write per rem.
  //
  // 3 rapid "decrease" presses → 3 entries with delta −10 each → net −30.
  // -----------------------------------------------------------------------
  let deltaQueueRunning = false;
  plugin.track(async (rp) => {
    // Reactive read JUST to wake up the tracker when the queue length changes
    const reactiveQueue = await rp.storage.getSession<Array<any>>(pendingPriorityDeltaQueueKey);
    if (!reactiveQueue || reactiveQueue.length === 0 || deltaQueueRunning) return;

    deltaQueueRunning = true;

    try {
      let snapshot: any[] = [];

      // Safely snapshot and clear inside the shared lock
      await withQueueMutex(async () => {
        // Non-reactive read inside the lock to get the absolute latest state
        snapshot = await plugin.storage.getSession<any[]>(pendingPriorityDeltaQueueKey) || [];
        if (snapshot.length > 0) {
          await plugin.storage.setSession(pendingPriorityDeltaQueueKey, null);
        }
      });

      // If another execution already cleared it, bail out
      if (snapshot.length === 0) {
        return;
      }

      incRemBatchActive = true;
      await plugin.storage.setSession('plugin_operation_active', true);

      console.log(`[Tracker] deltaQueue: draining ${snapshot.length} entry/entries`);

      // Group by remId and sum deltas.
      const byRem = new Map<string, {
        incDelta: number; cardDelta: number;
        hasIncPowerup: boolean; hasCards: boolean; hasCardPriorityPowerup: boolean;
        event?: PriorityChangeEvent;
      }>();
      for (const entry of snapshot) {
        const existing = byRem.get(entry.remId);
        if (existing) {
          existing.incDelta += entry.incDelta;
          existing.cardDelta += entry.cardDelta;
        } else {
          byRem.set(entry.remId, {
            incDelta: entry.incDelta,
            cardDelta: entry.cardDelta,
            hasIncPowerup: entry.hasIncPowerup,
            hasCards: entry.hasCards,
            hasCardPriorityPowerup: entry.hasCardPriorityPowerup,
            // The deltas for one rem are summed into a single write, so the
            // history records one gesture: the first one queued for it.
            event: entry.event,
          });
        }
      }

      const { setCardPriority } = await import('../lib/card_priority');
      const { getIncrementalRemFromRem, setIncRemPriority } = await import('../lib/incremental_rem');
      const { updateCardPriorityCache, flushPendingCardPriorityUpdates } = await import('../lib/card_priority/cache');
      const isLight = await shouldUseLightMode(plugin as any);

      // Everything that is not per-rem is done once after the loop: the IncRem
      // cache (~8MB, see the batch save above), the card-cache flush, the widget
      // refresh, the cascade and the queue guard. The cascade in particular used
      // to be set to ONE rem id per iteration, so rems written before the watcher
      // woke up could be overwritten by the next and never cascade.
      const incCacheChanges: IncRemCacheChanges = new Map();
      const writtenRemIds: string[] = [];
      let wroteCardPriority = false;

      for (const [remId, agg] of byRem) {
        const rem = await plugin.rem.findOne(remId);
        if (!rem) { console.warn('[Tracker] deltaQueue: rem not found', remId); continue; }

        let didWrite = false;
        const messages: string[] = [];

        // --- IncRem priority ---
        if (agg.hasIncPowerup && agg.incDelta !== 0) {
          const incRemInfo = await getIncrementalRemFromRem(plugin as any, rem);
          if (incRemInfo) {
            const oldP = incRemInfo.priority;
            const newP = Math.max(0, Math.min(100, oldP + agg.incDelta));
            if (oldP !== newP) {
              await setIncRemPriority(plugin as any, rem, newP, {
                event: agg.event ?? 'quick',
              });
              const updated = await getIncrementalRemFromRem(plugin as any, rem);
              if (updated) incCacheChanges.set(remId, updated);
              messages.push(`IncRem ${oldP} → ${newP}`);
              didWrite = true;
            }
          }
        }

        // --- Card priority ---
        if ((agg.hasCards || agg.hasCardPriorityPowerup) && agg.cardDelta !== 0) {
          const { getCardPriority } = await import('../lib/card_priority');
          const cardInfo = await getCardPriority(plugin as any, rem);
          const oldP = cardInfo?.priority ?? 50;
          const newP = Math.max(0, Math.min(100, oldP + agg.cardDelta));
          if (oldP !== newP) {
            if (!agg.hasCardPriorityPowerup) await rem.addPowerup('cardPriority');
            await setCardPriority(plugin as any, rem, newP, 'manual', true, {
              event: agg.event ?? 'quick',
            });
            // Awaited and deferred: queued before the single flush after the loop.
            await updateCardPriorityCache(plugin as any, rem._id, true, {
              remId: rem._id, priority: newP, source: 'manual',
            } as any, { deferFlush: true });
            wroteCardPriority = true;
            messages.push(`Card ${oldP} → ${newP}`);
            didWrite = true;
          }
        }

        if (didWrite) {
          writtenRemIds.push(remId);
          console.log(`[Tracker] deltaQueue applied for ${remId}: ${messages.join(', ')}`);
        }
      }

      if (writtenRemIds.length > 0) {
        await applyIncRemCacheChanges(plugin, incCacheChanges);
        if (wroteCardPriority) {
          // One flush, which also signals the display widgets.
          await flushPendingCardPriorityUpdates(plugin as any);
        } else {
          // Signal card-priority display widgets to refresh.
          const { cardPriorityCacheRefreshKey } = await import('../lib/consts');
          await plugin.storage.setSession(cardPriorityCacheRefreshKey, Date.now());
        }

        // The watcher accepts an array and applies the flashcard-prioritisation gate.
        await plugin.storage.setSession('pendingInheritanceCascade', writtenRemIds);

        // Global-context survivor so the queue event-guard lets this through.
        try {
          const manualRems = await plugin.storage.getSession<string[]>('manual_priority_pending_rems') || [];
          const added = writtenRemIds.filter((id) => !manualRems.includes(id));
          if (added.length > 0) {
            await plugin.storage.setSession('manual_priority_pending_rems', [...manualRems, ...added]);
          }
        } catch (_) { }
      }
    } catch (err) {
      console.error('[Tracker] deltaQueue failed:', err);
    } finally {
      deltaQueueRunning = false;
      incRemBatchActive = false;
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  });
}
