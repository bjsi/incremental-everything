import { clearSelectionCache } from '../lib/editor_selection';
import { registerQueueTurnTracking } from '../lib/queue_turn';
import { AppEvents, ReactRNPlugin, RemId, PluginRem, BuiltInPowerupCodes, RichTextElementRemInterface, QueueInteractionScore } from '@remnote/plugin-sdk';
import { deferDuringNativeDrill, isNativeDrillQueue, registerNativeDrillListeners } from '../lib/mastery_drill_native';
import { registerClusterRatingReadback } from '../lib/cluster_rating_readback';
import { FinalDrillEntry, buildDrillEntry } from '../lib/mastery_drill_status';
import { deferDuringLearnNew, noteCoolingRating, registerQueueCoolingListeners } from '../lib/queue_cooling_skip';
import { registerRecognitionFirst } from '../lib/recognition_first';
import * as _ from 'remeda';
import {
  allIncrementalRemKey,
  allIncrementalRemSlimKey,
  priorityCalcScopeRemIdsKey,
  priorityCalcScopeCompletenessKey,
  currentSubQueueIdKey,
  priorityShieldHistoryKey,
  cardPriorityShieldHistoryKey,
  documentPriorityShieldHistoryKey,
  seenRemInSessionKey,
  seenCardInSessionKey,
  allCardPriorityInfoKey,
  documentCardPriorityShieldHistoryKey,
  queueSessionCacheKey,
  currentScopeRemIdsKey,
  powerupCode,
  dismissedPowerupCode,
  repHistorySlotCode,
  incrementalQueueActiveKey,
  currentIncrementalRemTypeKey,
  displayWeightedShieldId,
  flashcardBarShieldModeKey,
  sourceFloatingActiveIdKey,
  autoFocusQueueDashboardId,
  pendingQueueDashboardRefocusKey,
  flashcardHistoryTextLimit,
  remHistoryTextLimit,
  enableMasteryDrillId,
  autoRefreshPriorityQueueId,
} from '../lib/consts';
import {
  CardPriorityInfo,
  QueueSessionCache,
  autoAssignCardPriority,
  calculateCardRemPercentilesFromCards,
  expandCardInfosToCards,
  isPerCardDue,
  PerCardShieldItem,
  getCardPriority,
  setCardPriority,
  PrioritySource,
} from '../lib/card_priority';
import { IncrementalRem, getIncrementalRemFromRem, isKnownIncRemId } from '../lib/incremental_rem';
import { markIncRemDirty } from '../lib/incremental_rem/persistence';
import { flushCacheUpdatesNow, flushRatedCardsNow, updateCardPriorityCache, updateCardPriorityCacheAfterRating } from '../lib/card_priority/cache';
// Static, never `await import()`: a lazily loaded chunk fails in the index
// sandbox (classic-script eval of `import.meta`), see the note in tracker.ts.
import { readCardPriorityByRem } from '../lib/card_priority/shared_read';
import { setCurrentIncrementalRem } from '../lib/incremental_rem';
import { transferToDismissed } from '../lib/dismissed';
import { IncrementalRep } from '../lib/incremental_rem/types';
import { isPriorityReviewDocument, extractOriginalScopeFromPriorityReview } from '../lib/priority_review_document';
import { ensureShieldCoolingScanned, runShieldCoolingScan } from '../lib/priority_review_document/shield_cooling_scan';
import { isPriorityQueueDoc, refreshPriorityQueue } from '../lib/priority_review_document/queue_doc';
import {
  calculateAllPercentiles,
  calculateWeightedShield,
} from '../lib/utils';
import {
  saveKBShield,
  saveDocumentShield,
  formatShieldSummary,
  ShieldSaveSummary,
  isIncRemDue,
  isCardDue,
  isCardDueOverdue,
  isPerCardDueOverdue,
  VerifyOptions,
  ShieldHistoryEntry,
} from '../lib/shield_history';
import { computeUnifiedShield } from '../lib/unified_shield';
import { resetQueueSession, clearSeenItems, calculateDueIncRemCount, countDueIncRems } from '../lib/session_helpers';
import { registerQueueCounter, clearQueueUI } from '../lib/ui_helpers';
import { buildComprehensiveScope, buildLightScope } from '../lib/scope_helpers';
import { SlimIncRem } from '../lib/incremental_rem/cache';
import { safeRemTextToString } from '../lib/pdfUtils';
import {
  flashcardHistorySpec,
  remHistorySpec,
  prependHistoryEntry,
  readHistoryShard,
  writeHistoryShard,
} from '../lib/history_shards';
import { recordRatingWithoutEvent, registerQueueSessionTracking, saveCurrentSession, hasActiveSession } from '../lib/queue_session';
import { openQueueDashboard } from '../lib/queue_dashboard';
import { getEffectivePerformanceMode, lightModeIfKnown, shouldUseLightMode } from '../lib/mobileUtils';
import { primeQueuePrefetch, flushPendingServed } from '../lib/queue_prefetch';
import dayjs from 'dayjs';
import { getIESetting } from '../lib/settings';
import { recordRemChangeEvent } from '../lib/rem_change_tape';
import { isOperationSuppressed } from '../lib/operation_suppression';
import { registerTagSubtreeCSSListeners } from '../lib/tag_subtree_css';

// Debounce/timeout constants
const CARD_PROCESSING_DEBOUNCE_MS = 2000;
const REM_CHANGE_DEBOUNCE_MS = 1000;

type ResetSessionItemCounter = () => void;

type QueueScopeResolution = {
  scopeForPriorityCalc: RemId | null | undefined;
  scopeForItemSelection: RemId | null;
  originalScopeId: RemId | null | undefined;
  isPriorityReviewDoc: boolean;
};


/**
 * Determines which scope IDs should be used for item selection and priority
 * calculations when entering the queue.
 *
 * - For regular queues both scopes stay on the incoming `subQueueId`.
 * - For Priority Review Docs, item selection stays on that generated document
 *   while priority calculations use the original scope (or `null` for full KB).
 * - If the title cannot be parsed we only mark `isPriorityReviewDoc` so callers
 *   can react without inheriting a stale scope.
 *
 * @param plugin Plugin instance to access the RemNote API.
 * @param subQueueId RemId of the active queue or `null`.
 * @returns Resolved scopes plus the Priority Review flag.
 */
async function resolveQueueScopes(
  plugin: ReactRNPlugin,
  subQueueId: RemId | null | undefined
): Promise<QueueScopeResolution> {
  const baseScopes: QueueScopeResolution = {
    scopeForPriorityCalc: subQueueId || null,
    scopeForItemSelection: subQueueId || null,
    originalScopeId: subQueueId || null,
    isPriorityReviewDoc: false,
  };

  if (!subQueueId) {
    return baseScopes;
  }

  const queueRem = await plugin.rem.findOne(subQueueId);
  if (!queueRem) {
    return baseScopes;
  }

  const isPriorityReviewDoc = await isPriorityReviewDocument(queueRem);
  if (!isPriorityReviewDoc) {
    return baseScopes;
  }

  console.log('QUEUE ENTER: Priority Review Document detected!');

  const extractedScopeId = await extractOriginalScopeFromPriorityReview(queueRem);

  if (extractedScopeId === undefined) {
    console.warn('QUEUE ENTER: Could not extract scope from Priority Review Document');
    return { ...baseScopes, isPriorityReviewDoc: true };
  }

  console.log('QUEUE ENTER: Priority Review Document setup:');
  console.log(`  - Item selection from: Priority Review Doc (${subQueueId})`);
  console.log(
    `  - Priority calculations for: ${extractedScopeId ? `Original scope (${extractedScopeId})` : 'Full KB'
    }`
  );

  return {
    scopeForPriorityCalc: extractedScopeId,
    scopeForItemSelection: subQueueId,
    originalScopeId: extractedScopeId,
    isPriorityReviewDoc: true,
  };
}

/**
 * Registers a listener that runs after the user exits the queue to flush caches and persist shield history.
 *
 * @param plugin Plugin instance to interact with RemNote APIs.
 * @param resetSessionItemCounter Callback to reset the session counter UI.
 */
