import { refreshReaderReviewsInBackground, withReaderTimes } from '../lib/reader_reviews';
import { helperHeaders } from '../lib/helper_client';
import { CoolingCache, shieldExclusionIds } from '../lib/priority_review_document/cooling_store';
import {
  renderWidget,
  usePlugin,
  useTrackerPlugin,
  QueueInteractionScore,
  AppEvents,
} from '@remnote/plugin-sdk';
import { withHoverTips } from '../components/HoverTipLayer';
import React, { useMemo, useCallback } from 'react';
import '../rn_theme_vars.css';
import {
  powerupCode,
  allCardPriorityInfoKey,
  queueSessionCacheKey,
  displayPriorityShieldId,
  displayWeightedShieldId,
  flashcardBarShieldId,
  flashcardBarShieldModeKey,
  FlashcardBarShield,
  cardPriorityCacheRefreshKey,
  pendingCardPriorityKey,
  seenCardInSessionKey,
  seenRemInSessionKey,
  allIncrementalRemKey,
  coolingCacheKey,
  priorityCalcScopeRemIdsKey,
  incrementalQueueActiveKey,
  displayFsrsDsrId,
  fsrsWeightsId,
  fsrsRequestedRetentionId,
} from '../lib/consts';
import {
  CardPriorityInfo,
  QueueSessionCache,
  expandCardInfosToCards,
  isPerCardDue,
  getCardPriority,
  estimateCardRemPercentile,
} from '../lib/card_priority';
import type { IncrementalRem } from '../lib/incremental_rem';
import { JointItem, computeLiveShields, perCardUniverse } from '../lib/live_shield';
import { UnifiedShieldEntry } from '../lib/unified_shield';
import { priorityShieldTitle } from '../components/PriorityShieldValue';
import { ShieldIcon } from '../components/ShieldIcon';
import { priorityColor as colorForPriority, usePriorityColorScale } from '../components/priorityColor';
import { buildUnifiedRanking, unifiedPercentileAt, unifiedRankingFor } from '../lib/unified_percentile';
import { getPendingCacheUpdate } from '../lib/card_priority/cache';
import { PendingCardPriority, pendingCardPriorityFor } from '../lib/card_priority/pending_priority';
import { reportCardInfoBarHeight } from '../lib/card_info_bar_dock';
import { PERFORMANCE_MODE_FULL, PERFORMANCE_MODE_LIGHT, calculateWeightedShield, formatStabilityDays, getRetrievabilityColor } from '../lib/utils';
import { getEffectivePerformanceMode } from '../lib/mobileUtils';
import { PriorityBadge, WeightedShieldTooltip } from '../components';
import { CardSchedulerLabel } from '../components/OtherSchedulers';
import {
  computeFSRSState,
  parseWeightsString,
  FSRSState,
  DEFAULT_REQUESTED_RETENTION,
} from '../lib/fsrs';
import * as _ from 'remeda';
import { useIESetting } from '../lib/settings';

type ShieldSlice = {
  absolute: number;
  percentile: number | undefined;
};

type ShieldStatus = {
  kb: ShieldSlice | null;
  doc: ShieldSlice | null;
  /** The Priority Shield (IncRems + cards); null while the bar shows the Card Shield. */
  unifiedKb: UnifiedShieldEntry | null;
  unifiedDoc: UnifiedShieldEntry | null;
  /** Joint items for the Priority Weighted Shield popup ([] unless asked for). */
  jointKb: JointItem[];
  jointDoc: JointItem[] | null;
} | null;

/**
 * Card Shield + Priority Shield for the card on screen, through the same
 * helper as the IncRem bar (lib/live_shield.ts), with the saved shield's rules.
 */
function computeShieldStatus(
  remId: string | undefined,
  sessionCache: QueueSessionCache | null,
  allPrioritizedCardInfo: CardPriorityInfo[] | null | undefined,
  allIncRems: IncrementalRem[],
  seenCardIds: string[],
  seenRemIds: string[],
  scopeRemIds: string[] | null | undefined,
  coolingRemIds: ReadonlySet<string>,
  withUnified: boolean,
  computeWeighted: boolean
): ShieldStatus {
  if (!remId || !sessionCache) return null;

  const live = computeLiveShields({
    allIncRems,
    dueIncRemsKb: sessionCache.dueIncRemsInKB ?? [],
    dueIncRemsDoc: sessionCache.dueIncRemsInScope ?? [],
    seenRemIds: new Set(seenRemIds),
    allCardInfos: allPrioritizedCardInfo ?? [],
    // The overdue lists (start-of-today criterion); [] for a session cache
    // that pre-dates them.
    overdueCardsKb: sessionCache.overdueCardsInKB ?? [],
    overdueCardsDoc: sessionCache.overdueCardsInScope ?? [],
    seenCardRemIds: new Set(seenCardIds),
    coolingRemIds,
    scopeRemIds: scopeRemIds ? new Set(scopeRemIds) : null,
    currentCardRemId: remId,
    unified: withUnified && !!allPrioritizedCardInfo,
    computeWeighted,
  });

  return {
    kb: live.kb.card !== null
      ? { absolute: live.kb.card, percentile: allPrioritizedCardInfo ? live.kb.cardPercentile : undefined }
      : null,
    doc: live.doc && live.doc.card !== null && live.doc.cardPercentile !== undefined
      ? { absolute: live.doc.card, percentile: live.doc.cardPercentile }
      : null,
    unifiedKb: allPrioritizedCardInfo ? live.kb.unified : null,
    unifiedDoc: allPrioritizedCardInfo ? live.doc?.unified ?? null : null,
    jointKb: live.jointKb,
    jointDoc: live.jointDoc,
  };
}

const EMPTY_INCREMS: IncrementalRem[] = [];
const EMPTY_IDS: string[] = [];
const isJointDue = (x: JointItem) => x.due;

