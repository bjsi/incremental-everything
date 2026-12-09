import { refreshAuthoritativeAggregatesFromCardRead } from '../authoritative_aggregates';
import { cardLastSeenAt, cardTypeTag } from '../priority_review_document/cooling';
import { Card, PluginRem, RNPlugin, RemId } from '@remnote/plugin-sdk';
import { allCardPriorityInfoKey, cardPriorityCacheRefreshKey, orphanRemIdsKey } from '../consts';
import {
  CardPriorityInfo,
  PrioritySource,
  calculateCardRemPercentilesFromCards,
} from './types';
import { getRawCardPriorityString, isHiddenSlotMigrated } from './slot_access';
import { getCardPriority, calculateNewPriority, setCardPriority } from './index';
import {
  writeCardPriorityCache,
  loadPersistedCardPriorities,
  persistCardPriorityStore,
  markCardPriorityDirty,
  loadDirtySet,
  flushDirtySet,
} from './persistence';
import dayjs from 'dayjs';
import * as _ from 'remeda';

let cacheUpdateTimer: ReturnType<typeof setTimeout> | null = null;
let pendingUpdates = new Map<RemId, { info: CardPriorityInfo | null; isLight: boolean }>();
const lightModeOptimisticOverrides = new Map<RemId, { info: CardPriorityInfo; expiresAt: number }>();

export function getPendingCacheUpdate(remId: RemId): CardPriorityInfo | null | undefined {
  const update = pendingUpdates.get(remId);
  if (update?.info) {
    return update.info;
  }

  const override = lightModeOptimisticOverrides.get(remId);
  if (override && Date.now() < override.expiresAt) {
    return override.info;
  }

  return undefined;
}

let isFlushing = false;
/**
 * A producer that queues one Rem every second or so (a loop over Rems, each iteration a few
 * bridge calls) used to get one flush per Rem: each flush reads and rewrites the whole cache
 * (~0.9 s on a 47,000-Rem KB), so 70 Rems cost a minute of flushes (seen December 2, 2026).
 * After its first round, a flush loop with only background updates waiting holds the next
 * round until nothing new was queued for this long, up to the maximum. An update pushed by
 * a UI action (isLight) is never held.
 */
const BACKGROUND_QUIET_MS = 1500;
const BACKGROUND_MAX_WAIT_MS = 10_000;
let lastQueuedAt = 0;
/** A flush that starts within this of the last one's end is the same stream of updates. */
const STREAM_GAP_MS = 2500;
let lastFlushEndedAt = 0;
/** Set by a caller that awaits the flush (flushPendingCardPriorityUpdates): the hold ends at once. */
let releaseHold = false;
/** Who queued the updates of the round being gathered, for the console line. */
const pendingReasons = new Map<string, number>();
const noteReason = (reason: string) => pendingReasons.set(reason, (pendingReasons.get(reason) ?? 0) + 1);
const hasLightPending = () => {
  for (const u of pendingUpdates.values()) if (u.isLight) return true;
  return false;
};
let needsHeavyRecalcNextRound = false;
/** Settles when the running flush loop has drained — see whenCardPriorityCacheFlushed. */
let activeFlush: Promise<void> | null = null;

/**
 * Waits for the flush in progress, which drains every update queued before it
 * ends. For a caller that has just queued an update (updateCardPriorityCache
 * starts the flush itself) and must not move on until it is written. Calling
 * flushCacheUpdatesNow instead would return at once while that flush runs and
 * then schedule a second full pass over the cache.
 */
export function whenCardPriorityCacheFlushed(): Promise<void> {
  return activeFlush ?? Promise.resolve();
}