export function registerQueueExitListener(
  plugin: ReactRNPlugin,
  resetSessionItemCounter: ResetSessionItemCounter
) {
  plugin.event.addListener(AppEvents.QueueExit, undefined, async ({ subQueueId: rawSubQueueId }) => {
    // The regular-queue Mastery Drill's one-session document gets no document shield (see QueueEnter).
    const subQueueId = isNativeDrillQueue(rawSubQueueId) ? undefined : rawSubQueueId;
    // Safety net: always clear the incremental queue flag on exit.
    // The QueueComponent's useEffect cleanup may not fire if its iframe is destroyed abruptly.
    await plugin.storage.setSession(incrementalQueueActiveKey, false);
    await plugin.storage.setSession(currentIncrementalRemTypeKey, undefined);

    // Commit the last served IncRem before anything reads the seen list below:
    // its normal confirmation would have arrived on the next GetNextCard call,
    // which never happens for the final item of a session.
    await flushPendingServed(plugin);

    await flushCacheUpdatesNow(plugin);

    // RemNote fires QueueExit with no subQueueId, so the queue that was open is
    // read from the id QueueEnter stored — and read NOW: resetQueueSession below
    // clears it, and the Priority Queue auto-refresh needs it after that.
    const exitQueueId: RemId | null =
      subQueueId || (await plugin.storage.getSession<RemId | null>(currentSubQueueIdKey)) || null;

    const originalScopeId = await plugin.storage.getSession<string | null>('originalScopeId');
    const priorityCalcScopeRemIds = await plugin.storage.getSession<RemId[] | null>(priorityCalcScopeRemIdsKey);

    // Everything the shield save computes is gathered here and printed once, at
    // the end, instead of a dozen lines as it goes.
    const exitStartedAt = Date.now();
    const summary: string[] = [
      `queue ${exitQueueId ?? 'ad-hoc'} · priority scope ${(priorityCalcScopeRemIds?.length || 0).toLocaleString()} Rems · ` +
        `history scope ${originalScopeId ?? (originalScopeId === null ? 'Full KB' : 'unknown')}`,
    ];
    const shieldLine = (r: ShieldSaveSummary) => summary.push(formatShieldSummary(r));
    const verifyNotes: string[] = [];

    if (!(await shouldUseLightMode(plugin))) {

      const skipCardHistorySave = await plugin.storage.getSession<boolean>('skipCardHistorySave');
      const skipIncRemHistorySave = await plugin.storage.getSession<boolean>('skipIncRemHistorySave');

      const isCardCacheLoaded = await plugin.storage.getSession<boolean>('card_priority_cache_fully_loaded');
      const isIncRemCacheLoaded = await plugin.storage.getSession<boolean>('inc_rem_cache_fully_loaded');

      const shouldSaveCard = isCardCacheLoaded || !skipCardHistorySave;
      const shouldSaveIncRem = isIncRemCacheLoaded || !skipIncRemHistorySave;

      const allIncRems = (await plugin.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) || [];
      const allCardInfos = (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || [];
      const seenRemIds = (await plugin.storage.getSession<string[]>(seenRemInSessionKey)) || [];
      const seenCardIds = (await plugin.storage.getSession<string[]>(seenCardInSessionKey)) || [];

      const displayWeighted = await getIESetting(plugin, displayWeightedShieldId);

      // Save KB-level shields. Cards first: the unified Priority Shield, stored
      // on the IncRem entry, needs the card side's verified top missed priority,
      // and each history key must be written once per exit.
      // Card KB shield: recorded over the PER-CARD universe, the same one the
      // queue's shield and the Weighted Shield popup use. It used to be recorded
      // over CardPriorityInfo[] — one entry per Rem-with-cards — so the stored
      // series described a different population from the one on screen: 45,350
      // against 67,597, and a weighted shield several points apart.
      const startOfToday = dayjs().startOf('day').valueOf();
      const allCardItems = expandCardInfosToCards(allCardInfos);
      const cardVerifyOptions: VerifyOptions<PerCardShieldItem> = {
        getCards: async (item) => {
          const rem = await plugin.rem.findOne(item.remId);
          return rem ? await rem.getCards() : [];
        },
        dueThreshold: startOfToday,
        notes: verifyNotes,
      };

      // Cooling, judged NOW rather than read from the last refresh: the siblings
      // reviewed in this very session are the ones that make the top unreviewed
      // due Rems ineligible, and only a fresh scan knows about them. The shield
      // is a minimum, so only the head of the ranking can move it — the top
      // overdue Rems by priority, KB-wide and in the document scope, are enough
      // and cost about a second. Published to the cache so the next session's
      // live shield starts from the same knowledge.
      let coolingRemIds: ReadonlySet<string> = new Set();
      if (shouldSaveCard) {
        try {
          const scan = await runShieldCoolingScan(plugin, {
            allCardInfos,
            seenRemIds: seenCardIds,
            scopeRemIds: priorityCalcScopeRemIds,
            scopeRemId: originalScopeId ?? null,
          });
          coolingRemIds = scan.excludedIds;
          summary.push(
            `cooling: ${scan.coolingInHead} of ${scan.checked} top overdue Rems cooling, ` +
              `${scan.held.length} held back by a cooling ancestor; all excluded from the shield`
          );
        } catch (e) {
          console.warn('[QueueExit] Cooling scan failed; the shield is saved without the exclusion:', e);
        }
      }

      // The card side of the unified shield: undefined = unusable (not saved
      // this exit), null = nothing missed.
      let cardKbAbsolute: number | null | undefined;
      if (shouldSaveCard) {
        const cardKb = await saveKBShield(
          plugin,
          allCardItems,
          (item) => isPerCardDueOverdue(item, startOfToday),
          seenCardIds,
          cardPriorityShieldHistoryKey,
          'Card',
          displayWeighted,
          cardVerifyOptions,
          coolingRemIds
        );
        shieldLine(cardKb);
        if (cardKb.status) cardKbAbsolute = cardKb.status.absolute;
        else if (isCardCacheLoaded && allCardItems.length === 0) cardKbAbsolute = null;
      } else {
        summary.push('KB  Card   skipped: cache incomplete');
      }

      const seenRemSet = new Set(seenRemIds);
      const seenCardSet = new Set(seenCardIds);
      const unifiedExtend = (
        incRems: IncrementalRem[],
        cards: PerCardShieldItem[],
        cardAbsolute: number | null
      ) => (status: ShieldHistoryEntry) => {
        status.unified = computeUnifiedShield({
          incRems,
          isIncRemDue: (r) => isIncRemDue(r) && !seenRemSet.has(r.remId),
          cards,
          isCardDue: (c) => isPerCardDueOverdue(c, startOfToday) && !seenCardSet.has(c.remId),
          incRemAbsolute: status.absolute,
          cardAbsolute,
          computeWeighted: displayWeighted,
        });
      };

      if (shouldSaveIncRem) {
        shieldLine(await saveKBShield(
          plugin, allIncRems as any, isIncRemDue, seenRemIds, priorityShieldHistoryKey, 'IncRem', displayWeighted,
          undefined, undefined,
          cardKbAbsolute === undefined ? undefined : unifiedExtend(allIncRems, allCardItems, cardKbAbsolute)
        ));
        if (cardKbAbsolute === undefined) summary.push('KB  Priority skipped: card side not saved');
      } else {
        summary.push('KB  IncRem skipped: cache incomplete (Priority Shield not saved)');
      }

      // Save document-level shields if scope exists
      const historyKey = originalScopeId || subQueueId || await plugin.storage.getSession<string>(currentSubQueueIdKey);

      // Document shields are computed by intersecting the (now complete) caches
      // with the scope FROZEN AT QUEUE ENTER. So they need a guard the KB shields
      // above do not: `shouldSaveIncRem` asks "is the cache loaded now", which by
      // exit is true even when the scope was materialised from an empty cache
      // half an hour earlier. Intersecting a full cache with a truncated scope
      // produces a plausible-looking, wrong universe — 239 IncRems instead of
      // 5,525 in the session that surfaced this. Skipping the entry is the
      // correct outcome; a wrong entry is permanent and indistinguishable from a
      // real drop in the user's shield history.
      const scopeCompleteness =
        (await plugin.storage.getSession<{ incRem: boolean; card: boolean; fullKb: boolean }>(
          priorityCalcScopeCompletenessKey
          // absent = session predating this key; assume complete and behave as before
        )) ?? { incRem: true, card: true, fullKb: false };

      // Recovery: a full-KB scope is just "every card rem plus every incremental
      // rem", and by now both caches HAVE finished loading. So when it was built
      // truncated we can reconstruct it exactly rather than throw the session's
      // shield history away. Only valid for the full-KB branch — a tree-walked
      // scope is not derivable from the caches and must not be faked.
      let docScopeRemIds = priorityCalcScopeRemIds;
      let scopeUsable = { incRem: scopeCompleteness.incRem, card: scopeCompleteness.card };
      if (scopeCompleteness.fullKb && (!scopeCompleteness.incRem || !scopeCompleteness.card)) {
        if (isIncRemCacheLoaded && isCardCacheLoaded) {
          docScopeRemIds = Array.from(
            new Set<RemId>([
              ...allCardInfos.map((info) => info.remId).filter((id): id is RemId => !!id),
              ...allIncRems.map((rem) => rem.remId),
            ])
          );
          scopeUsable = { incRem: true, card: true };
          summary.push(
            `rebuilt the full-KB priority scope from the finished caches: ` +
              `${priorityCalcScopeRemIds?.length ?? 0} to ${docScopeRemIds.length} Rems (built while a cache was loading)`
          );
        }
      }

      if (historyKey && docScopeRemIds && docScopeRemIds.length > 0) {
        let cardDocAbsolute: number | null | undefined;
        if (shouldSaveCard && scopeUsable.card) {
          const cardDoc = await saveDocumentShield(
            plugin,
            allCardItems,
            docScopeRemIds,
            (item) => isPerCardDueOverdue(item, startOfToday),
            seenCardIds,
            documentCardPriorityShieldHistoryKey,
            historyKey,
            'Card',
            displayWeighted,
            cardVerifyOptions,
            coolingRemIds
          );
          shieldLine(cardDoc);
          if (cardDoc.status) cardDocAbsolute = cardDoc.status.absolute;
        } else if (shouldSaveCard) {
          summary.push('Doc Card   skipped: scope built before the card cache finished loading');
        }

        if (shouldSaveIncRem && scopeUsable.incRem) {
          const docScopeSet = new Set(docScopeRemIds);
          shieldLine(await saveDocumentShield(
            plugin,
            allIncRems as any,
            docScopeRemIds,
            isIncRemDue,
            seenRemIds,
            documentPriorityShieldHistoryKey,
            historyKey,
            'IncRem',
            displayWeighted,
            undefined,
            undefined,
            cardDocAbsolute === undefined
              ? undefined
              : unifiedExtend(
                  allIncRems.filter((r) => docScopeSet.has(r.remId)),
                  allCardItems.filter((c) => docScopeSet.has(c.remId)),
                  cardDocAbsolute
                )
          ));
          if (cardDocAbsolute === undefined) summary.push('Doc Priority skipped: card side not saved');
        } else if (shouldSaveIncRem) {
          summary.push('Doc IncRem skipped: scope built before the IncRem cache finished loading');
        }
        if (historyKey) summary.push(`doc history key ${historyKey}`);
      } else {
        summary.push('Doc shields skipped: no scope id or priority scope');
      }
    } else {
      summary.push('light mode: shield history not saved');
    }

    if (verifyNotes.length) summary.push(`verify: ${verifyNotes.join(' | ')}`);
    console.log(`[QueueExit] Shield summary (${Date.now() - exitStartedAt}ms)\n  ${summary.join('\n  ')}`);

    await resetQueueSession(plugin);
    resetSessionItemCounter();

    // The Priority Queue document you just practised is drained of what you
    // reviewed and topped back up, so it is ready before the next Practice.
    // Off the exit path: the delay keeps the bridge free for RemNote's own
    // teardown, and the guard is skipped because this IS the moment the queue
    // closes — the URL may still read /flashcards for a beat.
    void schedulePriorityQueueAutoRefresh(plugin, exitQueueId);
  });
}

async function schedulePriorityQueueAutoRefresh(plugin: ReactRNPlugin, queueId: RemId | null) {
  const tag = '[QueueExit] Priority Queue auto-refresh';
  try {
    if (!queueId) {
      console.log(`${tag}: skipped, no queue id (an ad-hoc or Practice All session)`);
      return;
    }
    if (!(await getIESetting(plugin, autoRefreshPriorityQueueId))) {
      console.log(`${tag}: skipped, the setting is off`);
      return;
    }
    // Light Mode exists to keep the plugin off the heavy KB-wide reads, and a
    // refresh makes them (the drain and the cooling scan each read every card
    // in the KB). Doing that at every queue exit would make Light Mode — and
    // mobile, where it is on by default — anything but light. The popup's
    // Refresh and Practice still work, so a Priority Queue can be built on
    // request.
    if (await shouldUseLightMode(plugin)) {
      console.log(`${tag}: skipped, Light Mode (refresh from the Priority Queue popup instead)`);
      return;
    }
    const doc = await plugin.rem.findOne(queueId);
    if (!doc) {
      console.log(`${tag}: skipped, queue document ${queueId} not found`);
      return;
    }
    if (!(await isPriorityQueueDoc(doc))) {
      console.log(`${tag}: skipped, ${queueId} is not a Priority Queue document`);
      return;
    }
    console.log(`${tag}: scheduled for ${queueId} in 2.5s`);
    setTimeout(async () => {
      try {
        const startedAt = Date.now();
        console.log(`${tag}: started for ${queueId}`);
        const result = await refreshPriorityQueue(plugin, {
          scopeRemId: await extractOriginalScopeFromPriorityReview(doc) ?? null,
          skipQueueGuard: true,
        });
        // The paused filter speaks up here too: this refresh happens with no
        // popup open, so the toast is the only place a skipped Rem is visible.
        const paused = result.selection?.skippedPausedItems ?? [];
        const highPaused = paused.filter((s) => s.priority < 20).length;
        console.log(
          `${tag}: done in ${Date.now() - startedAt}ms, holding ${result.holding.total}, ` +
            `drained ${result.drained.reviewed} reviewed, ${result.drained.cooling} cooling, ` +
            `${result.drained.ancestor} ancestor-held, ${result.drained.missing} missing, ` +
            `added ${result.added.total}, ${paused.length} paused skipped`
        );
        await plugin.app.toast(
          `Priority Queue refreshed: ${result.holding.total} items ready ` +
            `(drained ${result.drained.reviewed + result.drained.cooling + result.drained.ancestor + result.drained.missing}, added ${result.added.total})` +
            (result.drained.ancestor
              ? `. 🎭 ${result.drained.ancestor} held back for a due parent, which comes first`
              : '') +
            (paused.length
              ? `. ⚠️ ${paused.length} skipped in paused documents` +
                (highPaused ? `, ${highPaused} of them HIGH PRIORITY` : '') +
                ' — open the Priority Queue popup and Refresh to see them.'
              : '.')
        );
      } catch (e) {
        console.error(`${tag}: failed`, e);
      }
    }, 2500);
  } catch (e) {
    console.error(`${tag}: scheduling failed`, e);
  }
}

/**
 * Registers the global `AppEvents.URLChange` listener (triggered on any internal navigation)
 * to tear down queue-specific UI whenever the user leaves the /flashcards view.
 *
 * @param plugin Plugin instance for accessing window and UI helpers.
 */
export function registerURLChangeListener(plugin: ReactRNPlugin) {
  let wasInQueue = false;
  plugin.event.addListener(AppEvents.URLChange, undefined, async () => {
    const url = await plugin.window.getURL();
    // Entering a queue: forget the editor selection, or a queue command run in the
    // next seconds would act on it instead of the card. Here as well as in
    // QueueEnter, which does not always fire (iOS). Only on the way in, so a
    // previewer selection made during the session is kept.
    const inQueue = /\/(flashcards|need_to_learn)/.test(url);
    // What the Super Light Mode Rem-change listener goes by (QueueEnter may not fire).
    superLightQueueOpen = inQueue;
    if (inQueue && !wasInQueue) await clearSelectionCache(plugin);
    wasInQueue = inQueue;
    if (!url.includes('/flashcards')) {
      clearQueueUI(plugin);
      await setCurrentIncrementalRem(plugin, undefined);
      // Leaving the queue by navigation (Review in Editor, a link, a tab switch)
      // fires no QueueExit, and the queue widget's unmount cleanup is lost with
      // its iframe — so an IncRem turn would otherwise leave this flag true for
      // the rest of the session, and every "is a queue open?" check believes it.
      await plugin.storage.setSession(incrementalQueueActiveKey, false);
      await plugin.storage.setSession(currentIncrementalRemTypeKey, undefined);
    }
    // Same gap for the cluster sibling broadcast (card_info_bar): outside a queue it
    // describes a card nobody is looking at. See lib/queue_visible_card.
    if (!/\/(flashcards|need_to_learn)/.test(url)) {
      await plugin.storage.setSession('clusterVisibleCardId', undefined);
    }

    // Trigger inc rem counter widget reactivity by updating current document ID
    try {
      const { currentDocumentIdKey } = await import('../lib/consts');
      const focusedRem = await plugin.focus.getFocusedRem();
      const documentId = focusedRem?._id || null;
      await plugin.storage.setSession(currentDocumentIdKey, documentId);
    } catch (error) {
      // console.error('Failed to update document ID for counter:', error);
    }
  });
}

// ---------------------------------------------------------------------------
// Super Light Mode (lib/super_light.ts)
// ---------------------------------------------------------------------------

/**
 * Whether a queue is open, in Super Light Mode. Module state, read synchronously at
 * the top of the Rem-change listener. Set by QueueEnter/QueueExit and by URLChange,
 * since QueueEnter does not always fire on iOS and navigation fires no QueueExit.
 */
let superLightQueueOpen = false;

/**
 * QueueEnter / QueueExit in Super Light Mode: which queue is open, and nothing else.
 *
 * The full listeners build the document scope (every descendant, portal and
 * relationship of the practised document), read both caches, prime the IncRem
 * prefetch, and on exit save the shields. None of that has a reader here: no
 * Incremental Rem enters the queue and no shield or relative priority is shown.
 * The session record (lib/queue_session) and the per-card records have listeners
 * of their own.
 */
function registerSuperLightQueueListeners(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.QueueEnter, undefined, async ({ subQueueId: rawSubQueueId }) => {
    superLightQueueOpen = true;
    const subQueueId = isNativeDrillQueue(rawSubQueueId) ? undefined : rawSubQueueId;
    console.log('[SuperLight] QueueEnter: flashcards only, no scope or cache work. subQueueId:', subQueueId);
    // Read by "is a queue open?" checks, and by the queue's commands for their scope.
    await plugin.storage.setSession(currentSubQueueIdKey, subQueueId || null);
    await plugin.storage.setSession('originalScopeId', subQueueId || null);
    // An editor selection must not outrank the first cards (see registerURLChangeListener).
    await clearSelectionCache(plugin);
  });

  plugin.event.addListener(AppEvents.QueueExit, undefined, async () => {
    superLightQueueOpen = false;
    await plugin.storage.setSession(currentSubQueueIdKey, null);
    await plugin.storage.setSession('originalScopeId', null);
  });
}

