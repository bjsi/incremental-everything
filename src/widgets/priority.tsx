import {
  renderWidget,
  usePlugin,
  useRunAsync,
  useTrackerPlugin,
  PluginRem,
  RemId,
} from '@remnote/plugin-sdk';
import { withHoverTips } from '../components/HoverTipLayer';
import { shouldUseLightMode } from '../lib/mobileUtils';
import { getPowerupSlotByCodeSafe } from '../lib/powerup_slot_compat';
import React, { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import { getIncrementalRemFromRem, initIncrementalRem, IncrementalRem } from '../lib/incremental_rem';
import { scanBatchTargets } from '../lib/priority_targets';
import { removeIncrementalRemCache } from '../lib/incremental_rem/cache';
import type { SlimIncRem } from '../lib/incremental_rem/cache';
import { rankIncRemAmong } from '../lib/inc_rem_rank';
import {
  getCardPriority,
  setCardPriority,
  getCardPriorityValue,
  CardPriorityInfo,
  QueueSessionCache,
  CARD_PRIORITY_CODE,
  PRIORITY_SLOT,
  estimateCardRemPercentile,
} from '../lib/card_priority';
import { DEFAULT_PERFORMANCE_MODE, PERFORMANCE_MODE_FULL, PERFORMANCE_MODE_LIGHT } from '../lib/utils';
import {
  allIncrementalRemKey,
  allIncrementalRemSlimKey,
  priorityCalcScopeRemIdsKey,
  powerupCode,
  nextRepDateSlotCode,
  prioritySlotCode,
  currentSubQueueIdKey,
  allCardPriorityInfoKey,
  cardPriorityCacheRefreshKey,
  queueSessionCacheKey,
  isMobileDeviceKey,
  alwaysUseLightModeOnMobileId,
  defaultPriorityId,
  defaultCardPriorityId,
  pendingPrioritySaveKey,
  pendingCardPriorityRemovalKey,
  batchPriorityTargetRemIdsKey
} from '../lib/consts';
import { publishPendingCardPriority } from '../lib/card_priority/pending_priority';
import { writeCardPriorityCache } from '../lib/card_priority/persistence';
import { findClosestAncestorWithAnyPriority } from '../lib/priority_inheritance';
import { getRemCardContent, safeRemTextToString } from '../lib/pdfUtils';
import { resolveRemTextForBreadcrumb } from '../lib/richTextRemRefs';
import { PriorityBadge, PrioritySlider, PrioritySliderRef } from '../components';
import { useAcceleratedKeyboardHandler } from '../lib/keyboard_utils';
import * as _ from 'remeda';
import { useIESettingOptional } from '../lib/settings';
import { buildUnifiedRanking, scheduledCardCount, unifiedPercentileAt } from '../lib/unified_percentile';

type Scope = { remId: string | null; name: string; };
type ScopeMode = 'all' | 'document';
type CardScopeType = 'prioritized' | 'all';





function Priority() {
  const plugin = usePlugin();

  // --- ALL HOOKS DECLARED UNCONDITIONALLY AT THE TOP ---

  // ✅ Calculate effective mode
  const resolvedMode = useTrackerPlugin(async (rp) => {
    const useLight = await shouldUseLightMode(rp);
    return useLight ? 'light' : 'full';
  }, []);
  // Light until known, so that nothing of Full Mode is read for a Light session.
  const performanceMode = resolvedMode || 'light';

  // State Hooks
  const [scope, setScope] = useState<Scope>({ remId: null, name: 'All KB' });
  const [scopeHierarchy, setScopeHierarchy] = useState<Scope[]>([]);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('all');
  const [cardScopeType, setCardScopeType] = useState<CardScopeType>('prioritized');
  const [incAbsPriority, setIncAbsPriority] = useState<number | null>(null);
  const [cardAbsPriority, setCardAbsPriority] = useState<number | null>(null);
  // RelPriority moved to useMemo below derivedData to ensure synchronous updates (fixing flicker)
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [showInheritanceForIncRem, setShowInheritanceForIncRem] = useState(false);
  // Optimistic flag: flipped instantly when the user clicks "Convert to Manual"
  // so the UI reflects the new source before the background tracker's DB write
  // propagates back through useTrackerPlugin. Auto-cleared below once the raw
  // cardInfo.source resolves to 'manual'.
  const [convertedToManual, setConvertedToManual] = useState(false);
  const incSliderRef = useRef<PrioritySliderRef>(null);
  const cardSliderRef = useRef<PrioritySliderRef>(null);
  const isSaving = useRef(false);
  // Dirty flags to track if user has interacted with the inputs
  const incIsDirty = useRef(false);
  const cardIsDirty = useRef(false);

  // Data Fetching Hooks
  const widgetContext = useRunAsync(async () => {
    const ctx = await plugin.widget.getWidgetContext<any>();
    return ctx;
  }, []);

  // Batch mode: Opt+P over a multi-rem selection (e.g. several table rows).
  // Sliders and percentile context are seeded from the first rem; saveAndClose
  // applies the chosen values to every target.
  const isBatchMode = widgetContext?.contextData?.batchMode === true;
  const batchRemIds = useRunAsync(async () => {
    if (!isBatchMode) return null;
    return await plugin.storage.getSession<string[]>(batchPriorityTargetRemIdsKey);
  }, [isBatchMode]);
  const batchCount: number =
    batchRemIds?.length ?? widgetContext?.contextData?.batchCount ?? 0;

  // Composition of the selection, so the sections below reflect every target.
  const batchScan = useRunAsync(async () => {
    if (!isBatchMode || !batchRemIds?.length) return null;
    return await scanBatchTargets(plugin, batchRemIds);
  }, [isBatchMode, batchRemIds]);

  const rem = useTrackerPlugin(async (plugin) => {
    let remId = widgetContext?.contextData?.remId;

    // Fallback: Check if we just came from Highlight Actions (Create Incremental Rem)
    if (!remId) {
      remId = await plugin.storage.getSession<string>('priorityPopupTargetRemId');
      if (remId) {
        // Clear it immediately so it doesn't persist for other uses
        await plugin.storage.setSession('priorityPopupTargetRemId', undefined);
      }
    }

    if (!remId) {
      return null;
    }
    const foundRem = await plugin.rem.findOne(remId);
    return foundRem;
  }, [widgetContext?.contextData?.remId]);

  // 🔌 Conditionally fetch cache based on performance mode
  const sessionCache = useTrackerPlugin(
    (rp) => (performanceMode === PERFORMANCE_MODE_FULL)
      ? rp.storage.getSession<QueueSessionCache>(queueSessionCacheKey)
      : Promise.resolve(null),
    [performanceMode]);

  // Full Mode only, like the two caches around it: Light Mode shows absolute values and
  // never looked at this list, yet read all ~8 MB of it on every opening.
  const allIncRems = useTrackerPlugin(async (plugin) =>
    (performanceMode === PERFORMANCE_MODE_FULL)
      ? await plugin.storage.getSession<IncrementalRem[]>(allIncrementalRemKey) || []
      : Promise.resolve([] as IncrementalRem[]),
    [performanceMode]);

  const allCardInfos = useTrackerPlugin(async (plugin) =>
    (performanceMode === PERFORMANCE_MODE_FULL)
      ? await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey) || []
      : Promise.resolve([]),
    [performanceMode]);

  const queueSubQueueId = useTrackerPlugin((rp) => rp.storage.getSession<string | null>(currentSubQueueIdKey), []);

  // --- NEW: Priority Review Document awareness ---
  const originalScopeId = useTrackerPlugin(
    (rp) => rp.storage.getSession<string | null>('originalScopeId'),
    []
  );

  const isPriorityReviewDoc = useTrackerPlugin(
    (rp) => rp.storage.getSession<boolean>('isPriorityReviewDoc'),
    []
  );

  // Optional form: the seeding effects below explicitly wait for these to load
  // before writing an optimistic priority into state, so that a fresh rem does
  // not visibly jump from the table default to the user's configured default.
  const defaultIncPriority = useIESettingOptional(defaultPriorityId);
  const defaultCardPriority = useIESettingOptional(defaultCardPriorityId);

  const remContent = useTrackerPlugin(async (plugin) => {
    if (!rem) return null;
    return await getRemCardContent(plugin, rem);
  }, [rem?._id]);

  // --- Keyboard Handlers Integration (Must be before early returns) ---
  const incKeyboard = useAcceleratedKeyboardHandler(
    incAbsPriority,
    incAbsPriority ?? defaultIncPriority ?? 50,
    (val) => {

      incIsDirty.current = true;
      setIncAbsPriority(Math.max(0, Math.min(100, val)));
    }
  );

  const cardKeyboard = useAcceleratedKeyboardHandler(
    cardAbsPriority,
    cardAbsPriority ?? defaultCardPriority ?? 50,
    (val) => {

      cardIsDirty.current = true;
      setCardAbsPriority(Math.max(0, Math.min(100, val)));
    }
  );

  const inQueue = !!queueSubQueueId;

  const incRemInfo = useTrackerPlugin(async (plugin) => {
    if (!rem) {
      return null;
    }
    const result = await getIncrementalRemFromRem(plugin, rem);


    return result;
  }, [rem?._id]);

  // --- FAST PRIORITY FETCHER (O(1)) ---
  // To avoid the 50->30 flicker, we fetch *only* the raw priority values directly from the powerup slots.
  // This bypasses the heavy CardInfo (checking cached/global cards) and IncRemInfo (checking dates/history) builders.
  const fastPriorityValues = useTrackerPlugin(async (plugin) => {
    if (!rem) return null;

    // Fast path: Card Priority
    // getPowerupProperty is much faster than constructing full objects
    // UPDATED: Use getCardPriorityValue (LIGHTWEIGHT) to handle inheritance correctly without fetching cards
    const card = await getCardPriorityValue(plugin, rem);

    // Fast path: Inc Rem Priority
    // Note: getPowerupProperty returns the raw string value of the slot
    const incPStr = await rem.getPowerupProperty(powerupCode, prioritySlotCode);
    const inc = incPStr ? parseInt(incPStr) : undefined;

    return {
      card: card, // already a number or undefined/default from getCardPriority
      inc: !isNaN(inc as number) ? inc : undefined
    };
  }, [rem?._id]);

  // Combined hasCards + cardInfo lookup. Checks the cardPriority powerup first:
  // its presence is enough to show the card section, so the card check is skipped
  // entirely. Otherwise the card count from getCardPriority answers it, corrected
  // by the cache where one exists — see Step 4.
  const cardData = useTrackerPlugin(
    async (plugin) => {
      if (!rem) {
        return undefined;
      }

      // Step 1: Check powerup first (fast) - this determines if we show the card section
      const hasPowerup = await rem.hasPowerup('cardPriority');

      // Step 2: Get card priority info (needed for displaying priority value)
      const cardPriorityInfo = await getCardPriority(plugin, rem);

      // Step 3: If powerup exists, we can still use cardInfo (already fetched) to determine meaningful card count.
      // We should NOT force hasCards: true just because powerup exists, because that hides the Inheritance Section
      // for cardless rems that have the powerup (which users use to set inheritance).
      if (hasPowerup) {
        return {
          hasCards: (cardPriorityInfo?.cardCount || 0) > 0,
          cardInfo: cardPriorityInfo,
          hasCardPriorityPowerup: true
        };
      }

      // Step 4: No powerup — does this rem own cards? The answer picks which
      // section the popup shows (card priority vs inheritance anchor).
      //
      // getCardPriority above already paid a rem.getCards(); cardCount is that
      // same answer, so asking again would be a second round-trip for one number.
      let hasCards = (cardPriorityInfo?.cardCount || 0) > 0;

      // rem.getCards() reports [] for rems whose cards are disabled or sit in a
      // paused deck. A fully-loaded cache corrects that: since its deferred phase
      // it holds an entry for every rem that owns cards, which makes it
      // authoritative in BOTH directions — a miss means no cards and needs no
      // further probing.
      //
      // This replaces a third tier that ran plugin.card.getAll() and filtered the
      // whole card database down to this one rem. Its conditions read like a rare
      // fallback but described the most ordinary case there is — a plain rem with
      // no cards, no powerup and therefore no cache entry — so pressing Opt+P on
      // one loaded the entire card database to confirm a negative.
      //
      // With no cache (light mode, or flashcard prioritisation off) the getCards
      // answer stands, which is exactly how light mode has always behaved here.
      if (!hasCards) {
        const cacheLoaded = await plugin.storage.getSession<boolean>(
          'card_priority_cache_fully_loaded'
        );
        if (cacheLoaded) {
          const cachedCardInfos =
            (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || [];
          hasCards = cachedCardInfos.some(
            (info) => info.remId === rem._id && info.cardCount > 0
          );
        }
      }



      console.log(`[Priority Widget Diagnostics] Rem ${rem._id} card data fetched. hasPowerup: ${hasPowerup}, hasCards: ${hasCards}, priority: ${cardPriorityInfo?.priority}, source: ${cardPriorityInfo?.source}`);
      return {
        hasCards,
        cardInfo: cardPriorityInfo,
        hasCardPriorityPowerup: hasPowerup
      };
    },
    [rem?._id]
  );

  // Then use:
  const hasCards = cardData?.hasCards ?? undefined;
  // Apply the optimistic 'Convert to Manual' override on top of the raw fetched
  // cardInfo so every downstream consumer (badge, label, button visibility,
  // confirmation dialog gating) sees the new source immediately.
  const cardInfo = useMemo(() => {
    const raw = cardData?.cardInfo;
    if (!raw) return undefined;
    if (convertedToManual && raw.source === 'inherited') {
      return { ...raw, source: 'manual' as CardPriorityInfo['source'] };
    }
    return raw;
  }, [cardData?.cardInfo, convertedToManual]);
  const hasCardPriorityPowerup = cardData?.hasCardPriorityPowerup ?? false;

  // This tracker is fast (direct Rem lookup) so it can run in both modes,
  // but we will conditionally *show* the UI in 'full' mode only.
  const ancestorPriorityInfo = useTrackerPlugin(async (plugin) => {
    if (!rem) return null;
    const result = await findClosestAncestorWithAnyPriority(plugin, rem);
    return result;
  }, [rem]);

  // Asynchronous Derived Data Hook
  const derivedData = useRunAsync(async () => {
    if (!rem) return undefined;

    // 🔌 Check performance mode
    if (performanceMode === PERFORMANCE_MODE_LIGHT) {
      // In light mode, we skip the expensive descendant card check and assume there might be descendants (always show inheritance option)
      return {
        scopedIncRems: [],
        scopedCardRems: [],
        descendantCardCount: -1, // -1 indicates "unknown" / skipped check
        prioritySourceCounts: { manual: 0, inherited: 0, default: 0 },
      };
    }

    // --- FULL MODE LOGIC ---

    // Descendant flashcard count, used ONLY to label the "Set Card Priority for
    // Inheritance" section and to disable it at zero. Nothing is written from it.
    //
    // This used to call plugin.card.getAll() and filter the whole card database by
    // descendant id — a full-DB load to render a number in a sentence, re-run on
    // every change to scope/caches while the user waits on the popup.
    //
    // The card-priority cache answers it for free: since its deferred phase it
    // holds an entry per rem that owns cards, tagged or not (the old comment here
    // predated that phase), and cardCount gives cards rather than rems.
    //
    // No cache, no count: -1 means "unknown" and every consumer already renders
    // the generic "Descendant flashcards" label for it — that is exactly what
    // Light Mode has always shown. Keying on the cache rather than on the
    // flashcard-prioritisation setting covers three cases with one condition:
    // prioritisation off, light mode, and prioritisation on but the cache still
    // loading — where a count taken from a partial cache would simply be wrong.
    const cardCacheLoaded = await plugin.storage.getSession<boolean>(
      'card_priority_cache_fully_loaded'
    );
    let finalDescendantCardCount = -1;
    if (cardCacheLoaded) {
      const cachedInfos =
        (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || [];
      const descendantIds = new Set((await rem.getDescendants()).map((d) => d._id));
      finalDescendantCardCount = cachedInfos.reduce(
        (n, info) => (descendantIds.has(info.remId) ? n + info.cardCount : n),
        0
      );
    }

    // ... (rest of the existing derivedData logic) ...
    const effectiveScopeForCache = originalScopeId || queueSubQueueId;
    const useFastCache = inQueue && scope.remId === effectiveScopeForCache;

    let finalScopedIncRems: IncrementalRem[];
    let finalScopedCardRems: CardPriorityInfo[];
    let finalPrioritySourceCounts = { manual: 0, inherited: 0, default: 0 };

    const safeAllIncRems = allIncRems || [];
    const safeAllCardInfos = allCardInfos || [];

    if (useFastCache && sessionCache) {
      // --- ULTRA-FAST PATH (uses pre-calculated cache from QueueEnter) ---
      const incRemsInScope = safeAllIncRems.filter(r => sessionCache.incRemDocPercentiles.hasOwnProperty(r.remId));
      const cardRemsInScope = safeAllCardInfos.filter(ci => sessionCache.docPercentiles.hasOwnProperty(ci.remId));
      finalScopedIncRems = (scopeMode === 'all') ? safeAllIncRems : incRemsInScope;
      const allCardsInScope = (scopeMode === 'all') ? safeAllCardInfos : cardRemsInScope;
      finalPrioritySourceCounts = allCardsInScope.reduce((counts, rem) => ({ ...counts, [rem.source]: (counts[rem.source] || 0) + 1 }), { manual: 0, inherited: 0, default: 0, incremental: 0 });
      finalScopedCardRems = (cardScopeType === 'prioritized' ? allCardsInScope.filter(c => c.source !== 'default') : allCardsInScope);

    } else {
      // --- OPTIMIZED ASYNC FALLBACK PATH WITH COMPREHENSIVE SCOPE ---
      const scopeRem = scopeMode === 'document' && scope.remId ? await plugin.rem.findOne(scope.remId) : null;

      let scopeIds: Set<RemId> | null = null;

      if (scopeRem) {
        // --- COMPREHENSIVE SCOPE CALCULATION ---
        const descendants = await scopeRem.getDescendants();
        const allRemsInContext = await scopeRem.allRemInDocumentOrPortal();
        const folderQueueRems = await scopeRem.allRemInFolderQueue();
        const sources = await scopeRem.getSources();

        const nextRepDateSlotRem = await getPowerupSlotByCodeSafe(
          plugin,
          powerupCode,
          nextRepDateSlotCode
        );

        const referencingRems = ((await scopeRem.remsReferencingThis()) || []).map((rem) => {
          if (nextRepDateSlotRem && (rem.text?.[0] as any)?._id === nextRepDateSlotRem._id) {
            return rem.parent;
          } else {
            return rem._id;
          }
        }).filter(id => id !== null && id !== undefined) as RemId[];

        scopeIds = new Set<RemId>([
          scopeRem._id,
          ...descendants.map(d => d._id),
          ...allRemsInContext.map(r => r._id),
          ...folderQueueRems.map(r => r._id),
          ...sources.map(r => r._id),
          ...referencingRems
        ]);
      }

      const resolvedScopeIds = scopeIds;
      finalScopedIncRems = resolvedScopeIds ? safeAllIncRems.filter(r => resolvedScopeIds.has(r.remId)) : safeAllIncRems;
      let tempScopedCardRems = resolvedScopeIds ? safeAllCardInfos.filter(ci => resolvedScopeIds.has(ci.remId)) : safeAllCardInfos;

      finalPrioritySourceCounts = tempScopedCardRems.reduce((counts, rem) => ({ ...counts, [rem.source]: (counts[rem.source] || 0) + 1 }), { manual: 0, inherited: 0, default: 0, incremental: 0 });

      if (cardScopeType === 'prioritized') {
        tempScopedCardRems = tempScopedCardRems.filter(c => c.source !== 'default');
      }
      finalScopedCardRems = tempScopedCardRems;
    }
    return {
      scopedIncRems: finalScopedIncRems,
      scopedCardRems: finalScopedCardRems,
      descendantCardCount: finalDescendantCardCount,
      prioritySourceCounts: finalPrioritySourceCounts,
    };
  }, [rem, inQueue, scope, allIncRems, allCardInfos, cardScopeType, sessionCache, queueSubQueueId, scopeMode, originalScopeId, isPriorityReviewDoc, performanceMode]);

  // --- OPTIMIZED RELATIVE PRIORITY CALCULATION (Synchronous - fixes flicker) ---
  // Using O(N) counting sort logic instead of sorting (O(N log N)) for performance
  const incRelPriority = useMemo(() => {
    if (performanceMode === PERFORMANCE_MODE_LIGHT || !derivedData || !rem) return 50;
    const p = incAbsPriority ?? defaultIncPriority ?? 50;
    // Count items with priority <= p. In a stable sort, our item (if added) would be last among equals.
    // So distinct items < p count + distinct items === p count = items <= p
    const others = derivedData.scopedIncRems.filter(r => r.remId !== rem._id);
    const countLowerOrEqual = others.reduce((acc, curr) => (curr.priority <= p ? acc + 1 : acc), 0);
    const rank = countLowerOrEqual + 1;
    const total = others.length + 1;
    return Math.round((rank / total) * 1000) / 10; // Round to 1 decimal place
  }, [performanceMode, derivedData, rem, incAbsPriority, defaultIncPriority]);

  // Among cards only, each card one element (a Rem with 3 cards counts 3): the
  // Card Shield's universe, so it matches the flashcard bar's Card Shield %.
  // This Rem's cards sit at the midpoint of their tie band at the slider's value.
  const cardRelPriority = useMemo(() => {
    if (performanceMode === PERFORMANCE_MODE_LIGHT || !derivedData || !rem) return 50;
    const p = cardAbsPriority ?? defaultCardPriority ?? 50;
    return estimateCardRemPercentile(derivedData.scopedCardRems, rem._id, p) ?? 50;
  }, [performanceMode, derivedData, rem, cardAbsPriority, defaultCardPriority]);

  /** Scheduled cards in the scope: the universe of `cardRelPriority`. */
  const scopedCardCount = useMemo(
    () => (derivedData?.scopedCardRems ?? []).reduce((n, c) => n + scheduledCardCount(c), 0),
    [derivedData]
  );

  // The headline "Relative" is on the unified scale: the item among all IncRems
  // and cards in the scope (each card one element), the scale every priority
  // colour uses. The per-kind rank above stays in its hover text.
  const unifiedScopeRanking = useMemo(() => {
    if (performanceMode === PERFORMANCE_MODE_LIGHT || !derivedData) return null;
    const ranking = buildUnifiedRanking(derivedData.scopedIncRems, derivedData.scopedCardRems);
    return ranking.total > 0 ? ranking : null;
  }, [performanceMode, derivedData]);
  const incRelUnified = unifiedScopeRanking
    ? unifiedPercentileAt(unifiedScopeRanking, incAbsPriority ?? defaultIncPriority ?? 50)
    : null;
  const cardRelUnified = unifiedScopeRanking
    ? unifiedPercentileAt(unifiedScopeRanking, cardAbsPriority ?? defaultCardPriority ?? 50)
    : null;

  // Synchronous Derived Data Hooks (Memoization)
  const documentScopes = useMemo(() => scopeHierarchy.filter(s => s.remId !== null), [scopeHierarchy]);
  const currentDocumentScopeIndex = useMemo(() => documentScopes.findIndex(s => s.remId === scope.remId), [documentScopes, scope]);

  // Effect Hooks
  // Reset dirty flags and values when Rem changes
  useEffect(() => {
    incIsDirty.current = false;
    cardIsDirty.current = false;
    setConvertedToManual(false);
    // We don't necessarily want to set priorities to null here because other hooks
    // might be about to set them, and setting null might cause a flash.
    // However, for cleanliness on ID swap, we should relying on the data hooks to fire again.
  }, [rem?._id]);

  // Auto-clear the 'Convert to Manual' override once useTrackerPlugin re-fetches
  // cardInfo with source='manual' from the DB. We key off the RAW source from
  // cardData (not the derived cardInfo.source, which is always 'manual' while
  // the override is on) to avoid a flip-flop.
  useEffect(() => {
    if (convertedToManual && cardData?.cardInfo?.source === 'manual') {
      setConvertedToManual(false);
    }
  }, [cardData?.cardInfo?.source, convertedToManual]);

  useEffect(() => {
    if (isSaving.current || isBatchMode) return;
    if (incRemInfo) {
      if (!incIsDirty.current) {
        setIncAbsPriority(incRemInfo.priority);
      }
    } else if (defaultIncPriority !== undefined && incAbsPriority === null) {
      // Optimistic default for new/loading IncRems
      // Only set if not dirty (though usually fresh load implies not dirty)
      // GUARD: Ensure we have loaded the incRemInfo status (it shouldn't be undefined if we decided it's null/missing)
      // Actually incRemInfo comes from useTrackerPlugin, so it starts undefined.
      // If it is undefined, we should NOT set default yet.
      if (incRemInfo === undefined) return;

      if (!incIsDirty.current) {
        setIncAbsPriority(defaultIncPriority);
      }
    }
  }, [incRemInfo, defaultIncPriority]);

  useEffect(() => {
    if (isSaving.current || isBatchMode) return;
    if (cardInfo) {
      if (!cardIsDirty.current) {
        setCardAbsPriority(cardInfo.priority);
      }
    } else if (defaultCardPriority !== undefined && cardAbsPriority === null) {
      // Optimistic default for new/loading cards

      // GUARD: Ensure cardData has actually loaded.
      // If cardData is undefined, it means we are still loading info.
      // We shouldn't fallback to default yet, otherwise we get a 50 -> 30 flicker.
      if (cardData === undefined) return;

      if (!cardIsDirty.current) {
        setCardAbsPriority(defaultCardPriority);
      }
    }
  }, [cardInfo, defaultCardPriority, cardData]);

  // Snap to Inheritance Effect
  useEffect(() => {
    if (isSaving.current || isBatchMode) return;
    // If we have an ancestor priority, and the current card priority is either strictly "default" source 
    // OR we are purely using the default setting (meaning cardInfo might be undefined yet),
    // then snap to the ancestor's priority to show what will be inherited.
    if (ancestorPriorityInfo && (!cardInfo || cardInfo.source === 'default' || cardInfo.source === 'inherited')) {
      // Only update if we haven't already set a manual override? 
      // Actually, if source is default/inherited, we display the effective priority, which IS the ancestor's.
      if (!cardIsDirty.current) {
        setCardAbsPriority(ancestorPriorityInfo.priority);
      } else {
      }
    }
  }, [ancestorPriorityInfo, cardInfo]);

  // Batch: seed each slider from the mean current priority of its class across
  // the whole selection. The three effects above are skipped in batch mode
  // because they read rem #1 only — which left, say, the IncRem slider sitting
  // at the default whenever the first selected rem was a plain card.
  useEffect(() => {
    if (isSaving.current || !isBatchMode || !batchScan) return;
    if (!incIsDirty.current) {
      setIncAbsPriority(batchScan.incSeed ?? defaultIncPriority ?? 50);
    }
    if (!cardIsDirty.current) {
      setCardAbsPriority(batchScan.cardSeed ?? defaultCardPriority ?? 50);
    }
  }, [isBatchMode, batchScan, defaultIncPriority, defaultCardPriority]);

  // This tracker is fast and only runs in 'full' mode, so it's fine.
  useTrackerPlugin(async (plugin) => {
    if (!rem || performanceMode === PERFORMANCE_MODE_LIGHT) return; // 🔌 Skip in light mode
    const ancestors: PluginRem[] = [];
    let current: PluginRem | undefined = rem;
    while (current?.parent) {
      const parent: PluginRem | undefined = await plugin.rem.findOne(current.parent);
      if (parent) { ancestors.push(parent); current = parent; } else { break; }
    }
    const hierarchy: Scope[] = [{ remId: null, name: 'All KB' }];
    for (const ancestor of ancestors.reverse()) {
      hierarchy.push({ remId: ancestor._id, name: await resolveRemTextForBreadcrumb(plugin, ancestor.text) });
    }
    setScopeHierarchy(hierarchy);
  }, [rem?._id, performanceMode]); // 🔌 Add performanceMode

  // --- MODIFIED: Initialize scope with original scope for Priority Review Documents ---
  useEffect(() => {
    const initializeScope = async () => {
      if (!inQueue || !queueSubQueueId || performanceMode !== PERFORMANCE_MODE_FULL) return;

      // Full-KB priority review doc: originalScopeId === null is the explicit
      // "Full Knowledge Base" signal from extractOriginalScopeFromPriorityReview.
      // Strict === null avoids matching `undefined` (tracker still loading).
      if (isPriorityReviewDoc && originalScopeId === null) {
        setScope({ remId: null, name: 'All KB' });
        setScopeMode('all');
        return;
      }

      // Priority Review Queue tag rem: when the user enters the queue from the
      // tag itself (an aggregator across many priority review docs), the rem
      // text is literally "Priority Review Queue". Treat this as full KB too,
      // since the per-doc scope cache is meaningless across heterogeneous docs.
      const tagRem = await plugin.rem.findByName(['Priority Review Queue'], null);
      if (tagRem && queueSubQueueId === tagRem._id) {
        setScope({ remId: null, name: 'All KB' });
        setScopeMode('all');
        return;
      }

      // Use originalScopeId if available (Priority Review Document case)
      const effectiveScopeId = originalScopeId || queueSubQueueId;
      const scopeRem = await plugin.rem.findOne(effectiveScopeId);

      if (scopeRem) {
        setScope({
          remId: scopeRem._id,
          name: await resolveRemTextForBreadcrumb(plugin, scopeRem.text)
        });
        setScopeMode('document');
      }
    };
    initializeScope();
  }, [inQueue, queueSubQueueId, originalScopeId, isPriorityReviewDoc, performanceMode]); // 🔌 Add performanceMode

  useEffect(() => {
    setTimeout(() => {
      if (incSliderRef.current) {
        incSliderRef.current.focus();
        incSliderRef.current.select();
      } else if (cardSliderRef.current) {
        cardSliderRef.current.focus();
        cardSliderRef.current.select();
      }
    }, 50);
  }, [incRemInfo, cardInfo]);

  // Effects for calculating hypothetical relative priority REMOVED
  // Replaced by synchronous useMemo above to prevent "Blue Flash" flicker.

  // Event Handlers
  // In batch mode the sections reflect the WHOLE selection rather than the first
  // rem, so a mixed set offers both dimensions instead of silently dropping
  // whichever one rem #1 lacks. tracker.ts routes each value per rem.
  const showIncSection = isBatchMode
    ? (batchScan?.incCount ?? 0) > 0
    : !!incRemInfo; // Converts to boolean - undefined/null become false
  // UPDATED: Only show card section if strictly has cards. If powerup exists but no cards, show Inheritance section.
  const showCardSection = isBatchMode
    ? (batchScan?.cardCount ?? 0) > 0
    : hasCards === true || (cardInfo && cardInfo.cardCount > 0);

  // --- Light Mode: the IncRem's rank among Incremental Rems (lib/inc_rem_rank) ---
  // Full Mode ranks among IncRems and cards, from the card cache. Light Mode has the
  // IncRem list only, so it ranks the Rem among its own kind: in the knowledge base
  // and, inside a queue, in the document being practised. The slim list (id,
  // priority, date) is read, about a tenth of the full one, and only when there is
  // an IncRem section to show it in.
  const ranksAmongIncRems = resolvedMode === PERFORMANCE_MODE_LIGHT && showIncSection;
  const lightIncRems = useTrackerPlugin(
    async (rp) => {
      if (!ranksAmongIncRems) return null;
      return (
        (await rp.storage.getSession<SlimIncRem[]>(allIncrementalRemSlimKey)) ??
        (await rp.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) ??
        null
      );
    },
    [ranksAmongIncRems]
  );
  // The practised document's Rems, as queue entry stored them (for a Priority Review
  // Document, the scope it was made from). None in the global queue or the editor.
  const lightScopeIds = useTrackerPlugin(
    async (rp) =>
      ranksAmongIncRems && inQueue
        ? rp.storage.getSession<string[] | null>(priorityCalcScopeRemIdsKey)
        : null,
    [ranksAmongIncRems, inQueue]
  );
  const lightScopeSet = useMemo(
    () => (lightScopeIds && lightScopeIds.length > 0 ? new Set(lightScopeIds) : null),
    [lightScopeIds]
  );
  const lightIncRank = useMemo(() => {
    if (!ranksAmongIncRems || !lightIncRems || !rem) return null;
    const p = incAbsPriority ?? incRemInfo?.priority ?? defaultIncPriority ?? 50;
    const kb = rankIncRemAmong(lightIncRems, rem._id, p);
    if (!kb) return null;
    return { kb, doc: lightScopeSet ? rankIncRemAmong(lightIncRems, rem._id, p, lightScopeSet) : null };
  }, [ranksAmongIncRems, lightIncRems, lightScopeSet, rem, incAbsPriority, incRemInfo?.priority, defaultIncPriority]);

  const saveIncPriority = useCallback(async (priority: number) => {
    if (!rem) return;

    // No DB writes and no IncRem cache patch from the popup: the tracker does
    // both, from the `pendingPrioritySaveKey` job saveAndClose posts. A cache
    // patch here would read the ~8MB cache first, and that read's reply arrives
    // after the popup's iframe is gone. The same job triggers the inheritance
    // cascade, after the new value is written — triggering it from here ran it
    // against the old value, beside the tracker's own writes.

    // 🔌 Conditionally update session cache
    if (performanceMode === PERFORMANCE_MODE_FULL && sessionCache && originalScopeId) {
      const newIncRemDocPercentiles = { ...sessionCache.incRemDocPercentiles };
      delete newIncRemDocPercentiles[rem._id];

      const updatedCache = {
        ...sessionCache,
        incRemDocPercentiles: newIncRemDocPercentiles
      };

      plugin.storage.setSession(queueSessionCacheKey, updatedCache).catch(console.error);
    }
  }, [rem, plugin, sessionCache, originalScopeId, performanceMode]); // 🔌 Add performanceMode

  const saveCardPriority = useCallback(async (priority: number) => {
    if (!rem) return;

    // The new value reaches the card-priority displays through the pending key
    // (publishPendingCardPriority — one setSession, which survives the teardown),
    // and the cache through the tracker. Patching the cache from here needed a
    // read of the ~8MB cache whose reply arrived after the popup was gone.
    publishPendingCardPriority(plugin, rem._id, priority, 'manual');

    // Signal events.ts to allow this update even if in queue (Global Context Survivor)
    try {
      const manualRems = await plugin.storage.getSession<string[]>('manual_priority_pending_rems') || [];
      if (!manualRems.includes(rem._id)) {
        manualRems.push(rem._id);
        await plugin.storage.setSession('manual_priority_pending_rems', manualRems);
      }
    } catch (err) {
      console.error(err);
    }

    // `rem.addPowerup`, `setCardPriority`, the cache write and the inheritance
    // cascade all run in the background tracker, from the `pendingPrioritySaveKey`
    // job saveAndClose posts.
  }, [rem, plugin]);

  // Convert an inherited card priority to manual without changing its numeric value.
  // saveCardPriority alone only publishes the pending value; the SOURCE_SLOT in the DB
  // is only written by the background tracker watching pendingPrioritySaveKey. Without
  // this dual write, the optimistic 'manual' flip is immediately overwritten the next
  // time getCardPriority reads SOURCE_SLOT from the DB.
  const convertToManual = useCallback(() => {
    if (!rem || !cardInfo) return;

    // 1. Flip the UI to 'manual' immediately. The override self-clears once the
    //    DB write propagates back via useTrackerPlugin (see the auto-clear effect).
    setConvertedToManual(true);

    // 2. Pending value for the card-priority displays.
    saveCardPriority(cardInfo.priority).catch(console.error);

    // 3. Persist source='manual' to the DB via the background tracker, which
    //    also runs the descendant cascade once the source is written.
    plugin.storage.setSession(pendingPrioritySaveKey, {
      remId: rem._id,
      incPriority: null,
      cardPriority: cardInfo.priority,
      cardSource: 'manual',
      needsAddPowerup: !hasCardPriorityPowerup,
      triggerCascade: true,
      event: 'popup',
    }).catch(console.error);
  }, [rem, cardInfo, hasCardPriorityPowerup, saveCardPriority, plugin]);

  // Hidden in batch mode: this section exists to set a rem up as an inheritance
  // anchor, which a bulk edit should never do implicitly (and its state is read
  // from rem #1 anyway, so it would misdescribe the rest of the selection).
  const showInheritanceSection =
    !isBatchMode &&
    ((!showIncSection && !showCardSection) ||
      (showIncSection && !hasCards && cardInfo?.source === 'manual') ||
      showInheritanceForIncRem);

  const saveAndClose = useCallback(async (incP: number, cardP: number) => {
    if (!rem) return;
    isSaving.current = true;

    // Batch returns early, before the single-rem optimistic saves below: those
    // are closed over rem #1 and cannot help rems 2..N, and since the sections
    // now reflect the whole selection they would write rem #1's cache for a
    // dimension the user never adjusted. The tracker refreshes both caches for
    // every rem it writes, rem #1 included.
    if (isBatchMode && batchRemIds && batchRemIds.length > 1) {
      // Only dimensions the user actually adjusted are sent, and only if the
      // selection contains rems they apply to.
      const sendInc = incIsDirty.current && (batchScan?.incCount ?? 0) > 0;
      const sendCard = cardIsDirty.current && (batchScan?.cardCount ?? 0) > 0;

      if (sendInc || sendCard) {
        plugin.storage.setSession(pendingPrioritySaveKey, {
          remIds: batchRemIds,
          incPriority: sendInc ? incP : null,
          cardPriority: sendCard ? cardP : null,
          cardSource: 'manual',
          triggerCascade: true,
          event: 'popup',
        }).catch(console.error);
      }
      plugin.storage.setSession(batchPriorityTargetRemIdsKey, null).catch(console.error);
      plugin.widget.closePopup();
      return;
    }

    // Define what actually needs writing
    const incChanged = showIncSection && incP !== incRemInfo?.priority;
    const cardChanged = (showCardSection || showInheritanceSection) && cardP !== cardInfo?.priority;

    // 1. Fire-and-Forget Optimistic Saves (For UI responsiveness)
    // Only for what changed: the pending card value outranks the cache until the
    // tracker's write stamps a newer lastUpdated, and an unchanged value sends
    // no job — so publishing it would show, say, an inherited value as manual.
    if (incChanged) {
      saveIncPriority(incP).catch(console.error);
    }
    if (cardChanged) {
      saveCardPriority(cardP).catch(console.error);
    }

    // 2. Delegate the actual DB write and Event Suppression to the robust background tracker
    // This allows the widget to close instantly without waiting for network/DB IO,
    // while the tracker gracefully wraps the SDK writes in `plugin_operation_active`.
    if (incChanged || cardChanged) {
      plugin.storage.setSession(pendingPrioritySaveKey, {
        remId: rem._id,
        incPriority: incChanged ? incP : null,
        cardPriority: cardChanged ? cardP : null,
        cardSource: 'manual',
        needsAddPowerup: cardChanged && !hasCardPriorityPowerup,
        triggerCascade: incChanged || cardChanged,
        event: 'popup',
      }).catch(console.error);
    }

    // Close immediately ("Fire and Forget")
    plugin.widget.closePopup();
  }, [plugin, rem, incRemInfo, cardInfo, hasCardPriorityPowerup, showIncSection, showCardSection, showInheritanceSection, saveIncPriority, saveCardPriority, isBatchMode, batchRemIds]);

  const handleConfirmAndClose = useCallback(async () => {
    const bothSectionsVisible = showIncSection && (showCardSection || showInheritanceSection);
    const safeInc = incAbsPriority ?? defaultIncPriority ?? 50;
    const safeCard = cardAbsPriority ?? defaultCardPriority ?? 50;

    if (bothSectionsVisible && incRemInfo && cardInfo) {
      const wasIncPriorityChanged = incAbsPriority !== null && incAbsPriority !== incRemInfo.priority;
      const wasCardPriorityChanged = cardAbsPriority !== null && cardAbsPriority !== cardInfo.priority;
      const isCardPriorityManual = cardInfo.source === 'manual';
      const prioritiesAreDifferent = safeInc !== safeCard;

      if (prioritiesAreDifferent && (isCardPriorityManual || (wasIncPriorityChanged && wasCardPriorityChanged))) {
        setShowConfirmation(true);
        return;
      }
      if (wasIncPriorityChanged && !wasCardPriorityChanged && !isCardPriorityManual) {
        await saveAndClose(safeInc, safeInc);
        return;
      }
    }
    await saveAndClose(safeInc, safeCard);
  }, [showIncSection, showCardSection, showInheritanceSection, incRemInfo, cardInfo, incAbsPriority, cardAbsPriority, saveAndClose, defaultIncPriority, defaultCardPriority]);

  const handleIncRelativeSliderChange = (newRelPriority: number) => {
    if (!rem || !derivedData?.scopedIncRems || derivedData.scopedIncRems.length < 2) return;
    const otherRems = _.sortBy(derivedData.scopedIncRems.filter((r) => r.remId !== rem._id), (x) => x.priority);
    const targetIndex = Math.floor(((newRelPriority - 1) / 100) * otherRems.length);
    const clampedIndex = Math.max(0, Math.min(otherRems.length - 1, targetIndex));
    const targetAbsPriority = otherRems[clampedIndex]?.priority;
    if (targetAbsPriority !== undefined) setIncAbsPriority(targetAbsPriority);
  };

  const handleCardRelativeSliderChange = (newRelPriority: number) => {
    if (!rem || !derivedData?.scopedCardRems || derivedData.scopedCardRems.length < 2) return;
    const otherRems = _.sortBy(derivedData.scopedCardRems.filter((r) => r.remId !== rem._id), (x) => x.priority);
    const targetIndex = Math.floor(((newRelPriority - 1) / 100) * otherRems.length);
    const clampedIndex = Math.max(0, Math.min(otherRems.length - 1, targetIndex));
    const targetAbsPriority = otherRems[clampedIndex]?.priority;
    if (targetAbsPriority !== undefined) setCardAbsPriority(targetAbsPriority);
  };

  const handleInputBlur = () => {
    if (showConfirmation) return;
    // Additional blur logic if needed
  };



  const handleTabCycle = (e: React.KeyboardEvent) => {
    if (!showIncSection || (!showCardSection && !showInheritanceSection) || e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    // Tab cycling between inc and card sliders
    if (incSliderRef.current && cardSliderRef.current) {
      // Simple toggle - if we're in the inc section, go to card, otherwise go to inc
      const activeElement = document.activeElement;
      const incSection = activeElement?.closest('[data-section="inc"]');
      if (incSection) {
        cardSliderRef.current.focus();
        cardSliderRef.current.select();
      } else {
        incSliderRef.current.focus();
        incSliderRef.current.select();
      }
    }
  };

  const removeFromIncremental = useCallback(async () => {
    if (!rem) return;
    isSaving.current = true;

    await plugin.storage.setSession('plugin_operation_active', true);
    try {
      await rem.removePowerup(powerupCode);
      await removeIncrementalRemCache(plugin, rem._id);
      await plugin.app.toast('Removed from Incremental Queue');
      plugin.widget.closePopup();
    } finally {
      await plugin.storage.setSession('plugin_operation_active', false);
    }
  }, [plugin, rem]);

  const removeCardPriority = useCallback(async () => {
    if (!rem) return;
    isSaving.current = true;

    // 1. Optimistic cache eviction — remove BEFORE closing so cross-iframe cache
    //    is already correct when other widgets re-read it after popup teardown.
    if (performanceMode === PERFORMANCE_MODE_FULL) {
      try {
        const currentCache = await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey) || [];
        const newCache = currentCache.filter(i => i.remId !== rem._id);
        await writeCardPriorityCache(plugin, newCache);
      } catch (err) {
        console.error('[Priority] removeCardPriority optimistic eviction failed:', err);
      }
      plugin.storage.setSession(cardPriorityCacheRefreshKey, Date.now()).catch(console.error);
    }

    // 2. Delegate the actual removePowerup + cache refresh to the persistent tracker
    //    (fire-and-forget — popup closes immediately after this write).
    plugin.storage.setSession(pendingCardPriorityRemovalKey, rem._id).catch(console.error);

    // 3. Close instantly.
    plugin.widget.closePopup();
  }, [plugin, rem, performanceMode]);

  // --- EARLY RETURNS & FINAL DATA DE-STRUCTURING ---
  if (!widgetContext || !rem) {
    return <div className="p-4" style={{ minWidth: '360px', minHeight: '350px' }}>Loading Rem Data...</div>;
  }

  // Check if critical card/incRem data is still loading
  // derivedData can be null! We no longer block on it.

  if (cardData === undefined) {
    return (
      <div className="p-4 flex flex-col gap-4 relative items-center justify-center" style={{ minWidth: '360px', minHeight: '350px' }}>
        <h2 className="text-xl font-bold">Priority Settings</h2>
        <div className="text-lg">Loading...</div>
      </div>
    );
  }

  const {
    scopedIncRems = [],
    scopedCardRems = [],
    descendantCardCount,
    prioritySourceCounts,
    // We do NOT use the derived priorities directly for rendering,
    // because they don't update optimistically while dragging.
    // Instead, we use the state variables `incRelPriority` and `cardRelPriority`
    // which are kept in sync via the useEffects above.
  } = derivedData || {};

  const isLoadingDerivedData = !derivedData;
  // In Light Mode, we don't calculate relative percentiles, so we should always use absolute coloring
  // to give meaningful visual feedback (red->green->blue) instead of a static "50%" color.
  // Also, if we have fewer than 2 items in scope (e.g. initial load or single item), relative priority
  // will be 100% (Blue), which is misleading for high priority items. Force absolute coloring in that case.
  const baseUseAbsolute = isLoadingDerivedData || performanceMode === PERFORMANCE_MODE_LIGHT;
  const incUseAbsoluteColoring = baseUseAbsolute || scopedIncRems.length < 2;
  const cardUseAbsoluteColoring = baseUseAbsolute || scopedCardRems.length < 2;

  // FIX: Should prefer fastPriorityValues over default to avoid 50->30 flicker
  // This uses the O(1) fetch result which is available almost instantly
  const safeIncAbsPriority = incAbsPriority ?? fastPriorityValues?.inc ?? incRemInfo?.priority ?? defaultIncPriority ?? 50;
  const safeCardAbsPriority = cardAbsPriority ?? fastPriorityValues?.card ?? cardInfo?.priority ?? defaultCardPriority ?? 50;

  const showAddCardPriorityButton = showIncSection && !showCardSection && !showInheritanceSection;

  /* Deprecated: We now always show the inheritance section even if no cards exist, to allow setting future priority.
  if (!showIncSection && !showCardSection && !showInheritanceSection) {
    return (
      <div className="p-4 text-center text-sm" style={{ color: 'var(--rn-clr-content-secondary)' }}>
        This rem is neither an Incremental Rem nor has flashcards.
      </div>
    );
  }
  */

  // --- FINAL JSX RENDER ---
  return (
    <div
      className="flex flex-col gap-3 relative"
      style={{
        padding: '16px',
        backgroundColor: 'var(--rn-clr-background-primary)',
        color: 'var(--rn-clr-content-primary)',
      }}
      onKeyDown={async (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if (showConfirmation) {
            await saveAndClose(safeIncAbsPriority, safeCardAbsPriority);
          } else {
            await handleConfirmAndClose();
          }
        } else if (e.key === 'Escape') {
          plugin.widget.closePopup();
        }
      }}
      onKeyUp={() => {
        incKeyboard.handleKeyUp();
        cardKeyboard.handleKeyUp();
      }}
    >
      {showConfirmation && (
        <div
          className="absolute inset-0 flex items-center justify-center z-10 p-4"
          style={{ backgroundColor: 'var(--rn-clr-background-primary)', opacity: 0.98 }}
        >
          <div
            className="p-5 rounded-lg flex flex-col gap-3 text-center max-w-sm"
            style={{
              backgroundColor: 'var(--rn-clr-background-secondary)',
              border: '1px solid var(--rn-clr-border-primary)',
              boxShadow: 'var(--rn-box-shadow-modal)',
            }}
          >
            <h3 className="font-semibold text-base" style={{ color: 'var(--rn-clr-content-primary)' }}>
              Priorities are different
            </h3>
            <p className="text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
              Incremental Rem (<strong>{safeIncAbsPriority}</strong>) and Flashcard (<strong>{safeCardAbsPriority}</strong>) priorities do not match.
            </p>
            <div className="flex flex-col gap-2 mt-2">
              <button
                className="px-3 py-2 rounded text-xs font-semibold transition-opacity hover:opacity-80"
                style={{ backgroundColor: '#6B7280', color: 'white' }}
                onClick={() => saveAndClose(safeIncAbsPriority, safeCardAbsPriority)}
              >
                Save Both As-Is (Enter)
              </button>
              <button
                className="px-3 py-2 rounded text-xs font-semibold transition-opacity hover:opacity-80"
                style={{ backgroundColor: '#3B82F6', color: 'white' }}
                onClick={() => saveAndClose(safeIncAbsPriority, safeIncAbsPriority)}
              >
                Use IncRem Priority for Both ({safeIncAbsPriority})
              </button>
              <button
                className="px-3 py-2 rounded text-xs font-semibold transition-opacity hover:opacity-80"
                style={{ backgroundColor: '#10B981', color: 'white' }}
                onClick={() => saveAndClose(safeCardAbsPriority, safeCardAbsPriority)}
              >
                Use Card Priority for Both ({safeCardAbsPriority})
              </button>
            </div>
            <button
              className="text-xs mt-1 transition-opacity hover:opacity-70"
              style={{ color: 'var(--rn-clr-content-tertiary)' }}
              onClick={() => setShowConfirmation(false)}
            >
              Go Back
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-1">
        <div className="flex flex-col overflow-hidden mr-2">
          <h2 className="text-base font-bold" style={{ color: 'var(--rn-clr-content-primary)' }}>
            {batchCount > 1 ? `Priority Settings — ${batchCount} rems` : 'Priority Settings'}
          </h2>
          <div className="mt-1 overflow-hidden text-ellipsis whitespace-nowrap" style={{ width: '100%' }} title={remContent ? `${remContent.front}${remContent.back ? ` → ${remContent.back}` : ''}` : ''}>
            {remContent && (
              <span className="text-sm font-medium">
                {remContent.front}
                {remContent.back && <span className="opacity-80"> → {remContent.back}</span>}
              </span>
            )}
            {batchCount > 1 && (
              <span className="text-xs opacity-60"> and {batchCount - 1} more</span>
            )}
          </div>
          {batchCount > 1 && (
            <div className="mt-1 text-[10px] opacity-60 leading-snug">
              Only sliders you adjust are applied
              {batchScan && <> · {batchScan.incCount} IncRem{batchScan.incCount === 1 ? '' : 's'}, {batchScan.cardCount} with cards</>}
              {!!batchScan?.skippedCount && <> · {batchScan.skippedCount} skipped</>}
              {/* Sliders open on the class average; say so when the targets disagree,
                  rather than letting an average read as everyone's current value. */}
              {batchScan?.incSpread?.mixed && (
                <> · IncRem mixed {batchScan.incSpread.min}–{batchScan.incSpread.max} (avg {batchScan.incSeed})</>
              )}
              {batchScan?.cardSpread?.mixed && (
                <> · Cards mixed {batchScan.cardSpread.min}–{batchScan.cardSpread.max} (avg {batchScan.cardSeed})</>
              )}
            </div>
          )}
        </div>
        <button
          onClick={() => plugin.widget.closePopup()}
          className="p-1 rounded transition-colors text-sm self-start"
          style={{ color: 'var(--rn-clr-content-tertiary)' }}
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--rn-clr-background-tertiary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
        >
          ✕
        </button>
      </div>

      {/* Scope UI */}
      {performanceMode === PERFORMANCE_MODE_FULL && (
        <div className="flex flex-col gap-2">
          {isPriorityReviewDoc && originalScopeId && scopeMode === 'document' && (
            <div
              className="px-2 py-1.5 rounded text-xs text-center"
              style={{
                backgroundColor: 'var(--rn-clr-background-secondary)',
                border: '1px solid var(--rn-clr-border-primary)',
                color: 'var(--rn-clr-content-secondary)',
              }}
            >
              📊 Scope: <span className="font-semibold">{scope.name}</span>
            </div>
          )}

          <div
            className="flex p-0.5 rounded-md"
            style={{ backgroundColor: 'var(--rn-clr-background-secondary)' }}
          >
            <label
              className="cursor-pointer w-1/2 text-center text-xs py-1.5 px-2 rounded transition-all"
              style={{
                backgroundColor: scopeMode === 'all' ? 'var(--rn-clr-background-primary)' : 'transparent',
                color: scopeMode === 'all' ? 'var(--rn-clr-content-primary)' : 'var(--rn-clr-content-tertiary)',
                fontWeight: scopeMode === 'all' ? 600 : 400,
              }}
            >
              <input type="radio" name="scopeMode" value="all" checked={scopeMode === 'all'} onChange={() => { setScopeMode('all'); setScope({ remId: null, name: 'All KB' }); }} className="sr-only" />
              All KB
            </label>
            <label
              className="cursor-pointer w-1/2 text-center text-xs py-1.5 px-2 rounded transition-all"
              style={{
                backgroundColor: scopeMode === 'document' ? 'var(--rn-clr-background-primary)' : 'transparent',
                color: scopeMode === 'document' ? 'var(--rn-clr-content-primary)' : 'var(--rn-clr-content-tertiary)',
                fontWeight: scopeMode === 'document' ? 600 : 400,
              }}
            >
              <input type="radio" name="scopeMode" value="document" checked={scopeMode === 'document'} onChange={() => { setScopeMode('document'); if (currentDocumentScopeIndex === -1 && documentScopes.length > 0) { setScope(documentScopes[0]); } }} className="sr-only" />
              Document
            </label>
          </div>

          {scopeMode === 'document' && (
            <div
              className="px-2 py-1.5 rounded flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--rn-clr-background-secondary)',
                border: '1px solid var(--rn-clr-border-primary)',
              }}
            >
              <button
                onClick={() => { if (currentDocumentScopeIndex > 0) { setScope(documentScopes[currentDocumentScopeIndex - 1]); } }}
                disabled={currentDocumentScopeIndex <= 0}
                className="px-1.5 py-0.5 rounded text-xs disabled:opacity-20"
                style={{ color: 'var(--rn-clr-content-secondary)' }}
              >
                ↑
              </button>
              <div
                className="text-xs font-medium text-center truncate flex-1"
                style={{ color: 'var(--rn-clr-content-primary)' }}
                title={scope.name}
              >
                {scope.name}
              </div>
              <button
                onClick={() => { if (currentDocumentScopeIndex < documentScopes.length - 1) { setScope(documentScopes[currentDocumentScopeIndex + 1]); } }}
                disabled={currentDocumentScopeIndex >= documentScopes.length - 1}
                className="px-1.5 py-0.5 rounded text-xs disabled:opacity-20"
                style={{ color: 'var(--rn-clr-content-secondary)' }}
              >
                ↓
              </button>
            </div>
          )}
        </div>
      )}

      {showIncSection && (
        <div
          className="p-3 rounded-lg flex flex-col gap-3"
          data-section="inc"
          style={{
            backgroundColor: 'var(--rn-clr-background-secondary)',
            border: '1px solid var(--rn-clr-border-primary)',
          }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--rn-clr-content-primary)' }}>
              <span>📖</span>
              Incremental Rem
            </h3>
            <PriorityBadge priority={safeIncAbsPriority} percentile={incRelPriority} useAbsoluteColoring={incUseAbsoluteColoring} />
          </div>

          <div className="flex flex-col gap-3">
            <PrioritySlider
              ref={incSliderRef}
              value={safeIncAbsPriority}
              onChange={(val) => {
                incIsDirty.current = true;
                setIncAbsPriority(val);
              }}
              relativePriority={incRelPriority}
              useAbsoluteColoring={incUseAbsoluteColoring}
              onKeyDown={(e) => {
                if (e.key === 'Tab') handleTabCycle(e);
                else incKeyboard.handleKeyDown(e);
              }}
            />

            {performanceMode === PERFORMANCE_MODE_FULL && (
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                {isLoadingDerivedData ? (
                  <span>Loading relative priority...</span>
                ) : (
                  <>
                    <span style={{ cursor: 'help' }} title={`Among IncRems only: ${incRelPriority}% of ${scopedIncRems.length.toLocaleString()}`}>
                      Relative: <strong>{incRelUnified ?? incRelPriority}%</strong>
                    </span>
                    <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>•</span>
                    <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>
                      {unifiedScopeRanking
                        ? `${unifiedScopeRanking.total.toLocaleString()} IncRems + cards`
                        : `${scopedIncRems.length.toLocaleString()} items`}
                    </span>
                  </>
                )}
              </div>
            )}

            {lightIncRank && (
              <div className="flex items-center flex-wrap gap-2 text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                <span
                  style={{ cursor: 'help' }}
                  title={
                    'Its place among the Incremental Rems of the knowledge base (a small figure is a high priority). ' +
                    'Light Mode ranks Incremental Rems only; Full Mode ranks them together with the flashcards, so its figure differs.'
                  }
                >
                  Relative: <strong>{lightIncRank.kb.percent}%</strong> of {lightIncRank.kb.total.toLocaleString()} IncRems
                </span>
                {lightIncRank.doc && (
                  <>
                    <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>•</span>
                    <span
                      style={{ cursor: 'help' }}
                      title="Its place among the Incremental Rems of the document being practised."
                    >
                      Document: <strong>{lightIncRank.doc.percent}%</strong> of {lightIncRank.doc.total.toLocaleString()}
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="text-xs" style={{ color: 'var(--rn-clr-content-tertiary)' }}>
              Next: {incRemInfo && new Date(incRemInfo.nextRepDate).toLocaleDateString()}
            </div>
          </div>

          {showAddCardPriorityButton && (
            <div className="pt-2 border-t" style={{ borderColor: 'var(--rn-clr-border-primary)' }}>
              <p className="text-xs text-center mb-2" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                {isLoadingDerivedData ? (
                  'Loading descendant cards...'
                ) : (
                  descendantCardCount === -1 || descendantCardCount === undefined ? 'Descendant flashcards' : (descendantCardCount === 0 ? 'No current descendant flashcards' : `${descendantCardCount} descendant flashcards`)
                )}
              </p>
              <button
                onClick={() => { setCardAbsPriority(safeIncAbsPriority); setShowInheritanceForIncRem(true); }}
                className="w-full px-3 py-1.5 text-xs font-semibold rounded transition-opacity hover:opacity-80"
                style={{ backgroundColor: '#eab308', color: 'white' }}
              >
                Set Card Priority for Inheritance
              </button>
            </div>
          )}

          {performanceMode === PERFORMANCE_MODE_FULL && ancestorPriorityInfo && (
            <div
              className="p-2 rounded flex items-center gap-3"
              style={{
                backgroundColor: 'var(--rn-clr-background-primary)',
                border: '1px solid var(--rn-clr-border-primary)',
              }}
            >
              <PriorityBadge priority={ancestorPriorityInfo.priority} compact />
              <div className="flex-1 min-w-0">
                <div className="text-xs truncate" style={{ color: 'var(--rn-clr-content-primary)' }}>
                  {ancestorPriorityInfo.ancestorName}
                </div>
                <div className="text-xs" style={{ color: 'var(--rn-clr-content-tertiary)' }}>
                  {ancestorPriorityInfo.levelDescription} • {ancestorPriorityInfo.sourceType}
                </div>
              </div>
            </div>
          )}

          <button
            onClick={removeFromIncremental}
            className="px-3 py-1.5 text-xs rounded transition-opacity hover:opacity-80 self-center"
            style={{ backgroundColor: '#ef4444', color: 'white' }}
          >
            Remove from Queue
          </button>
        </div>
      )}

      {showCardSection && (
        <div
          className="p-3 rounded-lg flex flex-col gap-3"
          data-section="card"
          style={{
            backgroundColor: 'var(--rn-clr-background-secondary)',
            border: '1px solid var(--rn-clr-border-primary)',
          }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--rn-clr-content-primary)' }}>
              <span>🎴</span>
              Flashcard Priority
            </h3>
            <PriorityBadge priority={safeCardAbsPriority} percentile={cardRelPriority} useAbsoluteColoring={cardUseAbsoluteColoring} source={cardInfo?.source} isCardPriority={true} />
          </div>

          <div className="flex flex-col gap-3">
            <PrioritySlider
              ref={cardSliderRef}
              value={safeCardAbsPriority}
              onChange={(val) => {

                cardIsDirty.current = true;
                setCardAbsPriority(val);
              }}
              relativePriority={cardRelPriority}
              useAbsoluteColoring={cardUseAbsoluteColoring}
              onKeyDown={(e) => {
                if (e.key === 'Tab') handleTabCycle(e);
                else cardKeyboard.handleKeyDown(e);
              }}
            />

            {hasCards && cardInfo && (
              <>
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                  <span>Source: <strong>{cardInfo?.source}</strong> • Due: {cardInfo?.dueCards}/{cardInfo?.cardCount}</span>
                  {cardInfo?.source === 'inherited' && (
                    <button
                      onClick={convertToManual}
                      className="text-xs hover:underline"
                      style={{ color: '#3b82f6' }}
                    >
                      Convert to Manual
                    </button>
                  )}
                </div>

                {performanceMode === PERFORMANCE_MODE_FULL && (
                  <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                    {isLoadingDerivedData ? (
                      <span>Loading relative priority...</span>
                    ) : (
                      <>
                        <span style={{ cursor: 'help' }} title={`Among cards only: ${cardRelPriority}% of ${scopedCardCount.toLocaleString()} cards`}>
                          Relative: <strong>{cardRelUnified ?? cardRelPriority}%</strong>
                        </span>
                        <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>•</span>
                        <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>
                          {unifiedScopeRanking
                            ? `${unifiedScopeRanking.total.toLocaleString()} IncRems + cards`
                            : `${scopedCardCount.toLocaleString()} cards`}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {performanceMode === PERFORMANCE_MODE_FULL && ancestorPriorityInfo && (
                  <div
                    className="p-2 rounded flex items-center gap-3"
                    style={{
                      backgroundColor: 'var(--rn-clr-background-primary)',
                      border: '1px solid var(--rn-clr-border-primary)',
                    }}
                  >
                    <PriorityBadge priority={ancestorPriorityInfo.priority} compact />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs truncate" style={{ color: 'var(--rn-clr-content-primary)' }}>
                        {ancestorPriorityInfo.ancestorName}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--rn-clr-content-tertiary)' }}>
                        {cardInfo?.source === 'inherited' ? 'Inherits from' : 'Ancestor'} • {ancestorPriorityInfo.levelDescription}
                        {!ancestorPriorityInfo.anchored && ' • itself inherited, no anchor above'}
                      </div>
                    </div>
                  </div>
                )}

                {/* `null` = the walk finished and found nothing (`undefined` is still
                    loading). An 'inherited' source with nothing above it is a leftover
                    from an anchor that was removed or moved away — say so instead of
                    leaving "inherited" unexplained. */}
                {performanceMode === PERFORMANCE_MODE_FULL && ancestorPriorityInfo === null && cardInfo?.source === 'inherited' && (
                  <div
                    className="p-2 rounded text-xs"
                    style={{
                      backgroundColor: 'var(--rn-clr-background-primary)',
                      border: '1px solid var(--rn-clr-border-primary)',
                      color: 'var(--rn-clr-content-tertiary)',
                    }}
                  >
                    No ancestor holds a priority anymore — this inherited value has lost its anchor.
                    Convert it to manual to keep it, or run "Update all inherited Card Priorities" to reset orphans to the default.
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {showInheritanceSection && (
        <div
          className="p-3 rounded-lg flex flex-col gap-3"
          data-section="card"
          style={{
            backgroundColor: 'var(--rn-clr-background-secondary)',
            border: '1px solid var(--rn-clr-border-primary)',
          }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--rn-clr-content-primary)' }}>
              <span>🌿</span>
              Inheritance Priority
            </h3>
            <PriorityBadge priority={safeCardAbsPriority} percentile={cardRelPriority} useAbsoluteColoring={cardUseAbsoluteColoring} source={cardInfo?.source} isCardPriority={true} />
          </div>

          <p className="text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
            {isLoadingDerivedData ? 'Loading inheritance details...' : (
              descendantCardCount === 0
                ? 'No descendant flashcards found. Set priority for future cards to inherit.'
                : showIncSection
                  ? `Set priority for ${descendantCardCount === -1 || descendantCardCount === undefined ? '' : descendantCardCount} descendant flashcards to inherit.`
                  : `${descendantCardCount === -1 || descendantCardCount === undefined ? 'Descendant flashcards' : descendantCardCount + ' descendant ' + (descendantCardCount === 1 ? 'flashcard' : 'flashcards')} will inherit this priority.`
            )}
          </p>

          <div className="flex flex-col gap-3">
            <PrioritySlider
              ref={!showCardSection ? cardSliderRef : undefined}
              value={safeCardAbsPriority}
              onChange={(val) => {

                cardIsDirty.current = true;
                setCardAbsPriority(val);
              }}
              relativePriority={cardRelPriority}
              useAbsoluteColoring={cardUseAbsoluteColoring}
              onKeyDown={(e) => {
                if (e.key === 'Tab') handleTabCycle(e);
                else cardKeyboard.handleKeyDown(e);
              }}
            />

            {cardInfo && (
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                <span>Source: <strong>{cardInfo.source}</strong></span>
                {cardInfo.source === 'inherited' && (
                  <button
                    onClick={convertToManual}
                    className="text-xs hover:underline"
                    style={{ color: '#3b82f6' }}
                  >
                    Convert to Manual
                  </button>
                )}
              </div>
            )}

            {performanceMode === PERFORMANCE_MODE_FULL && (
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                {isLoadingDerivedData ? (
                  <span>Loading relative priority...</span>
                ) : (
                  <>
                    <span style={{ cursor: 'help' }} title={`Among cards only: ${cardRelPriority}% of ${scopedCardCount.toLocaleString()} cards`}>
                      Relative: <strong>{cardRelUnified ?? cardRelPriority}%</strong>
                    </span>
                    <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>•</span>
                    <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>
                      {unifiedScopeRanking
                        ? `${unifiedScopeRanking.total.toLocaleString()} IncRems + cards`
                        : `${scopedCardCount.toLocaleString()} cards`}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Show "Clear Card Priority" only when the rem has the cardPriority powerup
               but has no cards of its own — meaning the powerup is purely an inheritance anchor.
               Strict `=== false` guards against the loading phase where hasCards is still undefined.
               A rem that has its own cards must always keep a card priority; this button must
               never appear for it, regardless of whether it's also an IncRem. */}
          {hasCardPriorityPowerup && hasCards === false && (
            <button
              onClick={removeCardPriority}
              className="px-3 py-1.5 text-xs rounded transition-opacity hover:opacity-80 self-center"
              style={{ backgroundColor: '#6B7280', color: 'white' }}
            >
              Clear Card Priority
            </button>
          )}
        </div>
      )}

      <button
        onClick={handleConfirmAndClose}
        className="px-4 py-2 text-sm font-semibold rounded transition-opacity hover:opacity-90 self-center"
        style={{ backgroundColor: '#3B82F6', color: 'white' }}
      >
        Save & Close
      </button>
    </div>
  );
}

renderWidget(withHoverTips(Priority));