async function flushCacheUpdates(plugin: RNPlugin, forceHeavyRecalc = false, explicit = false) {
  if (pendingUpdates.size === 0 && !forceHeavyRecalc) return;

  if (isFlushing) {
    if (forceHeavyRecalc) needsHeavyRecalcNextRound = true;
    if (explicit) releaseHold = true; // a caller is waiting on this flush: no more gathering
    return; // Already flushing, the current loop will pick up any new updates added to pendingUpdates
  }

  isFlushing = true;
  let settleFlush!: () => void;
  activeFlush = new Promise<void>((resolve) => (settleFlush = resolve));

  try {
    let round = 0;
    while (pendingUpdates.size > 0 || needsHeavyRecalcNextRound || forceHeavyRecalc) {
      // Held from the second round on, and also in the first round of a loop that starts
      // right after another ended: each flush blocks the plugin bridge, so a producer's next
      // Rem lands just after the flush is over and would start a loop of its own (69 one-Rem
      // flushes from the Priority Bridge at startup, December 2, 2026).
      const inStream = round++ > 0 || (!explicit && Date.now() - lastFlushEndedAt < STREAM_GAP_MS);
      if (inStream && !forceHeavyRecalc && !needsHeavyRecalcNextRound) {
        const heldSince = Date.now();
        while (
          !releaseHold &&
          !hasLightPending() &&
          !needsHeavyRecalcNextRound &&
          Date.now() - lastQueuedAt < BACKGROUND_QUIET_MS &&
          Date.now() - heldSince < BACKGROUND_MAX_WAIT_MS
        ) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      releaseHold = false;
      const updatesToProcess = new Map(pendingUpdates);
      pendingUpdates.clear();
      const reasons = [...pendingReasons].map(([r, n]) => (n > 1 ? `${r} ×${n}` : r)).join(', ');
      pendingReasons.clear();

      const runHeavy = forceHeavyRecalc || needsHeavyRecalcNextRound;
      forceHeavyRecalc = false;
      needsHeavyRecalcNextRound = false;

      if (updatesToProcess.size === 0 && !runHeavy) break;

      // Timed for the console: a flush blocks RemNote for seconds on a large KB, and its start
      // time lets a slow command's `[Cloze]` line be matched against it.
      const roundStartedAt = Date.now();
      const cache = (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || [];
      const readAt = Date.now();

      let needsHeavyRecalc = runHeavy;

      // Build a Map for O(1) lookups and updates
      const cacheMap = new Map<RemId, CardPriorityInfo>();
      for (const info of cache) {
        cacheMap.set(info.remId, info);
      }

      for (const [remId, update] of updatesToProcess.entries()) {
        const existing = cacheMap.get(remId);
        let priorityChanged = false;

        if (existing) {
          if (update.info) {
            // If this is an actively pushed update (manual or light UI action), 
            // or if it's strictly newer than the cache DB timestamp, we trust it over the DB snapshot.
            const isActivelyPushedUpdate = update.isLight || (update.info.lastUpdated && update.info.lastUpdated >= existing.lastUpdated);

            if (existing.priority !== update.info.priority || existing.source !== update.info.source) {
              priorityChanged = true;
            }

            const newPriorityForMap = isActivelyPushedUpdate ? update.info.priority : existing.priority;

            cacheMap.set(remId, {
              ...existing,
              ...update.info,
              priority: newPriorityForMap,
              source: isActivelyPushedUpdate ? update.info.source : existing.source,
              kbPercentile: existing.kbPercentile
            });
          } else {
            cacheMap.delete(remId);
            priorityChanged = true;
          }
        } else if (update.info) {
          cacheMap.set(remId, update.info);
          priorityChanged = true;
        }

        if (priorityChanged) {
          needsHeavyRecalc = true;
        }
      }

      // Record the changed ids for the next startup to re-read. The persisted
      // copy is no longer rewritten here — it is read only at startup, so
      // keeping it live was ~3.2MB of work per flush that nothing consumed.
      for (const remId of updatesToProcess.keys()) {
        markCardPriorityDirty(plugin, remId);
      }

      // Convert map back to array.
      const updatedCache = Array.from(cacheMap.values());

      let writeStartedAt = Date.now();
      if (needsHeavyRecalc) {
        // Per-card universe: kbPercentile is the rem's mean-rank percentile
        // across the expanded card population (matches Weighted Shield).
        const percentileByRem = calculateCardRemPercentilesFromCards(updatedCache);
        const enrichedCache = updatedCache.map((info) => ({
          ...info,
          kbPercentile: percentileByRem[info.remId] ?? 0,
        }));
        writeStartedAt = Date.now();
        await writeCardPriorityCache(plugin, enrichedCache);
      } else {
        await writeCardPriorityCache(plugin, updatedCache);
      }

      // Signal all listeners that the cache has been updated
      // This is crucial for UI components to refresh their priority displays
      const writtenAt = Date.now();
      await plugin.storage.setSession(cardPriorityCacheRefreshKey, Date.now());
      const doneAt = Date.now();
      console.log(
        `[Cache] flush at ${dayjs(roundStartedAt).format('HH:mm:ss.SSS')}: ${updatesToProcess.size} Rem(s) ` +
          `in ${doneAt - roundStartedAt} ms (read ${readAt - roundStartedAt}, ` +
          `${needsHeavyRecalc ? 'percentiles' : 'merge'} ${writeStartedAt - readAt}, ` +
          `write ${writtenAt - writeStartedAt}, signal ${doneAt - writtenAt})` +
          (reasons ? ` — from ${reasons}` : '')
      );
    }
  } catch (err) {
    console.error(`[Cache] Error inside while loop:`, err);
  } finally {
    isFlushing = false;
    activeFlush = null;
    lastFlushEndedAt = Date.now();
    settleFlush();
  }
}

export async function updateCardPriorityCache(
  plugin: RNPlugin,
  remId: RemId,
  isLightUpdate = false,
  optimisticInfo?: Partial<CardPriorityInfo> | null,
  /**
   * deferFlush — queue only: the caller flushes once for its whole batch
   * (flushPendingCardPriorityUpdates). reason — who asked, for the flush's console line.
   */
  options?: { deferFlush?: boolean; reason?: string }
) {
  try {
    let updatedInfo: CardPriorityInfo | null = null;

    if (optimisticInfo && optimisticInfo.remId) {
      // Optimistic Path: Use provided info directly (fastest, no DB read)
      // We assume the caller provided enough info to be useful (at least remId, priority, source)
      // Check if we need to fetch other fields if they are missing? 
      // For now, assume if optimisticInfo is provided, it's intended to replace/merge.
      // But we need a base.
      // Strategy: If optimisticInfo is "complete enough", use it. Else fetch and merge.
      // For priority/source updates, we usually have previous info in cache.

      // Let's rely on the caller passing a mostly complete object if they avoid the DB read.
      // OR, we can read from the existing cache to fill gaps?
      // Reading from pendingUpdates or session cache takes time? No, session cache read is effectively sync if cached? 2 calls?

      // Simplest robust approach: If optimisticInfo has priority/source, use it.
      // If full object is passed, use it.
      if (optimisticInfo.cardCount !== undefined) {
        updatedInfo = optimisticInfo as CardPriorityInfo;
      } else {
        // Should fetch to be safe if incomplete, OR merging logic.
        // Let's implement fetch-then-merge for partial, OR skip-fetch for full.
        // For now, let's stick to the previous override logic BUT prefer optimistic if valid.
        const rem = await plugin.rem.findOne(remId);
        const fetched = rem ? await getCardPriority(plugin, rem) : null;
        if (fetched) {
          updatedInfo = { ...fetched, ...optimisticInfo };
        }
      }
    } else {
      // Standard Path: Fetch from DB
      const rem = await plugin.rem.findOne(remId);
      updatedInfo = rem ? await getCardPriority(plugin, rem) : null;
    }

    pendingUpdates.set(remId, { info: updatedInfo, isLight: isLightUpdate });
    lastQueuedAt = Date.now();
    noteReason(options?.reason ?? (isLightUpdate ? 'ui' : 'unnamed'));

    // Inject into the 5-second TTL map so the UI can safely read it 
    // after React completes its async render cycles and before the DB commits
    if (updatedInfo && isLightUpdate) {
      lightModeOptimisticOverrides.set(remId, {
        info: updatedInfo,
        expiresAt: Date.now() + 5000
      });
    }

    if (options?.deferFlush) return;

    // The flushCacheUpdates function now has an intelligent internal `isFlushing` loop
    // that prevents overlapping saves and safely batches rapid requests. 
    // We no longer need arbitrary `setTimeout` delays. We ask it to flush immediately.
    flushCacheUpdates(plugin).catch(e => {
      console.error('[Cache] Automated flush failed:', e);
    });
  } catch (e) {
    console.error('Error updating card priority cache for Rem:', remId, e);
  }
}

/** Ratings are flushed once this long has passed without another one. */
const RATED_FLUSH_IDLE_MS = 60_000;
/** At this many Rems waiting, the flush no longer waits for a pause in the ratings. */
const RATED_FLUSH_MAX_REMS = 25;
/** Even then it stays clear of the next card appearing (2.2 s measured for the write). */
const RATED_FLUSH_AT_CAP_DELAY_MS = 2500;
const ratedRemIds = new Set<RemId>();
let ratedFlushTimer: ReturnType<typeof setTimeout> | null = null;
let ratedFlushAtCap = false;

/**
 * The cache update for a rated card. A rating changes a Rem's due data, never its priority, and
 * a flush reads and rewrites the whole cache (over 2 s, for one Rem or many), so ratings are
 * batched. Nothing in the queue needs them sooner: the shields leave out rated Rems through the
 * seen list, and cooling keeps its own record of the session's ratings. A view opened mid-queue
 * (Priority Graph, Selection Odds) can show a rated Rem's due data up to the next flush.
 *
 * The Rem is marked dirty at once, so the next startup re-reads it even if the app quits before
 * the flush. Queue exit flushes through flushCacheUpdatesNow.
 */
export function updateCardPriorityCacheAfterRating(plugin: RNPlugin, remId: RemId) {
  markCardPriorityDirty(plugin, remId);
  ratedRemIds.add(remId);
  // Further ratings do not postpone a flush already due at the cap.
  if (ratedFlushAtCap) return;
  ratedFlushAtCap = ratedRemIds.size >= RATED_FLUSH_MAX_REMS;
  if (ratedFlushTimer) clearTimeout(ratedFlushTimer);
  ratedFlushTimer = setTimeout(
    () => {
      drainRatedCards(plugin)
        .then(() => flushCacheUpdates(plugin))
        .catch((e) => console.error('[Cache] Flush after ratings failed:', e));
    },
    ratedFlushAtCap ? RATED_FLUSH_AT_CAP_DELAY_MS : RATED_FLUSH_IDLE_MS
  );
}

/** For a new queue's shield data: leaving by navigation fires no QueueExit, so no flush ran. */
export async function flushRatedCardsNow(plugin: RNPlugin) {
  if (ratedRemIds.size === 0) return;
  await drainRatedCards(plugin);
  await flushCacheUpdates(plugin);
}

async function drainRatedCards(plugin: RNPlugin) {
  if (ratedFlushTimer) clearTimeout(ratedFlushTimer);
  ratedFlushTimer = null;
  ratedFlushAtCap = false;
  const remIds = [...ratedRemIds];
  ratedRemIds.clear();
  for (const remId of remIds) {
    try {
      const rem = await plugin.rem.findOne(remId);
      const info = rem ? await getCardPriority(plugin, rem) : null;
      pendingUpdates.set(remId, { info, isLight: true });
      noteReason('rating');
      if (info) lightModeOptimisticOverrides.set(remId, { info, expiresAt: Date.now() + 5000 });
    } catch (e) {
      console.error('Error updating card priority cache for rated Rem:', remId, e);
    }
  }
}

/**
 * Holds an entry for a new Rem until rereadCardPriorityCacheWhenCardsExist flushes it. Flushing
 * now as well would rewrite the whole cache (over 2 s) twice per new Rem, with the entry about
 * to be replaced anyway. Readers in this realm see it through getPendingCacheUpdate, and it is
 * marked dirty so that a reload before the flush still re-reads the Rem.
 */
export function holdCardPriorityCacheEntry(plugin: RNPlugin, info: CardPriorityInfo) {
  markCardPriorityDirty(plugin, info.remId);
  pendingUpdates.set(info.remId, { info, isLight: true });
  lightModeOptimisticOverrides.set(info.remId, { info, expiresAt: Date.now() + 5000 });
}

/** Held entries are re-read and flushed once no new one has been held for this long. */
const HELD_FLUSH_IDLE_MS = 12_000;
/** A long run of clozes still gets its flush this long after the first one. */
const HELD_FLUSH_MAX_WAIT_MS = 60_000;
/** A Rem whose cards don't exist yet at the flush is read once more this much later. */
const HELD_RETRY_MS = 15_000;
const heldRemIds = new Set<RemId>();
let heldFlushTimer: ReturnType<typeof setTimeout> | null = null;
let heldRunStartedAt: number | null = null;

/**
 * Replaces an optimistic entry with one read from the Rem's real cards. A command that writes the
 * text a card is made from (Alt+Z) cannot read that card straight away, so it stores what it
 * knows and calls this. One flush serves a whole run of clozes, once the run pauses: a flush
 * blocks RemNote for over 2 s on a large KB, and a press landing in one took 6.7 s instead of
 * 0.9 s. Until then other views see the new Rem only if another flush writes the held entry.
 */
export function rereadCardPriorityCacheWhenCardsExist(plugin: RNPlugin, remId: RemId) {
  heldRemIds.add(remId);
  const now = Date.now();
  heldRunStartedAt ??= now;
  if (heldFlushTimer) clearTimeout(heldFlushTimer);
  const delayMs = Math.min(HELD_FLUSH_IDLE_MS, heldRunStartedAt + HELD_FLUSH_MAX_WAIT_MS - now);
  heldFlushTimer = setTimeout(() => {
    heldFlushTimer = null;
    heldRunStartedAt = null;
    const remIds = [...heldRemIds];
    heldRemIds.clear();
    void rereadHeldEntries(plugin, remIds, true);
  }, Math.max(0, delayMs));
}

async function rereadHeldEntries(plugin: RNPlugin, remIds: RemId[], retryWithoutCards: boolean) {
  const withoutCards: RemId[] = [];
  for (const remId of remIds) {
    try {
      const rem = await plugin.rem.findOne(remId);
      if (!rem) {
        // Deleted since: drop its entry, including one another flush already wrote.
        pendingUpdates.set(remId, { info: null, isLight: false });
        continue;
      }
      if (((await rem.getCards()) || []).length === 0) {
        // Its held entry, if still pending, is flushed below as it is.
        withoutCards.push(remId);
        continue;
      }
      pendingUpdates.set(remId, { info: await getCardPriority(plugin, rem), isLight: false });
    } catch (e) {
      console.warn('[Cache] Deferred card re-read failed for Rem:', remId, e);
    }
  }
  await flushCacheUpdates(plugin).catch((e) => console.error('[Cache] Flush of held entries failed:', e));
  if (retryWithoutCards && withoutCards.length > 0) {
    setTimeout(() => void rereadHeldEntries(plugin, withoutCards, false), HELD_RETRY_MS);
  }
}

/**
 * Flushes what is queued and waits until it is written, for a writer that queued its
 * entries with `deferFlush` (and awaited them, so they are in before the flush starts).
 * Not flushCacheUpdatesNow: that forces a percentile pass even with nothing queued and
 * drains the batched ratings, and when it raced an entry still being read it produced an
 * extra full pass over the cache ("0 Rem(s)" in the console) before the real one. A
 * round that changes a priority recalculates the percentiles by itself.
 */
export async function flushPendingCardPriorityUpdates(plugin: RNPlugin) {
  await flushCacheUpdates(plugin, false, true);
  await whenCardPriorityCacheFlushed();
}

export async function flushCacheUpdatesNow(plugin: RNPlugin) {
  await drainRatedCards(plugin);
  await flushCacheUpdates(plugin, true);
}

/**
 * Flushes pending cache updates immediately but respects the 'isLight'
 * flag of the pending updates. It does NOT force a heavy recalculation.
 * This is used for fast, in-queue UI updates.
 */
export async function flushLightCacheUpdates(plugin: RNPlugin) {
  await flushCacheUpdates(plugin);
}

/**
 * Builds an optimized cache from pre-tagged card priorities.
 *
 * This function is used after pre-computation to quickly build the cache
 * from existing cardPriority tags. Applies the same per-rem-call elimination
 * tricks as loadCardPriorityCache: bucket cards from one card.getAll(), use
 * the PluginRem objects from taggedRem() directly, and rely on getCardPriority's
 * parallelized slot reads.
 *
 * @param plugin Plugin instance
 */
export async function buildOptimizedCardPriorityCache(plugin: RNPlugin) {
  console.log('[Card Priority Cache] Building optimized cache from pre-tagged priorities...');
  const startTime = Date.now();

  const allCards = await plugin.card.getAll();
  const cardRemIds = allCards ? _.uniq(allCards.map((c) => c.remId)) : [];
  console.log(`[Card Priority Cache] Found ${cardRemIds.length} rems with cards`);

  // Bucket cards by rem once.
  const cardsByRem = new Map<RemId, Card[]>();
  for (const c of allCards || []) {
    const arr = cardsByRem.get(c.remId);
    if (arr) arr.push(c);
    else cardsByRem.set(c.remId, [c]);
  }

  const cardPriorityPowerup = await plugin.powerup.getPowerupByCode('cardPriority');
  const taggedForInheritanceRems = (await cardPriorityPowerup?.taggedRem()) || [];
  const inheritanceRemIdSet = new Set<RemId>(taggedForInheritanceRems.map((r) => r._id));
  console.log(`[Card Priority Cache] Found ${inheritanceRemIdSet.size} rems tagged with cardPriority powerup`);

  const untaggedWithCards: string[] = cardRemIds.filter((id) => !inheritanceRemIdSet.has(id));
  const totalUnique = inheritanceRemIdSet.size + untaggedWithCards.length;
  console.log(
    `[Card Priority Cache] Total ${totalUnique} rems to process (${taggedForInheritanceRems.length} tagged + ${untaggedWithCards.length} untagged-with-cards)`
  );

  if (totalUnique === 0) {
    console.log('[Card Priority Cache] No cards or cardPriority tags found. Setting empty cache.');
    // Genuinely empty: this KB has no cards and no tags, so an empty mirror is
    // the truth, not an absence of data.
    await writeCardPriorityCache(plugin, []);
    await persistCardPriorityStore(plugin, [], Date.now(), Date.now());
    return;
  }

  const cardPriorityInfos: CardPriorityInfo[] = [];
  const batchSize = 100;

  // Pass 1: tagged rems via PluginRem (no findOne / hasPowerup).
  let lastTaggedDecade = -1;
  for (let i = 0; i < taggedForInheritanceRems.length; i += batchSize) {
    const batch = taggedForInheritanceRems.slice(i, i + batchSize);

    const batchResults = await Promise.all(
      batch.map(async (rem) => {
        const preloadedCards = cardsByRem.get(rem._id) || [];
        return await getCardPriority(plugin, rem, { preloadedCards });
      })
    );

    cardPriorityInfos.push(...(batchResults.filter((info) => info !== null) as CardPriorityInfo[]));

    const processed = Math.min(i + batchSize, taggedForInheritanceRems.length);
    const decade = Math.floor((processed / taggedForInheritanceRems.length) * 100 / 10) * 10;
    if (decade > lastTaggedDecade) {
      const elapsed = Math.round((Date.now() - startTime) / 1000);
      console.log(
        `[Card Priority Cache] Pass 1 (tagged) progress: ${decade}% (${processed}/${taggedForInheritanceRems.length}) — ${elapsed}s elapsed`
      );
      lastTaggedDecade = decade;
    }
  }

  // Pass 2: untagged rems with cards (require findOne; will walk ancestors).
  const pass2Start = Date.now();
  let lastUntaggedDecade = -1;
  for (let i = 0; i < untaggedWithCards.length; i += batchSize) {
    const batch = untaggedWithCards.slice(i, i + batchSize);

    const batchResults = await Promise.all(
      batch.map(async (remId) => {
        const rem = await plugin.rem.findOne(remId);
        if (!rem) return null;
        const preloadedCards = cardsByRem.get(remId) || [];
        return await getCardPriority(plugin, rem, { preloadedCards });
      })
    );

    cardPriorityInfos.push(...(batchResults.filter((info) => info !== null) as CardPriorityInfo[]));

    const processed = Math.min(i + batchSize, untaggedWithCards.length);
    const decade = Math.floor((processed / Math.max(1, untaggedWithCards.length)) * 100 / 10) * 10;
    if (decade > lastUntaggedDecade) {
      const elapsed = Math.round((Date.now() - pass2Start) / 1000);
      console.log(
        `[Card Priority Cache] Pass 2 (untagged) progress: ${decade}% (${processed}/${untaggedWithCards.length}) — ${elapsed}s elapsed`
      );
      lastUntaggedDecade = decade;
    }
  }

  console.log(`[Card Priority Cache] Found ${cardPriorityInfos.length} raw entries. Calculating percentiles...`);

  const percentileByRem = calculateCardRemPercentilesFromCards(cardPriorityInfos);
  const enrichedInfos = cardPriorityInfos.map((info) => ({
    ...info,
    kbPercentile: percentileByRem[info.remId] ?? 0,
  }));

  // Full rebuild (the 'Update all inherited Card Priorities' command): mirror it
  // immediately rather than five seconds later.
  await writeCardPriorityCache(plugin, enrichedInfos);
  // 'Update all inherited Card Priorities' reads every priority from the DB, so
  // it is a cold build by any other name and may advance builtAt.
  await persistCardPriorityStore(plugin, enrichedInfos, startTime, startTime);
  const totalTime = Math.round((Date.now() - startTime) / 1000);
  console.log(`[Card Priority Cache] Successfully built and enriched cache with ${enrichedInfos.length} entries in ${totalTime}s.`);
}


/**
 * Maximum age of a persisted blob that may still be used for a warm start.
 *
 * This is the backstop for the one change the warm path cannot see. A priority
 * hand-edited in the editor moves a CHILD rem and leaves the tagged rem's
 * `updatedAt` untouched (measured — lib/updated_at_probe.ts). While the plugin is
 * running that does not matter, because the GlobalRemChanged listener catches it
 * and the mirror is rewritten. But a hand edit made on ANOTHER DEVICE, or with
 * the plugin disabled, arrives with no signal the warm path can detect.
 *
 * A periodic cold rebuild bounds how long such an edit can stay wrong, turning an
 * unbounded silent staleness into "at most a week". Cheap: one cold build every
 * seven days instead of every launch.
 */
const MAX_WARM_STORE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How many reused entries to spot-check against the database before trusting the
 * blob. Any mismatch aborts the warm start and falls back to a cold build.
 *
 * The sample is not looking for the hand-edit case above (a sample of 200 in
 * 45,000 would usually miss a single edited rem). It is looking for the blob
 * being wrong in bulk — a botched write, a KB restored from backup, an import
 * that rewrote priorities wholesale — where even a small sample hits it. It costs
 * one slot read each, so ~200 calls against the ~135,000 a cold build would pay.
 */
const WARM_SELF_CHECK_SAMPLE = 200;

/**
 * Builds a CardPriorityInfo from a stored priority/source plus the rem's cards,
 * with NO database access at all.
 *
 * This is what makes the warm path worth having: the card-derived fields are the
 * bulk of a CardPriorityInfo, and every one of them is computable locally from
 * the single card.getAll() the build already does. Only priority and source ever
 * needed a slot read, and those are what the blob holds.
 *
 * Kept deliberately in step with getCardPriority's arithmetic — the `?? Infinity`
 * on nextRepetitionTime is what implicitly excludes UNSCHEDULED cards from due
 * counts, and diverging here would give warm and cold builds different numbers.
 *
 * Cards under a PAUSED deck are deliberately still counted as due: pausing
 * defers work rather than cancelling it (see isPerCardDue). Note the cold path
 * reads `rem.getCards()`, which returns [] for a paused rem, so it under-reports
 * them — a pre-existing divergence, and the reason the warm path is preferred.
 */
function buildInfoFromStore(
  remId: RemId,
  stored: { priority: number; source: PrioritySource },
  cards: Card[]
): CardPriorityInfo {
  const now = Date.now();
  const startOfToday = dayjs().startOf('day').valueOf();
  return {
    remId,
    priority: stored.priority,
    source: stored.source,
    // The blob does not carry lastUpdated (dropping it is a third of its bytes,
    // and only one comparison reads it). Zero means "unknown", which makes
    // flushCacheUpdates treat any incoming update as newer — the DB-wins
    // direction, which is the safe one for a value we did not read.
    lastUpdated: 0,
    cardCount: cards.length,
    dueCards: cards.filter((c) => (c.nextRepetitionTime ?? Infinity) <= now).length,
    dueCardsOverdue: cards.filter((c) => (c.nextRepetitionTime ?? Infinity) <= startOfToday).length,
    cardsNextRep: cards.map((c) => c.nextRepetitionTime ?? null),
    // From the same launch-time card.getAll() — see CardPriorityInfo.cardsLastSeen.
    cardsLastSeen: cards.map((c) => cardLastSeenAt(c as any)),
    cardsType: cards.map((c) => cardTypeTag((c as any).type)),
    cardsCreatedAt: cards.map((c) => (typeof (c as any).createdAt === 'number' ? (c as any).createdAt : null)),
  };
}

/**
 * Attempts Phase 1 from the persisted blob, reading slots only for rems that
 * changed.
 *
 * Returns null to mean "do a cold build" — for a missing/invalid blob, an
 * expired one, or a self-check that disagrees with the database. Never returns a
 * partially-trusted result: the caller should not have to reason about degrees.
 */
async function tryWarmPhase1(
  plugin: RNPlugin,
  taggedRems: PluginRem[],
  cardsByRem: Map<RemId, Card[]>
): Promise<{ infos: CardPriorityInfo[]; builtAt: number } | null> {
  const store = await loadPersistedCardPriorities(plugin);
  if (!store) return null;

  // Staleness is measured from builtAt — the last FULL read of the database —
  // never from syncedAt. A warm start advances syncedAt, so using that here
  // would push the deadline forward on every launch and the rebuild this guard
  // exists to force would never happen.
  const age = Date.now() - store.meta.builtAt;
  if (age > MAX_WARM_STORE_AGE_MS) {
    console.log(
      `[Card Priority Cache] Stored cache was last fully rebuilt ${Math.round(age / 86400000)}d ago ` +
        `(max ${MAX_WARM_STORE_AGE_MS / 86400000}d) — cold build to pick up any off-device hand edits.`
    );
    return null;
  }

  // Anything changed while the plugin was running, recorded as it happened. This
  // is what covers hand edits, which move a child rem and so never show up in
  // the updatedAt comparison below.
  //
  // Flushed first: the in-memory set is written on a 10s throttle, so a change
  // made moments before this build would still be sitting in memory and would be
  // read back as absent.
  await flushDirtySet(plugin);
  const dirty = await loadDirtySet(plugin);

  // Partition on the free `updatedAt` already present in the taggedRem payload:
  // no call is made to decide whether a rem needs re-reading.
  const reusable: PluginRem[] = [];
  const mustRead: PluginRem[] = [];
  for (const rem of taggedRems) {
    const stored = store.byRem.get(rem._id);
    if (!stored) {
      mustRead.push(rem); // newly tagged since the copy was written
    } else if (dirty.has(rem._id)) {
      mustRead.push(rem); // changed in a previous session, recorded at the time
    } else if (typeof rem.updatedAt === 'number' && rem.updatedAt > store.meta.syncedAt) {
      mustRead.push(rem); // touched since the copy was written
    } else {
      reusable.push(rem);
    }
  }

  console.log(
    `[Card Priority Cache] Warm start: ${reusable.length} rems from store, ` +
      `${mustRead.length} to re-read (${dirty.size} from the dirty set; ` +
      `last full rebuild ${Math.round(age / 60000)}min ago).`
  );

  // Spot-check before trusting the reused majority.
  if (reusable.length > 0) {
    const step = Math.max(1, Math.floor(reusable.length / WARM_SELF_CHECK_SAMPLE));
    const sample: PluginRem[] = [];
    for (let i = 0; i < reusable.length && sample.length < WARM_SELF_CHECK_SAMPLE; i += step) {
      sample.push(reusable[i]);
    }

    // Same slot-retirement settling getCardPriority does first, so the sample
    // reads exactly the slots the cold build read.
    await isHiddenSlotMigrated(plugin);
    const mismatches = (
      await Promise.all(
        sample.map(async (rem) => {
          const live = await getRawCardPriorityString(rem);
          const stored = store.byRem.get(rem._id)!;
          // A tagged rem with NO stored value is not a disagreement: getCardPriority
          // synthesises an 'inherited' or 'default' entry for it, and that is what
          // the cold build saved. Comparing '' against that number failed every
          // such rem — and a KB restored from a backup can have nearly all its
          // values in that state (RemNote keeps the old slot values in the rem's
          // `bpc` field, which getPowerupProperty does not read), so the check
          // failed 200/200 on every launch, right after the cold build that wrote
          // the copy. Like is compared with like: no live value must mean a
          // synthesised stored entry.
          if (!live) {
            return stored.source === 'inherited' || stored.source === 'default' ? null : rem._id;
          }
          const liveNum = parseInt(live);
          return !isNaN(liveNum) && liveNum === stored.priority ? null : rem._id;
        })
      )
    ).filter(Boolean);

    if (mismatches.length > 0) {
      console.warn(
        `[Card Priority Cache] Warm start self-check failed: ${mismatches.length}/${sample.length} ` +
          `sampled rems disagree with the store (e.g. ${mismatches.slice(0, 3).join(', ')}). Cold build.`
      );
      return null;
    }
  }

  const infos: CardPriorityInfo[] = [];
  for (const rem of reusable) {
    infos.push(
      buildInfoFromStore(rem._id, store.byRem.get(rem._id)!, cardsByRem.get(rem._id) || [])
    );
  }

  const batchSize = 100;
  for (let i = 0; i < mustRead.length; i += batchSize) {
    const batch = mustRead.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((rem) =>
        getCardPriority(plugin, rem, { preloadedCards: cardsByRem.get(rem._id) || [] })
      )
    );
    for (const info of results) if (info) infos.push(info);
  }

  return { infos, builtAt: store.meta.builtAt };
}

/**
 * Builds the Card Priority Cache (distinct from the IncRem cache).
 *
 * Phase 1: Load pre-tagged cards (synchronous, blocks startup briefly)
 * Phase 2: Process untagged cards in the background
 *
 * Phase 1 optimization: instead of iterating uniqueRemIds and round-tripping
 * findOne + hasPowerup for each rem, we use the PluginRem objects already
 * returned by taggedRem() (every one of them has the powerup by definition)
 * and bucket cards from a single plugin.card.getAll() call so each rem's
 * cards arrive locally without an extra rem.getCards() round-trip.
 *
 * @param plugin Plugin instance
 */
export interface CardPriorityCacheLoad {
  /**
   * Phase 2 — the deferred pre-tagging of untagged rems with cards — which keeps
   * running after the build itself resolves. `true` once it has finished (or
   * there was nothing to defer), `false` if it hit a fatal error.
   */
  deferred: Promise<boolean>;
}

export async function loadCardPriorityCache(
  plugin: RNPlugin,
  opts?: { forceCold?: boolean }
): Promise<CardPriorityCacheLoad> {
  console.log(
    `[Card Priority Cache] Starting cache build with deferred loading...` +
      (opts?.forceCold ? ' (FORCED COLD — ignoring the saved copy)' : '')
  );

  const startTime = Date.now();

  const allCards = await plugin.card.getAll();
  const cardRemIds = allCards ? _.uniq(allCards.map((c) => c.remId)) : [];
  console.log(`[Card Priority Cache] Found ${cardRemIds.length} rems with cards`);

  // Same read, second use: the Practiced Queues summary statistics are rebuilt
  // from these cards instead of from a card.getAll() of their own. Not awaited —
  // it waits for the Incremental Rem cache and must not hold this build up.
  void refreshAuthoritativeAggregatesFromCardRead(plugin, { cards: allCards || [] });

  // Bucket cards by rem once — replaces per-rem rem.getCards() inside getCardPriority.
  const cardsByRem = new Map<RemId, Card[]>();
  for (const c of allCards || []) {
    const arr = cardsByRem.get(c.remId);
    if (arr) arr.push(c);
    else cardsByRem.set(c.remId, [c]);
  }

  const cardPriorityPowerup = await plugin.powerup.getPowerupByCode('cardPriority');
  const taggedForInheritanceRems = (await cardPriorityPowerup?.taggedRem()) || [];
  const inheritanceRemIdSet = new Set<RemId>(taggedForInheritanceRems.map((r) => r._id));
  console.log(`[Card Priority Cache] Found ${inheritanceRemIdSet.size} rems tagged with cardPriority powerup`);

  // Untagged-with-cards = rems with cards that are NOT tagged. taggedRem()
  // already tells us which rems carry the powerup, so we can split without
  // per-rem hasPowerup checks.
  const untaggedRemIds: string[] = cardRemIds.filter((id) => !inheritanceRemIdSet.has(id));
  // Inheritance-only = rems tagged with cardPriority that have no cards of
  // their own (they exist purely so descendants can inherit the priority).
  const inheritanceOnlyCount = inheritanceRemIdSet.size - (cardRemIds.length - untaggedRemIds.length);
  const totalUnique = cardRemIds.length + inheritanceOnlyCount;
  console.log(
    `[Card Priority Cache] Total ${totalUnique} rems to process (${cardRemIds.length} with cards + ${inheritanceOnlyCount} inheritance-only)`
  );

  if (totalUnique === 0) {
    console.log('[Card Priority Cache] No cards or cardPriority tags found. Setting empty cache.');
    await writeCardPriorityCache(plugin, []);
    await persistCardPriorityStore(plugin, [], Date.now(), Date.now());
    return { deferred: Promise.resolve(true) };
  }

  const phase1Start = Date.now();
  // Baseline for the NEXT startup's updatedAt delta. Taken before any reading
  // starts, so anything changed while this build runs is re-read next time
  // instead of falling into the gap between the read and the write.
  const syncStartedAt = Date.now();

  // Warm path first. It returns null for anything that makes the stored blob
  // untrustworthy — absent, wrong version, wrong KB, too old, or a self-check
  // that disagrees with the database — and the cold build below runs unchanged.
  // The cold build is not a degraded mode; it is what writes the blob the next
  // warm start depends on.
  //
  // forceCold skips it entirely. The 'Refresh Card Priority Cache' command exists
  // precisely for when the cache is suspected of being wrong, and answering that
  // by handing back the saved copy — which is derived from the same suspect state
  // — would make the command useless in the one situation anyone runs it. It
  // re-reads every slot from the database and rewrites the saved copy from what
  // it finds, so it also repairs the copy rather than merely bypassing it.
  const warmPriorities = opts?.forceCold
    ? null
    : await tryWarmPhase1(plugin, taggedForInheritanceRems, cardsByRem);

  if (warmPriorities) {
    const percentileByRemWarm = calculateCardRemPercentilesFromCards(warmPriorities.infos);
    const enrichedWarm = warmPriorities.infos.map((info) => ({
      ...info,
      kbPercentile: percentileByRemWarm[info.remId] ?? 0,
    }));
    await writeCardPriorityCache(plugin, enrichedWarm);
    // builtAt is CARRIED OVER, not refreshed: this build reused stored values for
    // most rems rather than reading them, so it is not a full verification and
    // must not reset the staleness deadline.
    await persistCardPriorityStore(plugin, enrichedWarm, warmPriorities.builtAt, syncStartedAt);

    const warmTime = Math.round((Date.now() - phase1Start) / 1000);
    const totalWarmTime = Math.round((Date.now() - startTime) / 1000);
    console.log(
      `[Card Priority Cache] Phase 1 complete (WARM). ${enrichedWarm.length} rems in ${warmTime}s ` +
      `(total ${totalWarmTime}s including ${totalWarmTime - warmTime}s setup)`
    );
    if (enrichedWarm.length > 0) {
      await plugin.app.toast(`✅ Loaded ${enrichedWarm.length} card priorities in ${totalWarmTime}s`);
    }
    return schedulePhase2(plugin, untaggedRemIds, totalUnique);
  }

  console.log(`[Card Priority Cache] Phase 1 (COLD) - Loading ${taggedForInheritanceRems.length} pre-tagged rems...`);
  const taggedPriorities: CardPriorityInfo[] = [];

  // Rescheduling these calls was tried and did nothing: replacing the batch
  // barrier with a sliding window of workers moved throughput 465 -> 489 rem/s,
  // while the IncRem cache load and the card.getAll() setup — neither of them
  // touched — got 5.7% and 14% faster in the same run. That was machine variance,
  // not the change, so the batching below was kept for being simpler.
  //
  // What that experiment did NOT establish, despite an earlier note here claiming
  // it did, is a fixed IPC ceiling. Most runs sit at ~465-490 rem/s (~1,400 slot
  // reads/s), but one hit 2,972 rem/s — six times faster, same code. It was not
  // cold-start versus plugin-reload, as first guessed: the 97s run was a reload
  // too. What the fast run had just done was a full CardPriority snapshot, which
  // reads the very same three slots on the very same 45k rems, leaving RemNote's
  // own store hot for exactly this loop's next pass.
  //
  // So the number to plan against is the cold one. Never benchmark this
  // immediately after a snapshot capture or another full build.
  //
  // The durable lever is still FEWER calls. Phase 1 issues three per rem — the
  // priority, source and lastUpdated slots read in getCardPriority. The warm path
  // above removes nearly all of them; see lib/card_priority/persistence.ts, and
  // lib/updated_at_probe.ts for why rem.updatedAt alone cannot be trusted as the
  // change signal.
  const checkBatchSize = 100;
  let lastProgressLogged = -1;
  for (let i = 0; i < taggedForInheritanceRems.length; i += checkBatchSize) {
    const batch = taggedForInheritanceRems.slice(i, i + checkBatchSize);

    const batchResults = await Promise.all(
      batch.map(async (rem) => {
        const preloadedCards = cardsByRem.get(rem._id) || [];
        return await getCardPriority(plugin, rem, { preloadedCards });
      })
    );
    for (const info of batchResults) {
      if (info) taggedPriorities.push(info);
    }

    const processed = Math.min(i + checkBatchSize, taggedForInheritanceRems.length);
    const progress = Math.floor((processed / taggedForInheritanceRems.length) * 100);
    const decade = Math.floor(progress / 10) * 10;
    if (decade > lastProgressLogged) {
      const elapsed = Math.round((Date.now() - phase1Start) / 1000);
      console.log(
        `[Card Priority Cache] Phase 1 progress: ${decade}% (${processed}/${taggedForInheritanceRems.length}) — ${elapsed}s elapsed`
      );
      lastProgressLogged = decade;
    }
  }

  console.log(`[Card Priority Cache] Found ${taggedPriorities.length} tagged entries. Calculating percentiles...`);
  const percentileByRemPhase1 = calculateCardRemPercentilesFromCards(taggedPriorities);
  const enrichedTaggedPriorities = taggedPriorities.map((info) => ({
    ...info,
    kbPercentile: percentileByRemPhase1[info.remId] ?? 0,
  }));

  // Cold build: the mirror must land with it, so the next launch can start warm.
  await writeCardPriorityCache(plugin, enrichedTaggedPriorities);
  // Cold build: every priority came from the database, so this DOES advance
  // builtAt and restarts the staleness clock.
  await persistCardPriorityStore(plugin, enrichedTaggedPriorities, syncStartedAt, syncStartedAt);

  const phase1Ms = Date.now() - phase1Start;
  const phase1Time = Math.round(phase1Ms / 1000);
  const totalTime = Math.round((Date.now() - startTime) / 1000);
  // Throughput and concurrency are logged, not just the wall clock, so a pasted
  // log is comparable across runs on different-sized libraries and says which
  // scheduling strategy produced it. Setup is broken out because it is a fixed
  // card.getAll() + taggedRem() cost that no change to the loop below can move.
  const remsPerSec = phase1Ms > 0 ? Math.round((enrichedTaggedPriorities.length / phase1Ms) * 1000) : 0;
  console.log(
    `[Card Priority Cache] Phase 1 complete. Loaded and enriched ${enrichedTaggedPriorities.length} tagged rems ` +
    `in ${phase1Time}s (${remsPerSec} rem/s, batch ${checkBatchSize}; ` +
    `total ${totalTime}s including ${totalTime - phase1Time}s setup)`
  );

  if (enrichedTaggedPriorities.length > 0) {
    await plugin.app.toast(`✅ Loaded ${enrichedTaggedPriorities.length} pre-tagged card priorities in ${totalTime}s`);
  }

  return schedulePhase2(plugin, untaggedRemIds, totalUnique);
}

/**
 * Kicks off the deferred phase, or closes out the build when there is nothing
 * deferred. Shared by the warm and cold paths so they cannot drift on what
 * "finished" means — notably the card_priority_cache_fully_loaded flag, which
 * the inheritance cascade reads to decide whether the cache can be trusted as a
 * has-cards index.
 */
async function schedulePhase2(
  plugin: RNPlugin,
  untaggedRemIds: string[],
  totalUnique: number
): Promise<CardPriorityCacheLoad> {
  console.log(`[Card Priority Cache] Found ${untaggedRemIds.length} untagged rems with cards for deferred processing`);

  if (untaggedRemIds.length === 0) {
    console.log('[Card Priority Cache] All rems with cards are pre-tagged! No deferred processing needed.');
    await plugin.app.toast('✅ All card priorities loaded!');
    await plugin.storage.setSession('card_priority_cache_fully_loaded', true);
    return { deferred: Promise.resolve(true) };
  }

  const untaggedPercentage = Math.round((untaggedRemIds.length / totalUnique) * 100);
  if (untaggedPercentage > 20) {
    await plugin.app.toast(`⏳ Processing ${untaggedRemIds.length} untagged rems in background... `);
  }

  const deferred = new Promise<boolean>((resolve) => {
    setTimeout(() => {
      processDeferredCardPriorityCache(plugin, untaggedRemIds).then(resolve, () => resolve(false));
    }, 3000);
  });
  return { deferred };
}

/**
 * Processes untagged cards in the background and incrementally updates the cache.
 *
 * @param plugin Plugin instance
 * @param untaggedRemIds Array of rem IDs that don't have cardPriority tags yet
 */
async function processDeferredCardPriorityCache(plugin: RNPlugin, untaggedRemIds: string[]): Promise<boolean> {
  console.log(`[Card Priority Cache] Phase 2 (deferred) - Starting background processing of ${untaggedRemIds.length} untagged cards...`);
  const startTime = Date.now();

  let processed = 0;
  let errorCount = 0;
  const notFoundRemIds: string[] = [];
  const batchSize = 30;
  const delayBetweenBatches = 100;

  try {
    await plugin.storage.setSession('plugin_operation_active', true);
    for (let i = 0; i < untaggedRemIds.length; i += batchSize) {
      const batch = untaggedRemIds.slice(i, i + batchSize);
      const newPriorities: CardPriorityInfo[] = [];

      await Promise.all(
        batch.map(async (remId) => {
          try {
            const rem = await plugin.rem.findOne(remId);
            if (!rem) {
              // The card store reports this rem, but the rem itself is gone —
              // i.e. an orphan card. Collect the IDs and log them once as a
              // group below (a per-rem warn here spams the console with an
              // async stack trace for every orphan).
              notFoundRemIds.push(remId);
              return;
            }

            // Read the current value BEFORE calculating, and pass it in.
            //
            // This third argument is not optional in spirit: calculateNewPriority's
            // first act is to return `existingPriority` unchanged when its source is
            // 'manual' or 'incremental'. Called without it (the previous behaviour)
            // that guard is dead code, and the function recomputes from scratch —
            // IncRem → ancestor → default — then the write below stamps the result
            // over whatever the user had set by hand.
            //
            // It stays invisible in normal use, because a rem with a manual priority
            // is tagged, and tagged rems never reach Phase 2 (they are filtered out
            // via the powerup's taggedRem() list in loadCardPriorityCache). The risk
            // is whenever that list under-reports — which it demonstrably does; it is
            // exactly what the debug widget's CardPriority Tag Audit exists to
            // measure. Any rem it omits reaches Phase 2 and, before this change,
            // had its manual priority recomputed away.
            //
            // NOTE: this is a latent bug fixed on its own merits. It is NOT the cause
            // of manual priorities being lost when importing between knowledge bases —
            // that was traced to RemNote's importer and reproduced with the plugin
            // fully disabled (see the wiki Troubleshooting entry).

            // The stored value, read alongside — it is what decides whether a
            // write is redundant, and getCardPriority cannot answer that.
            //
            // getCardPriority never returns null for these rems: when nothing is
            // stored it SYNTHESISES an entry from the ancestor walk (source
            // 'inherited') or the default setting (source 'default'). Comparing
            // that against calculateNewPriority compared one derivation with the
            // same derivation, so `unchanged` was true for essentially every rem
            // this phase exists to tag — the write never ran, the powerup was
            // never applied, and the identical set of "untagged rems with cards"
            // came back at the next startup. 'Update all inherited Card
            // Priorities' leads its guard with `!hasPowerupTag` instead, which is
            // why running it by hand did stick.
            const [storedRaw, existing] = await Promise.all([
              getRawCardPriorityString(rem),
              getCardPriority(plugin, rem),
            ]);
            const calculated = await calculateNewPriority(plugin, rem, existing);

            let cardInfo = existing;
            const unchanged =
              !!storedRaw &&
              existing &&
              existing.priority === calculated.priority &&
              existing.source === calculated.source;

            if (!unchanged) {
              await setCardPriority(plugin, rem, calculated.priority, calculated.source);
              cardInfo = await getCardPriority(plugin, rem);
            }

            if (cardInfo) {
              newPriorities.push(cardInfo);
            }

            processed++;
          } catch (error) {
            console.error(`[Card Priority Cache] DEFERRED: Error processing rem ${remId}:`, error);
            errorCount++;
          }
        })
      );

      if (newPriorities.length > 0) {
        const currentCache = (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || [];
        const mergedCache = [...currentCache, ...newPriorities];

        const percentileByRemDeferred = calculateCardRemPercentilesFromCards(mergedCache);
        const enrichedCache = mergedCache.map((info) => ({
          ...info,
          kbPercentile: percentileByRemDeferred[info.remId] ?? 0,
        }));

        await writeCardPriorityCache(plugin, enrichedCache);
        await plugin.storage.setSession(cardPriorityCacheRefreshKey, Date.now());
      }

      if (
        processed % Math.max(500, Math.floor(untaggedRemIds.length * 0.2)) === 0 ||
        processed === untaggedRemIds.length
      ) {
        const progress = Math.round((processed / untaggedRemIds.length) * 100);
        const elapsed = Math.round((Date.now() - startTime) / 1000);
        console.log(`[Card Priority Cache] Phase 2 progress: ${progress}% (${processed}/${untaggedRemIds.length}) — ${elapsed}s elapsed`);
      }

      if (i + batchSize < untaggedRemIds.length) {
        await new Promise((resolve) => setTimeout(resolve, delayBetweenBatches));
      }
    }

    const totalTime = Math.round((Date.now() - startTime) / 1000);
    const notFoundCount = notFoundRemIds.length;
    console.log(
      `[Card Priority Cache] Phase 2 complete. ` +
      `Processed ${processed} cards in ${totalTime}s ` +
      `(${notFoundCount} orphan rems skipped, ${errorCount} errors)`
    );

    // Persist orphan rem IDs so the 'Update all inherited Card Priorities'
    // cleanup can reuse them without re-scanning, and surface a non-destructive
    // suggestion. We deliberately do NOT auto-delete here: cache build runs at
    // startup before sync may have fully hydrated, so a transient null must not
    // trigger irreversible card removal.
    if (notFoundCount > 0) {
      console.log(`[Card Priority Cache] ${notFoundCount} orphan rem(s) (cards exist but rem not found):`);
      console.log(notFoundRemIds.join('\n'));
      await plugin.storage.setSession(orphanRemIdsKey, notFoundRemIds);
      setTimeout(() => {
        plugin.app.toast(
          `⚠️ ${notFoundCount} orphan card${notFoundCount === 1 ? '' : 's'} detected (their rem was deleted). ` +
          `Run 'Update all inherited Card Priorities' command to review and clean them up.`
        );
      }, 2500);
    } else {
      await plugin.storage.setSession(orphanRemIdsKey, []);
    }

    await plugin.app.toast(`✅ Background processing complete! All ${processed} card priorities are now cached (${totalTime}s).`);
    await plugin.storage.setSession('card_priority_cache_fully_loaded', true);

    if (untaggedRemIds.length > 1000) {
      setTimeout(() => {
        plugin.app.toast(
          `💡 Tip: Run 'Update all inherited Card Priorities' to avoid background processing in future sessions`
        );
      }, 2000);
    }
    return true;
  } catch (error) {
    console.error('[Card Priority Cache] Phase 2 fatal error during background processing:', error);
    await plugin.app.toast('⚠️ Background processing encountered an error. Some cards may not be cached.');
    return false;
  } finally {
    await plugin.storage.setSession('plugin_operation_active', false);
  }
}