/**
 * What the Rem-change listener knows of the Incremental Rems this session touched,
 * in Super Light Mode, where there is no IncRem cache to ask.
 *
 * The listener needs the state from BEFORE a change: when the Incremental tag is
 * removed by hand, the event arrives with the history slot already gone. Outside
 * this mode the cache holds that state. Here a Rem is remembered when it is focused
 * in the editor, and after each change to it, which covers a Rem the user is working
 * on. A tag removed from a Rem that was never focused in this session takes its
 * history with it; Dismiss and Done do not depend on this.
 */
const SUPER_LIGHT_RECENT_INCREMS_MAX = 100;
const superLightRecentIncRems = new Map<string, IncrementalRem>();

function rememberSuperLightIncRem(incRem: IncrementalRem | null | undefined) {
  if (!incRem) return;
  superLightRecentIncRems.delete(incRem.remId);
  superLightRecentIncRems.set(incRem.remId, incRem);
  if (superLightRecentIncRems.size > SUPER_LIGHT_RECENT_INCREMS_MAX) {
    superLightRecentIncRems.delete(superLightRecentIncRems.keys().next().value as string);
  }
}

function registerSuperLightFocusCapture(plugin: ReactRNPlugin) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  plugin.event.addListener(AppEvents.FocusedRemChange, undefined, () => {
    if (superLightQueueOpen) return;
    // The cursor passing over several Rems reads only the one it rests on.
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        if (superLightQueueOpen || (await isOperationSuppressed(plugin))) return;
        const rem = await plugin.focus.getFocusedRem();
        if (!rem) return;
        rememberSuperLightIncRem(await getIncrementalRemFromRem(plugin, rem));
      } catch {
        /* a Rem not remembered only loses the hand-removal recovery */
      }
    }, 600);
  });
}

/**
 * Registers logic that runs when entering the queue to precompute scopes, caches, and UI state.
 *
 * @param plugin Plugin instance for storage/settings access.
 * @param resetSessionItemCounter Callback to clear per-session card counters.
 */
/**
 * Queue entry in Light Mode.
 *
 * With no card-priority cache there are no percentiles and no shield, so what a queue
 * entry owes the session is small: which Incremental Rems the queue covers (for the
 * prefetch behind GetNextCard), and how many of them are due (the "+ N" counter).
 *
 * Full Mode's entry also did the following here, for readers that only exist in Full
 * Mode:
 *  - read the (empty) card cache and the whole IncRem cache, ~8 MB, where the slim list
 *    (id, date, priority) answers both questions above;
 *  - wrote the session cache with every due IncRem and its history in it;
 *  - built the document scope with four relationship calls per Rem, twice for a
 *    Priority Review Document.
 */
async function enterQueueInLightMode(
  plugin: ReactRNPlugin,
  queue: {
    subQueueId: RemId | undefined;
    scopeForItemSelection: RemId | null;
    /** undefined: not a Priority Review Document's own scope; null: the whole KB. */
    scopeForPriorityCalc: RemId | null | undefined;
    isPriorityReviewDoc: boolean;
  }
): Promise<void> {
  const { subQueueId, scopeForItemSelection, scopeForPriorityCalc, isPriorityReviewDoc } = queue;

  const incRems: SlimIncRem[] =
    (await plugin.storage.getSession<SlimIncRem[]>(allIncrementalRemSlimKey)) ??
    (await plugin.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) ??
    [];

  if (!scopeForItemSelection) {
    // The global queue: no document scope to wait for.
    void primeQueuePrefetch(plugin, subQueueId);
    registerQueueCounter(plugin, countDueIncRems(incRems));
    return;
  }

  const itemSelectionScope = await buildLightScope(plugin, scopeForItemSelection);
  await plugin.storage.setSession(currentScopeRemIdsKey, Array.from(itemSelectionScope));
  // The prefetch needs only the scope. Fire-and-forget, as in Full Mode.
  void primeQueuePrefetch(plugin, subQueueId);

  // The scope priorities are judged in. In Light Mode its one reader is the Weighted
  // Shield popup (Incremental Rems only). A Priority Review Document judges them in
  // the scope it was made from, not in itself.
  let priorityCalcScope = itemSelectionScope;
  if (isPriorityReviewDoc && scopeForPriorityCalc !== undefined) {
    priorityCalcScope =
      scopeForPriorityCalc === null
        ? new Set<RemId>(incRems.map((r) => r.remId))
        : scopeForPriorityCalc === scopeForItemSelection
          ? itemSelectionScope
          : await buildLightScope(plugin, scopeForPriorityCalc);
  }
  if (priorityCalcScope.size > 0) {
    await plugin.storage.setSession(priorityCalcScopeRemIdsKey, Array.from(priorityCalcScope));
  }

  const due = countDueIncRems(incRems, itemSelectionScope);
  console.log(
    `QUEUE ENTER (Light Mode): scope ${itemSelectionScope.size} Rems, ${due} due Incremental Rems.`
  );
  registerQueueCounter(plugin, due);
}