export function CardInfoBar() {
  // console.log('[CardInfoBar] Mounting/Rendering');
  const plugin = usePlugin();

  // ✅ Use the centralized function that handles mobile AND web detection
  const effectiveMode = useTrackerPlugin(
    async (rp) => await getEffectivePerformanceMode(rp),
    []
  );
  // console.log('[CardInfoBar] effectiveMode:', effectiveMode);

  const useLightMode = effectiveMode === PERFORMANCE_MODE_LIGHT;

  // ✅ Get the display priority shield setting
  const displayPriorityShield = useIESetting(displayPriorityShieldId);

  // ✅ Get the display weighted shield setting
  const displayWeightedShield = useIESetting(displayWeightedShieldId);

  // Which shield the bar shows: the setting is the default, a click on the
  // shield switches it for the rest of the queue session (reset at QueueEnter).
  const shieldSetting = useIESetting(flashcardBarShieldId);
  const shieldSessionMode = useTrackerPlugin(
    (rp) => rp.storage.getSession<FlashcardBarShield>(flashcardBarShieldModeKey),
    []
  );
  const shieldMode: FlashcardBarShield = shieldSessionMode ?? shieldSetting ?? 'card';
  const showPriorityShield = shieldMode === 'priority';

  // 2. Add a new tracker to listen for the refresh signal.
  const refreshSignal = useTrackerPlugin(
    (rp) => rp.storage.getSession(cardPriorityCacheRefreshKey),
    []
  );

  // What a priority popup just saved, until the tracker's cache write catches up.
  const pendingCardPriority = useTrackerPlugin(
    (rp) => rp.storage.getSession<PendingCardPriority>(pendingCardPriorityKey),
    []
  );

  const seenCardIds = useTrackerPlugin(
    (rp) => rp.storage.getSession<string[]>(seenCardInSessionKey),
    [refreshSignal]
  ) ?? [];

  // The IncRem side of the Priority Shield, read only while it is on screen.
  // Full Mode only: Light Mode shows no shield, so the ~8 MB IncRem list is not read
  // for one there (it used to be, on every card, with the Priority Shield chosen).
  const readsShieldInputs = showPriorityShield && effectiveMode === PERFORMANCE_MODE_FULL;
  const seenRemIds = useTrackerPlugin(
    async (rp) => (readsShieldInputs ? rp.storage.getSession<string[]>(seenRemInSessionKey) : undefined),
    [readsShieldInputs]
  ) ?? EMPTY_IDS;
  const allIncRemsRaw = useTrackerPlugin(
    async (rp) => (readsShieldInputs ? (await rp.storage.getSession<IncrementalRem[]>(allIncrementalRemKey)) ?? EMPTY_INCREMS : undefined),
    [readsShieldInputs]
  );
  const allIncRems = allIncRemsRaw ?? EMPTY_INCREMS;
  // Until the IncRem list has loaded, a Priority value would be cards-only.
  const priorityReady = showPriorityShield && allIncRemsRaw !== undefined;

  // Rems cooling as of the last cooling scan (published at QueueExit and on
  // every Priority Queue refresh). Read from the session cache only — no scan
  // runs on this path — and self-expiring, since each verdict carries its end.
  const coolingCache = useTrackerPlugin(
    (rp) => rp.storage.getSession<CoolingCache>(coolingCacheKey),
    []
  );
  // Cooling Rems AND Rems held back by a cooling ancestor: neither can be
  // practised now, so neither may set the live shield.
  const coolingRemIds = React.useMemo(() => shieldExclusionIds(coolingCache), [coolingCache]);

  // Inside a Card Cluster, RemNote keeps this FlashcardUnder widget mounted across all
  // sibling cards and `getWidgetContext().remId` stays pinned to the cluster parent.
  // Only `ctx.cardId` advances per sibling — and `plugin.queue.getCurrentCard()` is
  // stuck on the cluster's anchor card. So we poll the widget context for cardId,
  // then resolve the card to recover the sibling's real remId.
  const [currentIds, setCurrentIds] = React.useState<{ remId?: string; cardId?: string }>({});

  React.useEffect(() => {
    let isMounted = true;
    // Track the last cardId we've already resolved so the interval skips redundant work.
    let lastAppliedCardId: string | undefined;

    // Resolve cardId → remId and push into state. One IPC (card.findOne) per transition.
    const applyCardId = async (cardId: string) => {
      if (!isMounted || cardId === lastAppliedCardId) return;
      lastAppliedCardId = cardId;
      const card = await plugin.card.findOne(cardId);
      if (!isMounted) return;
      const resolvedRemId = card?.remId;
      setCurrentIds((prev) => {
        if (prev.cardId === cardId && prev.remId === resolvedRemId) return prev;
        return { remId: resolvedRemId, cardId };
      });
    };

    // Initial mount: resolve the current card from the widget context.
    // (Handles mounting mid-session when no QueueLoadCard fires retroactively.)
    (async () => {
      try {
        const ctx: any = await plugin.widget.getWidgetContext().catch(() => null);
        if (ctx?.cardId) await applyCardId(ctx.cardId);
      } catch { /* ignore */ }
    })();

    // Normal card transitions: use data.cardId directly from the event payload.
    // This avoids querying getWidgetContext(), which hasn't been updated yet when the
    // event fires — the race condition that caused an earlier display lag.
    // Fire-and-forget (no async return) so the SDK can't await this listener and delay
    // the queue's own event processing.
    const queueLoadListener = (data: any) => {
      if (data?.cardId) void applyCardId(data.cardId);
    };
    plugin.event.addListener(AppEvents.QueueLoadCard, undefined, queueLoadListener);

    // Cluster sibling poll: inside a cluster, QueueLoadCard does NOT fire per sibling,
    // so we poll getWidgetContext().cardId every 500 ms to detect sibling transitions.
    // Not on the mount or transition hot path: `setInterval(fn, 500)` only fires its
    // first tick at t+500ms, and `lastAppliedCardId` short-circuits any tick that
    // re-sees a cardId already handled by the event listener above — so for
    // non-clustered cards the interval never does any IPC.
    const pollForClusterSibling = async () => {
      try {
        const ctx: any = await plugin.widget.getWidgetContext().catch(() => null);
        if (!isMounted || !ctx?.cardId) return;
        await applyCardId(ctx.cardId);
      } catch { /* ignore */ }
    };
    const intervalId = setInterval(pollForClusterSibling, 500);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      plugin.event.removeListener(AppEvents.QueueLoadCard, undefined, queueLoadListener);
    };
  }, [plugin]);

  // Cluster-aware signaling: broadcast the actually-visible cardId/remId to session storage.
  // These signals are consumed by:
  //   - src/lib/queue_session.ts — to advance the per-card panel across siblings.
  //   - src/lib/queue_visible_card.ts and src/lib/mastery_drill_native.ts — to act on the
  //     sibling on screen.
  // It names the card on screen, which right after a rating can already be the NEXT one, so
  // never use it to say which card a QueueCompleteCard was for.
  //
  // We deliberately do NOT write to flashcardHistoryData here: doing that write on every card
  // transition caused ~several-hundred-ms of IPC lag on the hot path, competing with the
  // trackers that render the widget's visible data.
  React.useEffect(() => {
    const cardId = currentIds.cardId;
    const remId = currentIds.remId;
    if (!cardId) return;

    (async () => {
      try {
        await plugin.storage.setSession('clusterVisibleCardId', cardId);
        if (remId) await plugin.storage.setSession('clusterVisibleRemId', remId);
      } catch (error) {
        console.error('Failed to broadcast cluster-visible card signals:', error);
      }
    })();
  }, [plugin, currentIds.cardId, currentIds.remId]);

  const rem = useTrackerPlugin(async (rp) => {
    if (!currentIds.remId) return null;
    return (await rp.rem.findOne(currentIds.remId)) ?? null;
  }, [currentIds.remId]);

  // The document's Rem ids, for the shields and percentiles: Full Mode only.
  const scopeRemIds = useTrackerPlugin(
    async (rp) =>
      effectiveMode === PERFORMANCE_MODE_FULL
        ? rp.storage.getSession<string[] | null>(priorityCalcScopeRemIdsKey)
        : null,
    [effectiveMode]
  );

  const isIncrementalQueueActive = useTrackerPlugin(
    (rp) => rp.storage.getSession<boolean>(incrementalQueueActiveKey),
    []
  );

  // --- FSRS settings trackers ---
  const showFsrsDsr = useIESetting(displayFsrsDsrId);

  const fsrsWeightsRaw = useIESetting(fsrsWeightsId);

  // Stored as a percentage for the settings UI; FSRS wants a 0–1 probability.
  const requestedRetentionPct = useIESetting(fsrsRequestedRetentionId);

  // --- Fetch card repetition history ---
  const cardRepData = useTrackerPlugin(async (rp) => {
    const cardId = currentIds.cardId;
    const remId = currentIds.remId;
    if (!cardId && !remId) return null;

    let cards: any[] = [];
    if (cardId) {
      const card = await rp.card.findOne(cardId);
      if (card) cards = [card];
    }
    if (cards.length === 0 && remId) {
      const remObj = await rp.rem.findOne(remId);
      if (remObj) cards = await remObj.getCards();
    }

    refreshReaderReviewsInBackground(() => helperHeaders(plugin));
    // Use the first card (forward card) as the primary
    const card = cards[0];
    if (!card) return null;

    return {
      cardId: card._id as string,
      // the Corpus Reader's answer times, from the last answer the helper gave: never waited for here
      history: withReaderTimes(card._id as string, card.repetitionHistory || []),
      nextRepetitionTime: card.nextRepetitionTime,
    };
  }, [currentIds.cardId, currentIds.remId]);

  // --- Compute review stats from repetition history ---
  const historyStats = useMemo(() => {
    if (!cardRepData?.history || cardRepData.history.length === 0) {
      return { reps: 0, totalMinutes: 0, lapses: 0, cardAgeText: '0 days', costText: '' };
    }

    const sorted = [...cardRepData.history].sort((a: any, b: any) => a.date - b.date);
    const lastResetIndex = sorted.map((h: any) => h.score).lastIndexOf(QueueInteractionScore.RESET);
    const historyAfterReset = lastResetIndex !== -1 ? sorted.slice(lastResetIndex + 1) : sorted;

    const firstRepDate = historyAfterReset.length > 0 ? historyAfterReset[0].date : null;
    const cardAgeMs = firstRepDate ? Date.now() - firstRepDate : 0;
    const cardAgeDays = Math.max(0, Math.floor(cardAgeMs / (1000 * 60 * 60 * 24)));
    const cardAgeText = formatStabilityDays(cardAgeDays);

    // Count only gradeable repetitions (Again, Hard, Good, Easy)
    const gradeable = historyAfterReset.filter(
      (h: any) => {
        const s = h.score;
        return s === QueueInteractionScore.AGAIN ||
          s === QueueInteractionScore.HARD ||
          s === QueueInteractionScore.GOOD ||
          s === QueueInteractionScore.EASY;
      }
    );
    const reps = gradeable.length;
    const lapses = gradeable.filter((h: any) => h.score === QueueInteractionScore.AGAIN).length;

    let costText = '';
    const totalMs = gradeable.reduce((acc: number, h: any) => acc + (h.responseTime || 0), 0);
    const totalMinutes = Math.round(totalMs / 6000) / 10; // ms → min, 1 decimal

    const nextRepDate = cardRepData?.nextRepetitionTime ? new Date(cardRepData.nextRepetitionTime) : null;
    const isNextRepInFuture = nextRepDate && nextRepDate.getTime() > Date.now();

    if (firstRepDate && totalMinutes > 0) {
      if (isNextRepInFuture) {
        const coverageMs = nextRepDate.getTime() - firstRepDate;
        const coverageYears = coverageMs / (1000 * 60 * 60 * 24 * 365);
        if (coverageYears > 0) {
          const cost = totalMinutes / coverageYears;
          costText = `${cost.toFixed(1)} min/year`;
        }
      } else {
        const ageYears = cardAgeMs / (1000 * 60 * 60 * 24 * 365);
        if (ageYears > 0) {
          const cost = totalMinutes / ageYears;
          costText = `${cost.toFixed(1)} min/year`;
        }
      }
    }

    return { reps, totalMinutes, lapses, cardAgeText, costText };
  }, [cardRepData?.history, cardRepData?.nextRepetitionTime]);

  // --- Compute FSRS state ---
  const fsrsState: FSRSState | null = useMemo(() => {
    if (!showFsrsDsr || !cardRepData?.history || cardRepData.history.length === 0) return null;
    const weights = parseWeightsString(fsrsWeightsRaw);
    const retention = Number.isFinite(requestedRetentionPct)
      ? requestedRetentionPct / 100
      : DEFAULT_REQUESTED_RETENTION;
    return computeFSRSState(cardRepData.history, weights, retention);
  }, [showFsrsDsr, cardRepData?.history, fsrsWeightsRaw, requestedRetentionPct]);

  /**
   * At the 90% default the interval equals the stability, so the U-Factor has a
   * single value and the extra parenthesised figure would be noise. Off the
   * default the two diverge and both are worth showing.
   */
  const usesCustomRetention =
    !!fsrsState && Math.abs(fsrsState.requestedRetention - DEFAULT_REQUESTED_RETENTION) > 1e-6;

  // Built here rather than inline in the JSX: three multi-line tooltips that all
  // restate the same stability/interval relationship.
  const fsrsTooltips = useMemo(() => {
    if (!fsrsState) return null;
    const fmt = formatStabilityDays;
    const retentionPct = (fsrsState.requestedRetention * 100).toFixed(1).replace(/\.0$/, '');
    const intervalNote = usesCustomRetention
      ? `You review at ${retentionPct}% requested retention, so the interval you actually get is ` +
        `${fsrsState.intervalFactor.toFixed(2)}× the stability — a Good rating schedules ` +
        `${fmt(fsrsState.nextInterval.good)}, not ${fmt(fsrsState.nextS.good)}. That is the ` +
        `"int." figure shown after the arrow.`
      : `At the default 90% requested retention the interval equals the stability, so a Good ` +
        `rating schedules ${fmt(fsrsState.nextInterval.good)}.`;

    const dsr =
      `FSRS v6 — Difficulty: how hard this card is to remember (1=easy, 10=hard).\n` +
      `Stability: expected interval in days at 90% retention.\n` +
      `Retrievability: probability of recall right now.\n\n` +
      `The number inside the parenthesis after Stability tells you how much time has passed ` +
      `since your last review of this card. The arrow points to the stability a Good rating ` +
      `would leave it with.\n\n` +
      `${intervalNote}\n\n` +
      `Based on ${fsrsState.reviewCount} reviews.\n\n` +
      `Next Difficulty:\nAgain: ${fsrsState.nextD.again.toFixed(2)}\nHard: ${fsrsState.nextD.hard.toFixed(2)}\n` +
      `Good: ${fsrsState.nextD.good.toFixed(2)}\nEasy: ${fsrsState.nextD.easy.toFixed(2)}`;

    const sInc =
      `SInc (Stability Increase) — how much your memory stability grows after answering.\n\n` +
      `Hard: ×${fsrsState.sInc.hard.toFixed(2)} → ${fmt(fsrsState.nextS.hard)}\n` +
      `Good: ×${fsrsState.sInc.good.toFixed(2)} → ${fmt(fsrsState.nextS.good)}\n` +
      `Easy: ×${fsrsState.sInc.easy.toFixed(2)} → ${fmt(fsrsState.nextS.easy)}\n\n` +
      `Higher = faster learning. A value of 1.0 means no growth.`;

    const uFactorRow = (grade: 'hard' | 'good' | 'easy', label: string) =>
      `${label}: ×${fsrsState.uFactor[grade].toFixed(2)} → ${fmt(fsrsState.nextInterval[grade])}` +
      (usesCustomRetention
        ? ` (×${fsrsState.uFactorAtDefaultRetention[grade].toFixed(2)} → ${fmt(fsrsState.nextS[grade])} at 90%)`
        : '');

    const uFactor =
      `U-Factor (Used-Interval Increase) — how much the new interval grows compared to the ` +
      `interval you actually used (time since last review: ${fmt(fsrsState.daysSinceLastReview)}).\n\n` +
      `${uFactorRow('hard', 'Hard')}\n${uFactorRow('good', 'Good')}\n${uFactorRow('easy', 'Easy')}\n\n` +
      (usesCustomRetention
        ? `The first value is what you will really get at ${retentionPct}% retention; the value in ` +
          `parentheses is what it would be at the 90% default, where the interval equals the ` +
          `stability.\n\n`
        : '') +
      `Higher = a bigger jump in scheduling. A value of 1.0 means the new interval equals the ` +
      `interval you just used.`;

    return { dsr, sInc, uFactor };
  }, [fsrsState, usesCustomRetention]);


  // --- 🔌 CACHE-BASED PATH (Full Mode) ---
  const sessionCache = useTrackerPlugin(
    async (rp) => {
      if (useLightMode) {
        return null;
      }
      const cache = await rp.storage.getSession<QueueSessionCache>(queueSessionCacheKey);
      return cache ?? null;
    },
    [useLightMode, refreshSignal]
  );

  const allPrioritizedCardInfo = useTrackerPlugin(
    async (rp) => {
      if (useLightMode) {
        return null;
      }
      const cache = await rp.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey);
      return cache ? [...cache] : [];
    },
    [useLightMode, refreshSignal]
  );

  const cardInfo = useMemo(() => {
    if (useLightMode || !rem || !allPrioritizedCardInfo) {
      return null;
    }
    return allPrioritizedCardInfo.find(info => info.remId === rem._id);
  }, [rem, allPrioritizedCardInfo, useLightMode]);

  const docPercentile = useMemo(() => {
    if (useLightMode || !rem || !sessionCache?.docPercentiles) return null;
    return sessionCache.docPercentiles[rem._id];
  }, [rem, sessionCache, useLightMode]);


  // --- REWRITTEN: The Shield calculation is now ultra-fast ---
  const shieldStatus = useMemo(() => {
    if (useLightMode || !rem || !sessionCache) return null;
    return computeShieldStatus(
      rem._id, sessionCache, allPrioritizedCardInfo, allIncRems, seenCardIds, seenRemIds, scopeRemIds, coolingRemIds,
      priorityReady, priorityReady && !!displayWeightedShield
    );
  }, [rem, sessionCache, useLightMode, allPrioritizedCardInfo, allIncRems, seenCardIds, seenRemIds, scopeRemIds, coolingRemIds, priorityReady, displayWeightedShield]);

  // --- Weighted Shield: per-CARD bucketing (matches Card Priority × Memory
  // Analytics). Expand each CardPriorityInfo into one item per card and use
  // the card's own nextRepetitionTime to decide due-ness, instead of "any
  // card of this rem is due → the rem is due".
  const seenCardSet = useMemo(() => new Set(seenCardIds), [seenCardIds]);
  const weightedIsDuePredicate = useCallback(
    (item: { remId: string; nextRepetitionTime?: number | null; paused?: boolean }) => {
      const due = isPerCardDue(item, Date.now());
      // Same "current rem still counts as due" override as before so the
      // value doesn't tick up the moment you grade the card you're seeing.
      return due && (!seenCardSet.has(item.remId) || item.remId === rem?._id);
    },
    [seenCardSet, rem?._id]
  );

  // Cards-only; the Priority Shield's weighted value comes with shieldStatus.
  const weightedShieldStatus = useMemo(() => {
    if (!displayWeightedShield || showPriorityShield || useLightMode || !rem || !allPrioritizedCardInfo || allPrioritizedCardInfo.length === 0) return null;

    const allCardItems = expandCardInfosToCards(allPrioritizedCardInfo);
    const kbWeighted = calculateWeightedShield(allCardItems, weightedIsDuePredicate);

    let docWeighted: number | null = null;
    let docItems: ReturnType<typeof expandCardInfosToCards> | null = null;
    if (scopeRemIds) {
      const scopeSet = new Set(scopeRemIds);
      docItems = expandCardInfosToCards(
        allPrioritizedCardInfo.filter((c) => scopeSet.has(c.remId))
      );
      if (docItems.length === 0) docItems = null;
      else docWeighted = calculateWeightedShield(docItems, weightedIsDuePredicate);
    }

    return { kb: kbWeighted, doc: docWeighted, allItems: allCardItems, docItems };
  }, [displayWeightedShield, showPriorityShield, useLightMode, rem, allPrioritizedCardInfo, weightedIsDuePredicate, scopeRemIds]);


  // The Priority popup's Queue Selection Odds panel: the joint universe is not
  // one the queue draws from, so it offers the card universe this queue does.
  const priorityOdds = useMemo(() => {
    if (!priorityReady || !displayWeightedShield || !allPrioritizedCardInfo) return undefined;
    const all = perCardUniverse(allPrioritizedCardInfo);
    const scope = scopeRemIds ? new Set(scopeRemIds) : null;
    return {
      kind: 'card' as const,
      allItems: all,
      docItems: scope ? all.filter((c) => scope.has(c.remId)) : null,
      isDuePredicate: weightedIsDuePredicate,
    };
  }, [priorityReady, displayWeightedShield, allPrioritizedCardInfo, scopeRemIds, weightedIsDuePredicate]);

  // --- 🔌 ON-DEMAND PATH (Light Mode OR Full Mode fallback when cache not ready) ---
  const lightCardInfo = useTrackerPlugin(async (rp) => {
    if (!rem) return null;
    // Skip on-demand only when the cache-based path already found THIS rem
    if (cardInfo) {
      return null;
    }
    // console.log('[CardInfoBar] Using on-demand path (useLightMode:', useLightMode, ', cardInfo:', !!cardInfo, ')');

    const pendingInfo = getPendingCacheUpdate(rem._id);
    if (pendingInfo) {
      return pendingInfo;
    }

    return await getCardPriority(rp, rem);
  }, [useLightMode, rem, refreshSignal, cardInfo]);

  const isIncRem = useTrackerPlugin(async (_rp) => {
    if (!rem) return false;
    return await rem.hasPowerup(powerupCode);
  }, [rem]);

  // --- 🔌 COMBINE RESULTS ---
  // Prefer cache-based cardInfo; fall back to on-demand lightCardInfo (covers Light Mode + cache-not-ready).
  // A value a popup just saved overrides either until what was read is at least as new.
  const baseCardInfo = cardInfo || lightCardInfo;
  const pending = pendingCardPriorityFor(pendingCardPriority, rem?._id, baseCardInfo);
  const finalCardInfo = useMemo(
    () =>
      baseCardInfo && pending
        ? { ...baseCardInfo, priority: pending.priority, source: pending.source }
        : baseCardInfo,
    [baseCardInfo, pending]
  );

  // The cached kbPercentile was ranked with the old priority. Until the cache
  // catches up, place the new one in the same per-card universe so the colour
  // and the "% KB" move with the number.
  const estimatedKbPercentile = useMemo(() => {
    if (!rem || !cardInfo || !finalCardInfo || !allPrioritizedCardInfo) return undefined;
    if (finalCardInfo.priority === cardInfo.priority) return undefined;
    return estimateCardRemPercentile(allPrioritizedCardInfo, rem._id, finalCardInfo.priority);
  }, [rem, cardInfo, finalCardInfo, allPrioritizedCardInfo]);

  // While the Priority Shield is on screen, the written "% KB / % Doc" are on its
  // unified scale (IncRems + cards), so the card's rank and the shield's compare
  // directly. The ranking does not depend on the card, so it is built once per
  // cache version and scope, not per card.
  const unifiedRankings = useMemo(() => {
    if (!priorityReady || !allPrioritizedCardInfo) return null;
    const kb = unifiedRankingFor(allIncRems, allPrioritizedCardInfo);
    if (!scopeRemIds) return { kb, doc: null };
    const scope = new Set(scopeRemIds);
    const doc = buildUnifiedRanking(
      allIncRems.filter((r) => scope.has(r.remId)),
      allPrioritizedCardInfo.filter((c) => scope.has(c.remId))
    );
    return { kb, doc: doc.total > 0 ? doc : null };
  }, [priorityReady, allIncRems, allPrioritizedCardInfo, scopeRemIds]);

  const colorScale = usePriorityColorScale();

  // Detect whether the stats separator `|` has flex-wrapped to a new line.
  // CSS cannot observe line-breaks in a flex-wrap container, so we compare the
  // vertical position of the separator span against the stats div with a ResizeObserver.
  // The `|` stays in the DOM (opacity: 0 when hidden) so it's always measurable.
  const statsSepRef = React.useRef<HTMLSpanElement>(null);
  const statsContainerRef = React.useRef<HTMLDivElement>(null);
  const [statsSepVisible, setStatsSepVisible] = React.useState(true);

  React.useLayoutEffect(() => {
    const sep = statsSepRef.current;
    const stats = statsContainerRef.current;
    if (!sep || !stats) return;
    const sameRow = Math.abs(sep.getBoundingClientRect().top - stats.getBoundingClientRect().top) < 4;
    setStatsSepVisible(sameRow);
  }); // No deps — runs after every render so it catches the first render where refs are populated

  // Report the bar's height so the Beautiful queue can reserve exactly that much
  // room above the answer buttons (lib/card_info_bar_dock). 0 while it renders nothing.
  const rendersBar = !!(rem && finalCardInfo && !isIncrementalQueueActive);
  const barObserverRef = React.useRef<ResizeObserver | null>(null);
  const barRef = React.useCallback((el: HTMLDivElement | null) => {
    barObserverRef.current?.disconnect();
    barObserverRef.current = null;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      void reportCardInfoBarHeight(plugin, el.offsetHeight);
    });
    observer.observe(el);
    barObserverRef.current = observer;
  }, [plugin]);
  React.useEffect(() => {
    if (!rendersBar) void reportCardInfoBarHeight(plugin, 0);
  }, [plugin, rendersBar]);

  // Check isIncrementalQueueActive
  if (!rendersBar) {
    // console.log('[CardInfoBar] Early return — rem:', !!rem, ', finalCardInfo:', !!finalCardInfo,
    //   ', isIncrementalQueueActive:', isIncrementalQueueActive,
    //   ', cardInfo:', !!cardInfo, ', lightCardInfo:', !!lightCardInfo,
    //   ', useLightMode:', useLightMode,
    //   ', allPrioritizedCardInfo length:', allPrioritizedCardInfo?.length,
    //   ', sessionCache:', !!sessionCache);
    return null;
  }

  // KB percentile is read directly from the main cache, which is already fast.
  // Only show relative data when the cache is actually populated
  const cacheReady = !!(cardInfo && allPrioritizedCardInfo && allPrioritizedCardInfo.length > 0);
  // Card Shield on screen: ranked among cards. Priority Shield: among IncRems + cards.
  const shownKbPercentile = unifiedRankings
    ? unifiedPercentileAt(unifiedRankings.kb, finalCardInfo.priority) ?? undefined
    : (!useLightMode && cacheReady && cardInfo)
      ? (estimatedKbPercentile ?? cardInfo.kbPercentile)
      : undefined;
  const shownDocPercentile = unifiedRankings
    ? (unifiedRankings.doc ? unifiedPercentileAt(unifiedRankings.doc, finalCardInfo.priority) : null)
    : docPercentile;
  const kbPercentile = shownKbPercentile;
  const percentScaleTitle = unifiedRankings
    ? 'Rank among all IncRems and cards, the Priority Shield’s scale'
    : 'Rank among cards, the Card Shield’s scale';

  // The colour is the priority's, on the plugin-wide colour map.
  const priorityColor = colorScale || kbPercentile !== undefined
    ? colorForPriority(colorScale, finalCardInfo.priority, kbPercentile)
    : '#6b7280';

  // --- Check if current card is directly impacting (or within) the shield boundary ---
  // Pulse if the card's absolute priority is <= the shield value:
  // this covers both the exact shield card and intra-day relearning/learning-step
  // cards that reappear with a priority lower than (i.e. higher importance than) the shield.
  // The values on screen: the Card Shield, or the Priority Shield (IncRems + cards).
  type ShownValue = { absolute: number; percentile: number | undefined; title?: string };
  const fromUnified = (e: UnifiedShieldEntry | null, scope: string): ShownValue | null =>
    e && e.absolute !== null
      ? { absolute: e.absolute, percentile: e.percentile ?? undefined, title: priorityShieldTitle(e, scope) }
      : null;
  const shownKb: ShownValue | null = showPriorityShield
    ? fromUnified(shieldStatus?.unifiedKb ?? null, 'KB')
    : shieldStatus?.kb ?? null;
  const shownDoc: ShownValue | null = showPriorityShield
    ? fromUnified(shieldStatus?.unifiedDoc ?? null, 'Doc')
    : shieldStatus?.doc ?? null;
  // The Card Shield's own hover text says what clicking does; the Priority values carry their breakdown.
  const shieldSwitchTitle = showPriorityShield
    ? 'Priority Shield: IncRems and cards ranked together. Click to show the Card Shield (flashcards only).'
    : 'Card Shield: flashcards only. Click to show the Priority Shield (IncRems + cards).';

  const isKbShieldActive = shownKb != null && finalCardInfo.priority <= shownKb.absolute;
  const isDocShieldActive = shownDoc != null && finalCardInfo.priority <= shownDoc.absolute;
  const isAnyShieldActive = isKbShieldActive || isDocShieldActive;

  const toggleShield = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    void plugin.storage.setSession(flashcardBarShieldModeKey, showPriorityShield ? 'card' : 'priority');
  };

  // Weighted value of the shield on screen.
  const priorityWeighted = showPriorityShield && displayWeightedShield && shieldStatus?.unifiedKb?.weightedShield != null
    ? {
        kb: shieldStatus.unifiedKb.weightedShield,
        doc: shieldStatus.unifiedDoc?.weightedShield ?? null,
        allItems: shieldStatus.jointKb,
        docItems: shieldStatus.jointDoc && shieldStatus.jointDoc.length > 0 ? shieldStatus.jointDoc : null,
      }
    : null;


  const handleClick = async () => {
    if (!rem) return;
    await plugin.widget.openPopup('priority', { remId: rem._id });
  };

  const handleDebugClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!rem) return;
    await plugin.widget.openPopup('flashcard_repetition_history', {
      remId: rem._id,
      cardId: cardRepData?.cardId,
    });
  };

  return (
    // No vertical padding here: the spacing from the card above is host CSS
    // (lib/card_info_bar_dock), so the docked bar in the Beautiful queue has none.
    <div ref={barRef}>
      <div
        className="flex items-center justify-center gap-3 px-3 py-1.5"
        style={{
          position: 'relative',
          backgroundColor: 'var(--rn-clr-background-secondary)',
          border: '1px solid var(--rn-clr-border-primary)',
          borderLeft: `4px solid ${priorityColor}`,
          borderRadius: '8px',
          transition: 'background-color 0.15s',
          flexWrap: 'wrap',
          minHeight: '36px',
          paddingRight: isIncRem ? '44px' : undefined,
        }}
      >
        {isIncRem && (
          <img
            src="icon-toggle-inc.png"
            alt="Incremental Rem"
            style={{
              position: 'absolute',
              right: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '28px',
              height: '28px',
              opacity: 0.8
            }}
            title="This card is an Incremental Rem"
          />
        )}
        {/* Priority — clickable to open priority editor */}
        <div
          className="flex items-center gap-2"
          onClick={handleClick}
          style={{ cursor: 'pointer' }}
          title="Click to set priority (Opt+P)"
          onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.75'; }}
          onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
        >
          <span className="text-xs font-semibold" style={{ color: 'var(--rn-clr-content-secondary)' }}>Priority:</span>
          <PriorityBadge priority={finalCardInfo.priority} percentile={kbPercentile} compact useAbsoluteColoring={useLightMode || !cacheReady} source={finalCardInfo.source} isCardPriority={true} />
          {!useLightMode && cacheReady && kbPercentile !== undefined && (
            <span className="text-xs" style={{ color: 'var(--rn-clr-content-tertiary)' }} title={percentScaleTitle}>
              ({kbPercentile}% KB
              {shownDocPercentile !== undefined && shownDocPercentile !== null && `, ${shownDocPercentile}% Doc`})
            </span>
          )}
          {!useLightMode && cacheReady && !unifiedRankings && (docPercentile === undefined || docPercentile === null) && kbPercentile !== undefined && (
            <span
              className="text-sm opacity-60 cursor-help"
              title="Doc percentile will be recalculated when you start a new queue session"
            >
              ⟳
            </span>
          )}
        </div>

        {/* Shield — one at a time; a click switches Card ⇄ Priority for this session */}
        {displayPriorityShield && !useLightMode && cacheReady && shieldStatus && (
          <>
            <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>|</span>
            <div
              className="flex items-center gap-2"
              role="button"
              tabIndex={0}
              onClick={toggleShield}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleShield(e); } }}
              style={{ cursor: 'pointer', borderRadius: '4px', padding: '1px 4px' }}
              title={shieldSwitchTitle}
              onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.75'; }}
              onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
            >
              <span className="text-xs font-semibold flex items-center gap-1" style={{ color: 'var(--rn-clr-content-secondary)' }}>
                <span style={{
                  display: 'inline-flex',
                  animation: isAnyShieldActive ? 'shieldPulse 2s ease-in-out infinite' : 'none'
                }}><ShieldIcon kind={showPriorityShield ? 'priority' : 'card'} /></span>
                <span>{showPriorityShield ? 'Priority Shield:' : 'Card Shield:'}</span>
              </span>
              <div className="flex gap-3 text-xs" style={{ color: 'var(--rn-clr-content-tertiary)' }}>
                {([['KB', shownKb, isKbShieldActive], ['Doc', shownDoc, isDocShieldActive]] as const).map(([label, v, active]) =>
                  v && (
                    <span key={label} title={v.title} style={{
                      animation: active ? 'shieldTextGlow 2s ease-in-out infinite' : 'none',
                      fontWeight: active ? 700 : 'inherit',
                      color: active ? 'var(--rn-clr-blue)' : 'inherit'
                    }}>
                      {label}: <strong style={{ color: colorForPriority(colorScale, v.absolute, v.percentile) }}>{v.absolute}</strong>
                      {v.percentile !== undefined && ` (${v.percentile.toFixed(1)}%)`}
                    </span>
                  )
                )}
                {!shownKb && !shownDoc && (
                  showPriorityShield && !priorityReady
                    ? <span>…</span>
                    : <span title="No due item has been missed in this scope">✓ nothing missed</span>
                )}
              </div>
            </div>
            <style>{`
            @keyframes shieldPulse {
              0%, 100% { transform: scale(1); filter: drop-shadow(0 0 0px rgba(59, 130, 246, 0)); }
              50% { transform: scale(1.15); filter: drop-shadow(0 0 4px rgba(59, 130, 246, 0.6)); }
            }
            @keyframes shieldTextGlow {
              0%, 100% { filter: brightness(1); }
              50% { filter: brightness(1.3); text-shadow: 0 0 4px rgba(59, 130, 246, 0.3); }
            }
          `}</style>
          </>
        )}

        {/* Weighted Shield — of the shield on screen */}
        {displayWeightedShield && !useLightMode && cacheReady && allPrioritizedCardInfo && (priorityWeighted || weightedShieldStatus) && (
          <>
            <span style={{ color: 'var(--rn-clr-content-tertiary)' }}>|</span>
            {priorityWeighted ? (
              <WeightedShieldTooltip
                kbValue={priorityWeighted.kb}
                docValue={priorityWeighted.doc}
                allItems={priorityWeighted.allItems}
                isDuePredicate={isJointDue}
                docItems={priorityWeighted.docItems}
                itemLabel="Priority"
                odds={priorityOdds}
              />
            ) : weightedShieldStatus && (
              <WeightedShieldTooltip
                kbValue={weightedShieldStatus.kb}
                docValue={weightedShieldStatus.doc}
                allItems={weightedShieldStatus.allItems}
                isDuePredicate={weightedIsDuePredicate}
                docItems={weightedShieldStatus.docItems}
                itemLabel="Cards"
              />
            )}
          </>
        )}

        {/* Review Stats + FSRS DSR + Debug */}
        {(historyStats.reps > 0 || fsrsState) && (
          <>
            <span
              ref={statsSepRef}
              style={{
                color: 'var(--rn-clr-content-tertiary)',
                opacity: statsSepVisible ? 1 : 0,
                pointerEvents: 'none',
              }}
            >|</span>
            {/* Labels in the secondary colour, figures in the primary one: the
                tertiary grey is too faint for the numbers on a dark card. */}
            <style>{`.card-info-bar-stats strong { color: var(--rn-clr-content-primary); }`}</style>
            <div ref={statsContainerRef} className="card-info-bar-stats flex items-center gap-3" style={{ fontSize: '11px', color: 'var(--rn-clr-content-secondary)' }}>
              <span
                title={`Total number of gradeable repetitions.\n\nThe number in red parentheses — (${historyStats.lapses}) — is the number of lapses (AGAIN ratings).\n\nThe following number is the total time spent reviewing this card.\n\nThe card age is the time elapsed since the first repetition.\n\nThe cost is the average time spent reviewing this card per year.`}
                style={{ cursor: 'help' }}
              >
                <strong>{historyStats.reps}</strong> Reps <span style={{ color: '#ef4444' }}>({historyStats.lapses})</span>, ⏳ <strong>{historyStats.totalMinutes}</strong> min, <strong>{historyStats.cardAgeText}</strong> age{historyStats.costText && <>, 💰 <strong>{historyStats.costText}</strong></>}
              </span>

              {showFsrsDsr && fsrsState && fsrsTooltips && (
                <>
                  <span style={{ opacity: 0.4 }}>|</span>
                  {/* The label stacks over D·S·R, so the row only grows by this one small line. */}
                  <div className="flex flex-col items-center" style={{ lineHeight: 1.25 }}>
                    <CardSchedulerLabel cardId={cardRepData?.cardId} />
                    <span title={fsrsTooltips.dsr} style={{ cursor: 'help' }}>
                      D: <strong>{fsrsState.d.toFixed(2)}</strong>
                      {' · '}
                      S: <strong>{formatStabilityDays(fsrsState.s)}</strong> ({formatStabilityDays(fsrsState.daysSinceLastReview)} passed)
                      {' → '}
                      <strong>{formatStabilityDays(fsrsState.nextS.good)}</strong>
                      {/* Off the 90% default the stability is no longer the interval
                          that gets scheduled, so the real one is spelled out. */}
                      {usesCustomRetention && (
                        <> (int. <strong>{formatStabilityDays(fsrsState.nextInterval.good)}</strong>)</>
                      )}
                      {' · '}
                      R: <strong style={{ color: getRetrievabilityColor(fsrsState.r) }}>
                        {(fsrsState.r * 100).toFixed(1)}%
                      </strong>
                    </span>
                  </div>
                  {' · '}
                  <span title={fsrsTooltips.sInc} style={{ cursor: 'help' }}>
                    SInc: <strong>{fsrsState.sInc.good.toFixed(2)}×</strong>
                  </span>
                  {fsrsState.uFactor.good > 0 && (
                    <>
                      {' · '}
                      <span title={fsrsTooltips.uFactor} style={{ cursor: 'help' }}>
                        U-Factor: <strong>{fsrsState.uFactor.good.toFixed(2)}×</strong>
                        {/* Off the 90% default the interval no longer equals the
                            stability, so the textbook figure is shown alongside. */}
                        {usesCustomRetention && (
                          <> ({fsrsState.uFactorAtDefaultRetention.good.toFixed(2)}×)</>
                        )}
                      </span>
                    </>
                  )}
                </>
              )}

              <span
                role="button"
                style={{
                  cursor: 'pointer',
                  fontSize: '13px',
                  opacity: 0.5,
                  padding: '2px 4px',
                  borderRadius: '4px',
                  transition: 'opacity 0.15s, background-color 0.15s',
                }}
                onClick={handleDebugClick}
                onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.backgroundColor = 'var(--rn-clr-background-tertiary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.5'; e.currentTarget.style.backgroundColor = 'transparent'; }}
                title="Inspect full repetition history"
              >
                🔬
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

renderWidget(withHoverTips(CardInfoBar));