export function registerQueueEnterListener(
  plugin: ReactRNPlugin,
  resetSessionItemCounter: ResetSessionItemCounter
) {

  plugin.event.addListener(AppEvents.QueueEnter, undefined, async ({ subQueueId: rawSubQueueId }) => {
    // The regular-queue Mastery Drill's document exists for one session only: treat it like
    // the popup drill, as a KB-wide session, so no per-document shield or history is keyed to it.
    const subQueueId = isNativeDrillQueue(rawSubQueueId) ? undefined : rawSubQueueId;
    console.log('QUEUE ENTER: Starting session pre-calculation for subQueueId:', subQueueId);

    // Safety net: clear stale incremental queue flag from a previous session
    // whose iframe cleanup may not have fired.
    await plugin.storage.setSession(incrementalQueueActiveKey, false);
    await plugin.storage.setSession(currentIncrementalRemTypeKey, undefined);
    // A shield switched in the flashcard bar lasts one session; back to the setting.
    await plugin.storage.setSession(flashcardBarShieldModeKey, undefined);
    // An editor selection must not outrank the first cards (see registerURLChangeListener).
    await clearSelectionCache(plugin);

    resetSessionItemCounter();
    await clearSeenItems(plugin);

    const {
      scopeForPriorityCalc,
      scopeForItemSelection,
      originalScopeId,
      isPriorityReviewDoc,
    } = await resolveQueueScopes(plugin, subQueueId);

    await plugin.storage.setSession(currentSubQueueIdKey, subQueueId || null);
    await plugin.storage.setSession('originalScopeId', originalScopeId);
    await plugin.storage.setSession('isPriorityReviewDoc', isPriorityReviewDoc);

    if (await shouldUseLightMode(plugin)) {
      await enterQueueInLightMode(plugin, {
        subQueueId,
        scopeForItemSelection,
        scopeForPriorityCalc,
        isPriorityReviewDoc,
      });
      return;
    }

    await flushRatedCardsNow(plugin);
    const allCardInfos = (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || [];

    if (allCardInfos.length === 0) {
      console.warn('QUEUE ENTER: Card priority cache is empty! Flashcard calculations will be skipped.');
      await plugin.storage.setSession('skipCardHistorySave', true);
    } else {
      await plugin.storage.setSession('skipCardHistorySave', false);
    }

    const dueCardsInKB = !(await shouldUseLightMode(plugin)) ? allCardInfos.filter(info => info.dueCards > 0) : [];

    let docPercentiles: Record<RemId, number> = {};
    let dueCardsInScope: CardPriorityInfo[] = [];

    const allIncRems = (await plugin.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) || [];

    if (allIncRems.length === 0) {
      console.warn('QUEUE ENTER: Incremental Rem cache is empty! IncRem calculations will be skipped.');
      await plugin.storage.setSession('skipIncRemHistorySave', true);
    } else {
      await plugin.storage.setSession('skipIncRemHistorySave', false);
    }

    const dueIncRemsInKB = allIncRems?.filter(rem => Date.now() >= rem.nextRepDate) || [];
    let dueIncRemsInScope: IncrementalRem[] = [];
    let incRemDocPercentiles: Record<RemId, number> = {};
    let overdueCardsInKB: CardPriorityInfo[] = [];
    let overdueCardsInScope: CardPriorityInfo[] = [];

    if (!scopeForItemSelection) {
      // No document scope to wait for (the global queue): prime straight away.
      void primeQueuePrefetch(plugin, subQueueId);
    }

    if (scopeForItemSelection) {
      console.log('QUEUE ENTER: Setting up scopes...');

      const startTime = Date.now();
      const itemSelectionScope = await buildComprehensiveScope(plugin, scopeForItemSelection);
      const elapsed = Date.now() - startTime;

      const scopeType = isPriorityReviewDoc ? 'Priority Review Doc' : 'Regular document comprehensive';
      console.log(`QUEUE ENTER: ${scopeType} scope: ${itemSelectionScope.size} items (${elapsed}ms)`);

      await plugin.storage.setSession(currentScopeRemIdsKey, Array.from(itemSelectionScope));
      // The IncRem prefetch needs only the scope, so it starts now rather than
      // after the priority and shield calculations below. Fire-and-forget: the
      // GetNextCard callback answers from module state once it lands, and yields
      // a flashcard turn if asked before.
      void primeQueuePrefetch(plugin, subQueueId);

      let priorityCalcScope: Set<RemId> = new Set<RemId>();
      // Tree-walked scopes don't consult the caches, so they start out complete;
      // only the materialised full-KB branch below can be born truncated.
      let scopeCompleteness = { incRem: true, card: true, fullKb: false };

      if (isPriorityReviewDoc && scopeForPriorityCalc !== undefined) {
        if (scopeForPriorityCalc === null) {
          // This scope IS the caches — see priorityCalcScopeCompletenessKey. If
          // either is still loading, the id list it produces is permanently
          // missing that item type and a later load cannot repair it, so record
          // which halves are trustworthy alongside the scope itself.
          const [incRemCacheLoaded, cardCacheLoaded] = await Promise.all([
            plugin.storage.getSession<boolean>('inc_rem_cache_fully_loaded'),
            plugin.storage.getSession<boolean>('card_priority_cache_fully_loaded'),
          ]);
          // fullKb records that this scope is a pure function of the two caches,
          // which is what lets QueueExit rebuild it correctly if it was born
          // truncated. Tree-walked scopes cannot be reconstructed that way.
          scopeCompleteness = { incRem: !!incRemCacheLoaded, card: !!cardCacheLoaded, fullKb: true };

          const fullKbIds = [
            ...allCardInfos.map(info => info.remId).filter((id): id is RemId => !!id),
            ...allIncRems.map(rem => rem.remId),
          ];
          priorityCalcScope = new Set<RemId>(fullKbIds);
          console.log(`QUEUE ENTER: Priority Review Doc using FULL KB for priority calculations (${priorityCalcScope.size} rems).`);
          if (!scopeCompleteness.incRem || !scopeCompleteness.card) {
            console.warn(
              '[QueueEnter] FULL KB priority scope built from an INCOMPLETE cache ' +
                `(incRem loaded: ${scopeCompleteness.incRem}, card loaded: ${scopeCompleteness.card}). ` +
                'QueueExit will rebuild it from the finished caches before saving shield history.'
            );
          }
        } else {
          priorityCalcScope = await buildComprehensiveScope(plugin, scopeForPriorityCalc);
        }
      } else {
        priorityCalcScope = itemSelectionScope || new Set<RemId>();
      }

      if (priorityCalcScope.size > 0) {

        await plugin.storage.setSession(priorityCalcScopeRemIdsKey, Array.from(priorityCalcScope));
        await plugin.storage.setSession(priorityCalcScopeCompletenessKey, scopeCompleteness);

        if (!(await shouldUseLightMode(plugin))) {
          console.log('QUEUE ENTER: Full mode. Calculating session cache...');

          const startOfToday = dayjs().startOf('day').valueOf();

          const docCardInfos = allCardInfos.filter(info => priorityCalcScope.has(info.remId));
          // Per-card universe: each rem's doc-scope percentile is the mean rank
          // of its cards within the scoped per-card population (matches the
          // Weighted Shield and the kbPercentile in the global cache).
          docPercentiles = calculateCardRemPercentilesFromCards(docCardInfos);
          dueCardsInScope = dueCardsInKB.filter(info => priorityCalcScope.has(info.remId));

          const scopedIncRems = allIncRems.filter(rem => priorityCalcScope.has(rem.remId));
          incRemDocPercentiles = calculateAllPercentiles(scopedIncRems as any);
          dueIncRemsInScope = dueIncRemsInKB.filter(rem => priorityCalcScope.has(rem.remId));

          // Pre-filter overdue card lists for the shield (start-of-today criterion)
          overdueCardsInKB = allCardInfos.filter(info => (info.dueCardsOverdue ?? 0) > 0);
          overdueCardsInScope = overdueCardsInKB.filter(info => priorityCalcScope.has(info.remId));

          console.log(`QUEUE ENTER: Priority calculations complete:`);
          console.log(`  - Cards in priority scope: ${docCardInfos.length}`);
          console.log(`  - Due cards in priority scope: ${dueCardsInScope.length}`);
          console.log(`  - Overdue cards in KB (start-of-today): ${overdueCardsInKB.length}`);
          console.log(`  - Overdue cards in scope (start-of-today): ${overdueCardsInScope.length}`);
          console.log(`  - IncRems in priority scope: ${scopedIncRems.length}`);
          console.log(`  - Due IncRems in priority scope: ${dueIncRemsInScope.length}`);

        } else {
          console.log('QUEUE ENTER: Light mode. Skipping session cache calculation.');
        }
      }

    }

    const sessionCache: QueueSessionCache = {
      docPercentiles,
      dueCardsInScope,
      dueCardsInKB,
      overdueCardsInKB,
      overdueCardsInScope,
      dueIncRemsInScope,
      dueIncRemsInKB,
      incRemDocPercentiles,
    };

    // Pre-compute Weighted Shield values if the setting is enabled
    const displayWeighted = await getIESetting(plugin, displayWeightedShieldId);
    if (displayWeighted && !(await shouldUseLightMode(plugin))) {
      const allIncRems_ws = (await plugin.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) || [];
      const seenRemIds_ws = (await plugin.storage.getSession<string[]>(seenRemInSessionKey)) || [];
      const seenCardIds_ws = (await plugin.storage.getSession<string[]>(seenCardInSessionKey)) || [];
      const storedScopeIds = (await plugin.storage.getSession<RemId[]>(priorityCalcScopeRemIdsKey)) || [];

      // Card KB weighted shield — per-CARD bucketing (not per-rem-with-cards).
      // Expand each CardPriorityInfo into one item per card so the percentile
      // ranks are over the actual card population, matching the Card Priority
      // × Memory Analytics tab.
      const seenCardIdsSet = new Set(seenCardIds_ws);
      const nowMs_ws = Date.now();
      const perCardDue = (item: {
        remId: string;
        nextRepetitionTime?: number | null;
        paused?: boolean;
      }) =>
        isPerCardDue(item, nowMs_ws) && !seenCardIdsSet.has(item.remId);

      if (allCardInfos.length > 0) {
        const allCardItems = expandCardInfosToCards(allCardInfos);
        sessionCache.weightedShieldCardKB = calculateWeightedShield(allCardItems, perCardDue);
      }

      // Card Doc weighted shield
      if (dueCardsInScope.length > 0 && storedScopeIds.length > 0) {
        const scopeSet = new Set(storedScopeIds);
        const docCardItems = expandCardInfosToCards(
          allCardInfos.filter((info) => scopeSet.has(info.remId))
        );
        if (docCardItems.length > 0) {
          sessionCache.weightedShieldCardDoc = calculateWeightedShield(docCardItems, perCardDue);
        }
      }

      // IncRem KB weighted shield
      if (allIncRems_ws.length > 0) {
        sessionCache.weightedShieldIncRemKB = calculateWeightedShield(
          allIncRems_ws,
          (rem) => Date.now() >= rem.nextRepDate && !seenRemIds_ws.includes(rem.remId)
        );
      }

      // IncRem Doc weighted shield
      if (dueIncRemsInScope.length > 0 && storedScopeIds.length > 0) {
        const scopeSet = new Set(storedScopeIds);
        const docIncRemItems = allIncRems_ws.filter(rem => scopeSet.has(rem.remId));
        if (docIncRemItems.length > 0) {
          sessionCache.weightedShieldIncRemDoc = calculateWeightedShield(
            docIncRemItems,
            (rem) => Date.now() >= rem.nextRepDate && !seenRemIds_ws.includes(rem.remId)
          );
        }
      }

      console.log(`QUEUE ENTER: Weighted shields computed - CardKB: ${sessionCache.weightedShieldCardKB}, CardDoc: ${sessionCache.weightedShieldCardDoc}, IncRemKB: ${sessionCache.weightedShieldIncRemKB}, IncRemDoc: ${sessionCache.weightedShieldIncRemDoc}`);
    }

    await plugin.storage.setSession(queueSessionCacheKey, sessionCache);
    console.log('QUEUE ENTER: Pre-calculation complete. Session cache has been saved.');

    // The live shield excludes cooling Rems from a scan kept in session storage,
    // which a restart empties. If nothing has scanned yet in this RemNote run —
    // a queue opened before the startup scan finished — run it now, in the
    // background: the live shield watches that data and corrects itself when it
    // lands. No-op once any scan has published, in Light Mode, or while the card
    // cache is still loading.
    void ensureShieldCoolingScanned(plugin, 'queue entry');

    // The mode in effect, not the setting: with the setting on Full and Light Mode
    // coming from the phone or browser rule, a document queue's counter showed "+ 0".
    const performanceMode = await getEffectivePerformanceMode(plugin);
    const dueIncRemCount = await calculateDueIncRemCount(
      plugin,
      allIncRems,
      sessionCache,
      isPriorityReviewDoc,
      scopeForItemSelection,
      performanceMode
    );

    registerQueueCounter(plugin, dueIncRemCount);
  });
}

// Shared Set for coordinating between QueueCompleteCard and GlobalRemChanged listeners
// to avoid duplicate processing
const recentlyProcessedCards = new Set<string>();

/**
 * Record one rated card in the Flashcard History sidebar's list for the current KB.
 *
 * Three events feed that list — normal completion, cluster cards and drill cards,
 * the latter two because QueueCompleteCard does not fire for them — and they used
 * to carry three copies of this logic. They now differ only in what they can hand
 * over. Writes go through the shard helpers, which cap the entry count, truncate
 * the preview text and enforce a byte budget, so a write can no longer be rejected
 * for exceeding RemNote's per-item ceiling.
 */
async function recordFlashcardHistory(
  plugin: ReactRNPlugin,
  args: {
    remId?: RemId;
    cardId: string;
    /** Already-loaded rem, when the caller has one; otherwise it is looked up,
     *  but only if the entry actually needs writing. */
    rem?: PluginRem | null;
    kbId?: string;
    score?: QueueInteractionScore;
    /** Names the caller in the error log. */
    context: string;
  }
): Promise<void> {
  try {
    const kbId = args.kbId ?? (await plugin.kb.getCurrentKnowledgeBaseData())?._id;

    await prependHistoryEntry(plugin, flashcardHistorySpec, kbId, args.cardId, async () => {
      const rem = args.rem ?? (args.remId ? await plugin.rem.findOne(args.remId) : undefined);

      let text = '';
      try {
        const frontRaw = rem?.text ? await safeRemTextToString(plugin, rem.text) : '';
        const backRaw = rem?.backText ? await safeRemTextToString(plugin, rem.backText) : '';
        const front = typeof frontRaw === 'string' && frontRaw !== 'Untitled' ? frontRaw : '';
        const back = typeof backRaw === 'string' && backRaw !== 'Untitled' ? backRaw : '';
        // The limit is on the combined preview. writeHistoryShard applies it again,
        // so this is belt and braces rather than the only guard.
        text = `${front} ${back}`.trim().substring(0, flashcardHistoryTextLimit);
      } catch (error) {
        console.warn('Error parsing Rem text for flashcard history:', error);
        text = '[Complex Media Rem]';
      }

      return {
        remId: args.remId as RemId,
        cardId: args.cardId,
        time: Date.now(),
        kbId,
        text,
        _v: 1,
        score: args.score,
      };
    });
  } catch (error) {
    console.error(`Failed to record flashcard history for ${args.context}:`, error);
  }
}

/**
 * Hooks into card completion events to keep the card priority cache fresh in full-performance mode.
 *
 * @param plugin Plugin instance for card/rem lookups and settings access.
 */
export function registerQueueCompleteCardListener(plugin: ReactRNPlugin) {
  plugin.event.addListener(
    AppEvents.QueueCompleteCard,
    undefined,
    async (data: { cardId: RemId; score?: QueueInteractionScore }) => {
      if (!data || !data.cardId) {
        return;
      }
      // Regular-queue Mastery Drill and Learn New: let a skip reach the bridge before this work.
      await deferDuringNativeDrill();
      await deferDuringLearnNew();

      const card = await plugin.card.findOne(data.cardId);
      const remId = card?.remId;
      const rem = remId ? await plugin.rem.findOne(remId) : null;

      // Resolve score: data.score is optional in the RemNote API and is not always
      // populated. When missing, fall back to the card's latest repetition history
      // entry — the same reliable approach used by the cluster and drill paths.
      let score = data.score;
      if (score === undefined && card?.repetitionHistory && card.repetitionHistory.length > 0) {
        const lastEntry = card.repetitionHistory[card.repetitionHistory.length - 1];
        if (lastEntry?.score !== undefined && lastEntry.score !== QueueInteractionScore.TOO_EARLY) {
          score = lastEntry.score;
        }
      }

      // data.cardId is always the card rated. Do NOT refine it with clusterVisibleCardId:
      // Card Cluster ratings never reach this event (findings/QUEUE_AND_PRACTICE.md; they
      // are read back in lib/cluster_rating_readback), and by the time this runs the
      // widget may already have broadcast the NEXT card, which can be a sibling cloze of
      // the same Rem. That sent ratings, and drill entries, to a card never rated.
      await applyCardRating(plugin, { cardId: data.cardId, remId, rem, score, context: 'entry' });
    }
  );
}

/**
 * What one rating changes on our side, however we learned of it: QueueCompleteCard, or the
 * card's history for a Card Cluster (lib/cluster_rating_readback).
 */
async function applyCardRating(
  plugin: ReactRNPlugin,
  args: {
    cardId: string;
    remId?: RemId;
    rem?: PluginRem | null;
    score?: QueueInteractionScore;
    /** When the rating was made, if it is being applied after the fact. */
    ratedAt?: number;
    /** False once the queue closed: the session's seen list was already saved and reset. */
    queueOpen?: boolean;
    /** False when another path keeps the drill list for this card. */
    updateDrill?: boolean;
    context: string;
  }
): Promise<void> {
  const { cardId, remId, rem, score, ratedAt, queueOpen = true, updateDrill = true, context } = args;

  // Flashcard History: record the completed card for the sidebar widget.
  // This block runs unconditionally (regardless of Light Mode) so the history
  // sidebar always receives entries with a score badge.
  await recordFlashcardHistory(plugin, { remId, cardId, rem, score, context });

  // --- Light Mode gate: priority cache and shield updates only ---
  if (!(await shouldUseLightMode(plugin))) {
    if (remId) {
      recentlyProcessedCards.add(remId);
      setTimeout(() => recentlyProcessedCards.delete(remId), CARD_PROCESSING_DEBOUNCE_MS);

      // console.log('LISTENER: Calling LIGHT updateCardPriorityCache...');
      updateCardPriorityCacheAfterRating(plugin, remId);

      if (queueOpen) {
        // Mark card as seen for this session (used by Shield)
        const seenCards = (await plugin.storage.getSession<string[]>(seenCardInSessionKey)) || [];
        if (!seenCards.includes(remId)) {
          await plugin.storage.setSession(seenCardInSessionKey, [...seenCards, remId]);
        }

        // Keep session cache in sync so Shield updates immediately
        const sessionCache = await plugin.storage.getSession<QueueSessionCache>(queueSessionCacheKey);
        if (sessionCache) {
          const updatedCache: QueueSessionCache = {
            ...sessionCache,
            dueCardsInKB: sessionCache.dueCardsInKB.filter((c) => c.remId !== remId),
            dueCardsInScope: sessionCache.dueCardsInScope.filter((c) => c.remId !== remId),
          };
          await plugin.storage.setSession(queueSessionCacheKey, updatedCache);
        }
      }
    }
  }

  // Mastery Drill: add AGAIN/HARD cards, remove on GOOD+.
  // Runs unconditionally (not gated by Light Mode).
  // Gated by the 'enable-mastery-drill' setting.
  if (updateDrill && score !== undefined && remId) {
    const masteryDrillEnabled = await getIESetting(plugin, enableMasteryDrillId);
    if (masteryDrillEnabled) {
      try {
        const kbData = await plugin.kb.getCurrentKnowledgeBaseData();
        const currentKbId = kbData?._id;
        type FinalDrillItem = FinalDrillEntry;
        const finalDrillIds =
          ((await plugin.storage.getSynced('finalDrillIds')) as FinalDrillItem[]) || [];
        const getCardId = (item: FinalDrillItem) =>
          typeof item === 'string' ? item : item.cardId;

        if (score === QueueInteractionScore.AGAIN || score === QueueInteractionScore.HARD) {
          // Re-adding restarts the cooling of a card that was already in the drill. A card
          // the Priority Cap keeps out (null entry) leaves the drill instead.
          const entry = await buildDrillEntry(plugin, cardId, currentKbId, score, ratedAt);
          const others = finalDrillIds.filter((item) => getCardId(item) !== cardId);
          if (entry || others.length !== finalDrillIds.length) {
            await plugin.storage.setSynced('finalDrillIds', entry ? [...others, entry] : others);
          }
        } else if (score >= QueueInteractionScore.GOOD) {
          const filtered = finalDrillIds.filter((item) => getCardId(item) !== cardId);
          if (filtered.length !== finalDrillIds.length) {
            await plugin.storage.setSynced('finalDrillIds', filtered);
          }
        }
      } catch (error) {
        console.error('Failed to update Mastery Drill list:', error);
      }
    }
  }
}

function registerClusterRatings(plugin: ReactRNPlugin) {
  registerClusterRatingReadback(plugin, async ({ cardId, remId, rem, rating, drillHandledElsewhere, queueOpen }) => {
    await applyCardRating(plugin, {
      cardId,
      remId,
      rem,
      score: rating.score,
      ratedAt: rating.date,
      queueOpen,
      updateDrill: !drillHandledElsewhere,
      context: 'cluster card',
    });
    await recordRatingWithoutEvent(plugin, cardId, rating.score, rating.responseTime ?? 0);
    noteCoolingRating(plugin, cardId, rating.score);
  });
}

/**
 * Registers a debounced handler for the global Rem change stream: ignores updates fired while
 * the user is in the queue or running in Light mode, then auto-assigns priorities (if missing)
 * and refreshes the priority cache for the changed Rem.
 * 
 * Also detects when an Incremental powerup is manually removed and transfers history to dismissed.
 *
 * @param plugin Plugin instance for storage, settings, and Rem lookups.
 */
export function registerGlobalRemChangedListener(
  plugin: ReactRNPlugin,
  opts?: { superLight?: boolean }
) {
  const superLight = !!opts?.superLight;
  // Per-remId debounce timers: prevents cross-rem timer stomping during
  // search/navigation bursts where many different remIds fire in rapid succession.
  const remChangeDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  // Store captured history per remId (captured before debounce to avoid race condition)
  // Key: remId, Value: cloned history array
  const pendingHistoryMap = new Map<string, IncrementalRep[]>();

  // Store captured nextRepDate per remId (for manual date reset detection)
  const pendingNextRepDateMap = new Map<string, number>();

  // The Rems a priority popup flagged as saved by hand ('manual_priority_pending_rems'),
  // mirrored here so the early exit below can tell, without a call, whether the Rem
  // it is leaving has a flag to clear. Re-read only when the list itself changes.
  let manualFlagged = new Set<string>();
  plugin.track(async (rp) => {
    manualFlagged = new Set(
      (await rp.storage.getSession<string[]>('manual_priority_pending_rems')) || []
    );
  });
  const clearManualFlag = async (remId: string) => {
    if (!manualFlagged.has(remId)) return;
    const flagged = (await plugin.storage.getSession<string[]>('manual_priority_pending_rems')) || [];
    if (flagged.includes(remId)) {
      await plugin.storage.setSession(
        'manual_priority_pending_rems',
        flagged.filter((id) => id !== remId)
      );
    }
  };

  plugin.event.addListener(
    AppEvents.GlobalRemChanged,
    undefined,
    async (data) => {
      // Raw event tape for the debug widget's dirty-set probe. Recorded here, at
      // the very top, BEFORE the plugin_operation_active early return and before
      // the debounce below — the probe's question is which remIds this event
      // actually reports for a hand edit (the tagged rem, its property child, or
      // both), and anything filtered downstream would answer a different one.
      //
      // Costs no IPC per event: recordRemChangeEvent pushes to a module-level
      // ring buffer and flushes to session storage on a time throttle, so this
      // hot path (which is known to fire in the thousands) pays an array push.
      //
      // Super Light Mode: nothing below concerns a card being reviewed, and a
      // rating fires this event for the practised document and its decks. With a
      // queue open the listener ends here, before any call to RemNote.
      if (superLight) {
        if (superLightQueueOpen) return;
      } else {
        recordRemChangeEvent(plugin, data.remId);
      }

      // The IncRem store's dirty set (lib/incremental_rem/persistence.ts): the next
      // startup re-reads this IncRem instead of serving it from the stored copy.
      // Above the suppression return, so batch jobs' writes are recorded too. Free:
      // a Set lookup and a Set add. Before the first load (undefined) every id is
      // marked, which is harmless — the next load only looks at tagged Rems.
      if (isKnownIncRemId(data.remId) !== false) markIncRemDirty(plugin, data.remId);

      // Still exactly one session read; the value may be `true` (a short batch
      // that clears itself in a finally) or a deadline written by a long or
      // interruptible job. See lib/operation_suppression.ts for why a job that
      // can be killed mid-flight must not leave a bare `true` behind.
      const isBatchActive = await isOperationSuppressed(plugin);
      if (isBatchActive) {
        return;
      }

      const existingTimer = remChangeDebounceTimers.get(data.remId);
      if (existingTimer) clearTimeout(existingTimer);

      const rem = await plugin.rem.findOne(data.remId);
      if (!rem) return;

      // A hand edit of an IncRem's visible Priority or Next Rep Date row changes the
      // property CHILD, leaving the IncRem's own updatedAt untouched: mark the parent.
      if (rem.parent && isKnownIncRemId(rem.parent)) markIncRemDirty(plugin, rem.parent);

      // IMPORTANT: Capture history NOW, before debounce
      //
      // History capture strategy: We prioritize the session cache (allIncrementalRemKey)
      // because when removePowerup() is called, the GlobalRemChanged event fires AFTER
      // the powerup and all its slots are already deleted. Reading from the rem's powerup
      // slots would fail in that case. The session cache still holds the old data.
      //
      // We fall back to direct rem read for cases where the session cache hasn't been
      // populated yet (e.g., Light Mode or before first queue entry).
      let capturedHistory: IncrementalRep[] | null = null;

      // Primary: read from session cache (immune to powerup removal timing).
      //
      // Gated on the known-IncRem index, because this listener fires for EVERY
      // rem edit in the knowledge base — thousands of times a session — and this
      // read pulls the entire cache (7.99MB measured) across the bridge just to
      // pluck one entry out of it. It sits above the debounce and above the
      // recentlyProcessedCards guard further down, so nothing else was sparing
      // it. On a KB where a small fraction of rems are incremental, skipping it
      // for the rest removes almost all of that traffic.
      //
      // `isKnownIncRemId` returns undefined in realms that never ran a full
      // cache load, in which case we read as before. A `false` means the rem was
      // not incremental as of the last load: the lookup below would have missed
      // anyway, so skipping is behaviour-preserving — and the direct-rem
      // fallback immediately after still covers a rem that became incremental
      // since (which, being new, has no history in the cache to recover either).
      const knownIncremental = isKnownIncRemId(data.remId);
      // Super Light Mode has no cache: the Rems remembered in this session stand in
      // for it (see superLightRecentIncRems).
      const allIncRems =
        superLight || knownIncremental === false
          ? []
          : (await plugin.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) || [];
      const cachedIncRem = superLight
        ? superLightRecentIncRems.get(data.remId)
        : allIncRems.find(r => r.remId === data.remId);

      if (cachedIncRem && cachedIncRem.history && cachedIncRem.history.length > 0) {
        capturedHistory = [...cachedIncRem.history];
      }

      // Fallback: read directly from rem (works when powerup is still present)
      const currentIncRem = !capturedHistory ? await getIncrementalRemFromRem(plugin, rem) : null;

      if (!capturedHistory && currentIncRem && currentIncRem.history && currentIncRem.history.length > 0) {
        capturedHistory = [...currentIncRem.history];
      }

      // Light and Super Light Mode: not an Incremental Rem, none cached or remembered,
      // and no earlier change to it waiting below (a tag just removed arrives here
      // looking exactly like this, hence the last two checks). Everything past this
      // point either concerns an Incremental Rem or keeps the card-priority cache,
      // which these modes do not have, so an ordinary edit ends after the three reads
      // above. In Light Mode it used to go on through the debounce: seven more calls
      // per edited Rem, to conclude nothing.
      if (
        (superLight || lightModeIfKnown() === true) &&
        !cachedIncRem &&
        !currentIncRem &&
        !existingTimer &&
        !pendingHistoryMap.has(data.remId)
      ) {
        void clearManualFlag(data.remId).catch(() => {});
        return;
      }

      if (capturedHistory && capturedHistory.length > 0) {
        pendingHistoryMap.set(data.remId, capturedHistory);
      }

      // Also capture nextRepDate for manual date reset detection
      // (only relevant when powerup is still present, so direct rem read is fine)
      //
      // IMPORTANT: normalize to start-of-day. The cached nextRepDate may be a raw
      // epoch (Date.now() + interval * 86400000) with sub-day precision, while
      // getIncrementalRemFromRem resolves the Daily Document reference via
      // dayjs('YYYY-MM-DD') → midnight-aligned timestamp. Without normalizing,
      // the same calendar day produces different millisecond values → false-positive
      // "manual date reset" on every GlobalRemChanged (e.g. when creating a cloze).
      if (!currentIncRem && !capturedHistory) {
        // Skip nextRepDate capture — powerup is gone, this was a removal event
      } else {
        const incRemForDate = currentIncRem || (cachedIncRem as any);
        if (incRemForDate && incRemForDate.nextRepDate) {
          if (!pendingNextRepDateMap.has(data.remId)) {
            pendingNextRepDateMap.set(data.remId, dayjs(incRemForDate.nextRepDate).startOf('day').valueOf());
          }
        }
      }

      const debounceTimer = setTimeout(async () => {
        remChangeDebounceTimers.delete(data.remId);
        // Re-check suppression flag — the event may have been enqueued
        // before the flag was set, but fires inside a batch operation.
        const isBatchActiveNow = await isOperationSuppressed(plugin);
        if (isBatchActiveNow) {
          pendingHistoryMap.delete(data.remId);
          pendingNextRepDateMap.delete(data.remId);
          return;
        }

        const rem = await plugin.rem.findOne(data.remId);
        if (!rem) {
          pendingHistoryMap.delete(data.remId);
          pendingNextRepDateMap.delete(data.remId);
          return;
        }

        // Check for powerup removal detection
        const hasIncremental = await rem.hasPowerup(powerupCode);
        const hasDismissed = await rem.hasPowerup(dismissedPowerupCode);

        // Use the pre-captured history for THIS remId
        const pendingHistory = pendingHistoryMap.get(data.remId);
        const hadHistoryPreCaptured = pendingHistory && pendingHistory.length > 0;

        if (!hasIncremental && !hasDismissed && hadHistoryPreCaptured) {
          // Powerup was manually removed! Transfer to dismissed
          await transferToDismissed(plugin, rem, pendingHistory!);
        }

        // === MANUAL DATE RESET DETECTION ===
        // Only check if still an incremental rem (powerup not removed)
        if (hasIncremental && !hasDismissed) {
          const oldNextRepDate = pendingNextRepDateMap.get(data.remId);

          if (oldNextRepDate !== undefined) {
            // Get the CURRENT nextRepDate from the rem itself
            const currentIncRem = await getIncrementalRemFromRem(plugin, rem);

            const currentDay = currentIncRem
              ? dayjs(currentIncRem.nextRepDate).startOf('day').valueOf()
              : undefined;
            if (currentIncRem && currentDay !== oldNextRepDate) {
              // Every plugin write of the date (updateSRSDataForRem) stamps the
              // same date as nextRepMs on the newest history entry; editing the
              // date chip by hand changes only the reference. So a stamp on the
              // current day means the plugin moved it. Unlike the session flag
              // below, this does not depend on a 3s timer outlasting the
              // debounce — under load the debounce ran after the flag had
              // cleared and logged the plugin's own write as a manual reset.
              const history = currentIncRem.history || [];
              const lastStamp = history[history.length - 1]?.nextRepMs;
              const pluginWroteThisDate =
                typeof lastStamp === 'number' && dayjs(lastStamp).startOf('day').valueOf() === currentDay;

              // Check if this change was made by the plugin using a session flag
              const pluginIsUpdating =
                pluginWroteThisDate || (await plugin.storage.getSession<boolean>('plugin_updating_srs_data'));

              if (!pluginIsUpdating) {
                // Date was changed manually! Add manualDateReset event
                console.log('[GlobalRemChanged] Manual date reset detected:', {
                  remId: data.remId,
                  oldDate: new Date(oldNextRepDate).toLocaleDateString(),
                  newDate: new Date(currentIncRem.nextRepDate).toLocaleDateString()
                });

                // Calculate the new interval in days
                const intervalDays = Math.round((currentIncRem.nextRepDate - Date.now()) / (1000 * 60 * 60 * 24));

                // Add manualDateReset event to history. Stamp nextRepMs with the user's
                // new date so the read-time fallback stays in sync if they ever edit the
                // chip to a date whose daily doc doesn't round-trip its 'Date' property.
                const newHistoryEntry: IncrementalRep = {
                  date: Date.now(),
                  scheduled: oldNextRepDate,
                  interval: Math.max(0, intervalDays),
                  eventType: 'manualDateReset' as const,
                  nextRepMs: currentIncRem.nextRepDate,
                };

                const updatedHistory: IncrementalRep[] = [
                  ...(currentIncRem.history || []),
                  newHistoryEntry,
                ];

                // IMPORTANT: Set the suppression flag BEFORE writing the history property.
                // Writing repHistorySlotCode fires a new GlobalRemChanged for this same rem.
                // Without this flag, that new event passes all guards and triggers another
                // "manual date reset" detection → infinite loop.
                // We use the same flag + delayed-clear pattern as updateSRSDataForRem so that
                // the existing guard at line ~571 suppresses the follow-up event.
                await plugin.storage.setSession('plugin_updating_srs_data', true);

                // Update just the history slot (date already changed by user)
                await rem.setPowerupProperty(powerupCode, repHistorySlotCode, [JSON.stringify(updatedHistory)]);
                console.log('[GlobalRemChanged] Added manualDateReset event to history');

                // Update the in-memory IncRem cache so any subsequent event pre-captures
                // the correct (new) history/date and doesn't see stale baseline values.
                const { updateIncrementalRemCache } = await import('../lib/incremental_rem/cache');
                await updateIncrementalRemCache(plugin, { ...currentIncRem, history: updatedHistory });

                // Clear suppression flag after a delay longer than the debounce window (1000ms)
                // so it stays active for any follow-up GlobalRemChanged from the property write.
                setTimeout(async () => {
                  await plugin.storage.setSession('plugin_updating_srs_data', false);
                }, 3000);
              }
            }
          }
        }

        // Clear pending state for this rem
        pendingHistoryMap.delete(data.remId);
        pendingNextRepDateMap.delete(data.remId);

        if (superLight) {
          // The rest keeps the card-priority cache, which this mode does not have.
          // Remember the Rem as it is now, for the next change to it.
          if (hasIncremental && !hasDismissed) {
            rememberSuperLightIncRem(await getIncrementalRemFromRem(plugin, rem));
          } else {
            superLightRecentIncRems.delete(data.remId);
          }
          // The priority popups flag a save made by hand; used up here as below.
          const flagged = (await plugin.storage.getSession<string[]>('manual_priority_pending_rems')) || [];
          if (flagged.includes(data.remId)) {
            await plugin.storage.setSession(
              'manual_priority_pending_rems',
              flagged.filter((id) => id !== data.remId)
            );
          }
          return;
        }

        // Original logic continues below
        const inQueue = !!(await plugin.storage.getSession(currentSubQueueIdKey));

        const manualPendingRems = await plugin.storage.getSession<string[]>('manual_priority_pending_rems') || [];
        const isManualUpdate = manualPendingRems.includes(data.remId);

        if (inQueue && !isManualUpdate) {
          // Special case: if an IncRem just gained a direct card while in queue,
          // apply the IncRem's priority as 'incremental' cardPriority immediately.
          // We skip the full autoAssignCardPriority (inheritance walk + cache update)
          // to avoid disrupting the running session; the tag write alone is enough
          // for the next cache rebuild to pick up the correct value.
          // Only handles cards on the IncRem itself — cards on descendants are covered
          // by handleCardPriorityInheritance when Dismiss is clicked.
          if (hasIncremental) {
            try {
              const cards = await rem.getCards();
              if (cards && cards.length > 0) {
                const existingSource = await rem.getPowerupProperty('cardPriority', 'prioritySource');
                const sourceStr = typeof existingSource === 'string' ? existingSource.toLowerCase() : null;
                if (!sourceStr || sourceStr === 'default' || sourceStr === 'inherited') {
                  const incRemForPriority = cachedIncRem || await getIncrementalRemFromRem(plugin, rem);
                  if (incRemForPriority) {
                    console.log('[GlobalRemChanged] In-queue card creation on IncRem, applying cardPriority:', data.remId);
                    await setCardPriority(plugin, rem, incRemForPriority.priority, 'incremental', false, {
                      event: 'incremental',
                    });
                  }
                }
              }
            } catch (err) {
              console.error('[GlobalRemChanged] In-queue cardPriority assignment failed:', err);
            }
          }
          return;
        }

        if (isManualUpdate) {
          // console.log('LISTENER: Processing manual priority update (Queue Override).');
          // Consume the flag for this specific RemId only!
          await plugin.storage.setSession(
            'manual_priority_pending_rems',
            manualPendingRems.filter(id => id !== data.remId)
          );
        }

        if (await shouldUseLightMode(plugin)) {
          // console.log('LISTENER: (Debounced) GlobalRemChanged fired, but skipping (Light Mode).');
          return;
        }

        if (recentlyProcessedCards.has(data.remId)) {
          // console.log('LISTENER: Skipping - recently processed by QueueCompleteCard');
          return;
        }

        const cards = await rem.getCards();
        let targetPriority: number | null = null;
        let targetSource: PrioritySource | null = null;

        if (cards && cards.length > 0) {
          const existingPriority = await getCardPriority(plugin, rem);
          if (!existingPriority || existingPriority.source === 'default' || existingPriority.source === 'inherited') {
            await autoAssignCardPriority(plugin, rem);
          }
          const finalPriority = await getCardPriority(plugin, rem);
          if (finalPriority) {
            targetPriority = finalPriority.priority;
            targetSource = finalPriority.source;
          }
        }

        // Compare against existing cache to prevent useless UI rebuilds and overwrites.
        //
        // Skip entirely if this rem has no cards and no existing cache entry:
        // these are non-card rems (opened documents, search results, etc.) that fire
        // GlobalRemChanged constantly but have nothing to update in the priority cache.
        // Without this guard, `!cachedEntry` was unconditionally true for them, causing
        // thousands of false "property drift" logs and updateCardPriorityCache calls.
        if (targetPriority === null && targetSource === null) {
          // No cards on this rem — nothing to track in the card priority cache.
          return;
        }

        // A shared copy, not a read per event: each full read costs ~0.3 s of
        // main-thread time, and a bulk edit fires this for hundreds of Rems.
        const cachedEntry = (await readCardPriorityByRem(plugin)).get(data.remId);

        if (
          !cachedEntry ||
          cachedEntry.priority !== targetPriority ||
          cachedEntry.source !== targetSource
        ) {
          console.log(`[GlobalRemChanged] Detected true property drift for ${data.remId}. Triggering update.`);
          await updateCardPriorityCache(plugin, data.remId, false, undefined, { reason: 'rem-changed' });
        }

      }, REM_CHANGE_DEBOUNCE_MS);
      // Cleared again here, not only at the top: two events for the same rem
      // can both pass the top clear before either sets its timer (the
      // pre-capture above awaits in between), leaving two timers and a
      // duplicated detection. The later event's timer is the one that stays.
      const racingTimer = remChangeDebounceTimers.get(data.remId);
      if (racingTimer) clearTimeout(racingTimer);
      remChangeDebounceTimers.set(data.remId, debounceTimer);
    }
  );
}

export function registerGlobalOpenRemListener(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.GlobalOpenRem, undefined, async (message) => {
    const currentRemId = message.remId as RemId;
    if (!currentRemId) return;

    // If a practice session is active and the user navigated away, finalize it.
    if (hasActiveSession()) {
      await saveCurrentSession(plugin, 'GlobalOpenRem Navigation');
    }

    const kbData = await plugin.kb.getCurrentKnowledgeBaseData();
    const currentKbId = kbData._id;

    const currentRemData = await readHistoryShard(plugin, remHistorySpec, currentKbId);
    if (currentRemData[0]?.remId === currentRemId) return;

    const rem = await plugin.rem.findOne(currentRemId);

    let text = '';
    try {
      const frontRaw = rem?.text ? await safeRemTextToString(plugin, rem.text) : '';
      const backRaw = rem?.backText ? await safeRemTextToString(plugin, rem.backText) : '';
      const front = typeof frontRaw === 'string' && frontRaw !== 'Untitled' ? frontRaw : '';
      const back = typeof backRaw === 'string' && backRaw !== 'Untitled' ? backRaw : '';
      // Capped to match the widget's own backfill: this writer had no limit at
      // all, so visiting a Rem with a long body stored the whole thing.
      text = `${front} ${back}`.trim().substring(0, remHistoryTextLimit);
    } catch (error) {
      console.warn('Error parsing Rem text for visited history:', error);
    }

    // The same rem can be revisited, so this list does not dedupe by remId the way
    // the flashcard list dedupes by cardId — each visit is its own entry.
    await writeHistoryShard(plugin, remHistorySpec, currentKbId, [
      {
        remId: currentRemId,
        time: Date.now(),
        kbId: currentKbId,
        text,
        _v: 1,
      },
      ...currentRemData,
    ]);
  });
}

/**
 * Handles Mastery Drill add/remove for cards that are presented inside the drill popup
 * but whose ratings produce no QueueCompleteCard event (cluster cards) and whose
 * clusterVisibleCardId signal is unavailable (card_info_bar is not mounted there).
 *
 * Strategy: on each QueueLoadCard (next card loaded → previous card was just rated) and on
 * QueueExit (last card in drill), check the previous card's latest repetition history entry.
 * If the entry's date is ≥ the time that card was loaded (i.e., it happened during this
 * drill presentation), update finalDrillIds accordingly.
 *
 * Gated on finalDrillActive so this only runs inside the mastery drill, not the regular queue.
 *
 * KNOWN LIMITATION — cluster siblings barely reach the drill at all.
 * prevDrillCardId comes from QueueLoadCard, which inside a cluster reports the ANCHOR and never
 * advances to the visible sibling (measured 2026-09-05: across a 4-sibling table cluster,
 * RemNote's own `queueController.currentCard.cardId` stayed pinned to the anchor while the
 * cluster component's `state.currentCompoundCardIdToTest` advanced each time). The observed
 * end-to-end behaviour, in a document sub-queue:
 *   • rate the first sibling Good and later siblings Again/Hard → nothing is added to the drill;
 *   • rate the first sibling and others Again/Hard → only the first sibling is added.
 * So this listener effectively tracks the anchor of a cluster and nothing else.
 * lib/cluster_rating_readback sights every sibling through RevealAnswer (since Nov 24 2026),
 * so it covers the siblings this listener misses.
 *
 * Left unfixed deliberately: clusters are a rare shape in a drill-eligible set, and the failure
 * mode is an under-populated drill, never a wrong rating or lost history. The matching gap on the
 * action side (Remove from Drill etc. hitting the anchor) is documented in widgets/mastery_drill.tsx.
 */
function registerDrillCardRatingListener(plugin: ReactRNPlugin) {
  let prevDrillCardId: string | undefined;
  let prevDrillCardLoadTime: number | undefined;

  const processPreviousCard = async () => {
    if (!prevDrillCardId || !prevDrillCardLoadTime) return;

    const isFinalDrillActive = await plugin.storage.getSession<boolean>('finalDrillActive');
    if (!isFinalDrillActive) return;

    const masteryDrillEnabled = await getIESetting(plugin, enableMasteryDrillId);
    if (!masteryDrillEnabled) return;

    const card = await plugin.card.findOne(prevDrillCardId);
    const history = card?.repetitionHistory;
    if (!history || history.length === 0) return;

    const lastEntry = history[history.length - 1];
    if (!lastEntry?.date || lastEntry.date < prevDrillCardLoadTime) return;
    if (lastEntry.score === QueueInteractionScore.TOO_EARLY) return;

    const score = lastEntry.score;
    const cardId = prevDrillCardId;
    const kbData = await plugin.kb.getCurrentKnowledgeBaseData();
    const currentKbId = kbData?._id;

    type FinalDrillItem = FinalDrillEntry;
    const finalDrillIds =
      ((await plugin.storage.getSynced('finalDrillIds')) as FinalDrillItem[]) || [];
    const getCardId = (item: FinalDrillItem) =>
      typeof item === 'string' ? item : item.cardId;

    if (score === QueueInteractionScore.AGAIN || score === QueueInteractionScore.HARD) {
      // A card already in the drill restarts its cooling: its answer was just revealed, so the
      // delay must run again from now rather than from when it first entered the drill.
      // A card the Priority Cap keeps out (null entry) leaves the drill instead.
      const entry = await buildDrillEntry(plugin, cardId, currentKbId, score);
      const others = finalDrillIds.filter((item) => getCardId(item) !== cardId);
      if (entry || others.length !== finalDrillIds.length) {
        await plugin.storage.setSynced('finalDrillIds', entry ? [...others, entry] : others);
      }
    } else if (score >= QueueInteractionScore.GOOD) {
      const filtered = finalDrillIds.filter((item) => getCardId(item) !== cardId);
      if (filtered.length !== finalDrillIds.length) {
        await plugin.storage.setSynced('finalDrillIds', filtered);
      }
    }

    // Flashcard History: record drill card rating (QueueCompleteCard doesn't fire in the drill popup)
    await recordFlashcardHistory(plugin, {
      remId: card?.remId,
      cardId,
      kbId: currentKbId,
      score,
      context: 'drill card',
    });
  };

  plugin.event.addListener(AppEvents.QueueLoadCard, undefined, async (data: any) => {
    await processPreviousCard();
    prevDrillCardId = data?.cardId;
    prevDrillCardLoadTime = data?.cardId ? Date.now() : undefined;
  });

  plugin.event.addListener(AppEvents.QueueExit, undefined, async () => {
    await processPreviousCard();
    prevDrillCardId = undefined;
    prevDrillCardLoadTime = undefined;
  });
}

export function registerEventListeners(
  plugin: ReactRNPlugin,
  resetSessionItemCounter: ResetSessionItemCounter,
  opts?: { superLight?: boolean }
) {
  // First, so the turn is bumped before any other queue listener awaits.
  registerQueueTurnTracking(plugin);

  if (opts?.superLight) {
    // Super Light Mode (lib/super_light.ts): the queue is flashcards only, with no
    // cache behind it. Left out: the full QueueEnter/QueueExit work, cooling in
    // queues (off in Light Mode already), the IncRem "Next" dashboard refocus and
    // the tag-subtree stylesheet, which reads every descendant of the open panes.
    registerSuperLightQueueListeners(plugin);
    registerURLChangeListener(plugin);
    // Per-card records: Flashcard History, the Mastery Drill list, the session.
    registerQueueCompleteCardListener(plugin);
    registerClusterRatings(plugin);
    registerQueueSessionTracking(plugin);
    registerDrillCardRatingListener(plugin);
    registerNativeDrillListeners(plugin);
    registerRecognitionFirst(plugin);
    // Editor side.
    registerGlobalRemChangedListener(plugin, { superLight: true });
    registerSuperLightFocusCapture(plugin);
    registerGlobalOpenRemListener(plugin);
    registerHoveredReferenceTracking(plugin);
    return;
  }

  registerQueueExitListener(plugin, resetSessionItemCounter);
  registerQueueEnterListener(plugin, resetSessionItemCounter);
  registerURLChangeListener(plugin);
  registerQueueCompleteCardListener(plugin);
  registerClusterRatings(plugin);
  registerGlobalRemChangedListener(plugin);
  registerGlobalOpenRemListener(plugin);
  registerQueueSessionTracking(plugin);
  registerDrillCardRatingListener(plugin);
  registerNativeDrillListeners(plugin);
  registerQueueCoolingListeners(plugin);
  registerRecognitionFirst(plugin);

  registerHoveredReferenceTracking(plugin);
  registerQueueDashboardRefocusListener(plugin);
  registerTagSubtreeCSSListeners(plugin);
}

/**
 * Restores the Practiced Queues dashboard after the user advances past an
 * IncRem. The IncRem "Next" paths (lib/incremental_rem) drop a short-lived flag
 * just before they advance the queue; we consume it here, in the plugin's
 * persistent context, once the next card has loaded — because the widget that
 * pressed Next has been torn down by then and its own window call would hang.
 * Gated by the "Auto focus Queue Dashboard" setting.
 *
 * Queue entry does NOT come through here: it has to open the sidebar from the
 * QueueEnter handler itself, since the first card loads before that handler
 * finishes and there is no later card load to hang the open off. See the note
 * in lib/queue_session.ts.
 *
 * The open itself, its retry and its wedge watchdog all live in
 * lib/queue_dashboard. Filter the console with [QDASH] to trace this.
 */
function registerQueueDashboardRefocusListener(plugin: ReactRNPlugin) {
  const STALE_MS = 5000;

  plugin.event.addListener(AppEvents.QueueLoadCard, undefined, async () => {
    const pending = await plugin.storage.getSession<{ at: number; source: string } | number>(
      pendingQueueDashboardRefocusKey
    );
    if (!pending) return;
    // Always clear, even if stale/disabled, so it can't fire on a later card.
    await plugin.storage.setSession(pendingQueueDashboardRefocusKey, undefined);

    const requestedAt = typeof pending === 'number' ? pending : pending.at;
    const source = typeof pending === 'number' ? 'unknown' : pending.source;
    if (!requestedAt || Date.now() - requestedAt > STALE_MS) return;

    const autoFocus = await getIESetting(plugin, autoFocusQueueDashboardId);
    if (!autoFocus) return;

    openQueueDashboard(plugin, source);
  });
}

/**
 * Tracks which reference is currently hovered in the editor/queue.
 *
 * `MouseOverLink` fires repeatedly while the cursor sits on a link, so we keep
 * this handler cheap: just record the target rem id + coords synchronously. The
 * expensive classification (is this a PDF/HTML source?) is deferred to whoever
 * consumes the hovered target via `getHoveredReference()`.
 */
let hoveredReference: { remId: RemId; clientX: number; clientY: number } | null = null;

export function getHoveredReference() {
  return hoveredReference;
}

function registerHoveredReferenceTracking(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.MouseOverLink, undefined, (e: any) => {
    if (e?.remId) {
      hoveredReference = { remId: e.remId, clientX: e.clientX, clientY: e.clientY };
    }
  });
  plugin.event.addListener(AppEvents.MouseOutLink, undefined, (e: any) => {
    // Only clear if we're leaving the link we currently have stored, to avoid a
    // stale out-event wiping a fresher hover.
    if (!e?.remId || hoveredReference?.remId === e.remId) {
      hoveredReference = null;
    }
  });

  // Auto-close the floating Source window when the queue advances to a new card,
  // so a previous card's source never lingers (stale) over the new one.
  plugin.event.addListener(AppEvents.QueueLoadCard, undefined, async () => {
    const activeId = await plugin.storage.getSession<string>(sourceFloatingActiveIdKey);
    if (!activeId) return;
    await plugin.storage.setSession(sourceFloatingActiveIdKey, undefined);
    try {
      await plugin.window.closeFloatingWidget(activeId);
    } catch {
      /* already closed */
    }
  });
}
