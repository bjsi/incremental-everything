import { OpTimer } from '../op_timer';
import { cardLastSeenAt, cardTypeTag } from '../priority_review_document/cooling';
import { Card, PluginRem, RNPlugin, RemId } from '@remnote/plugin-sdk';
import { getIncrementalRemFromRem } from '../incremental_rem';
import { buildComprehensiveScope } from '../scope_helpers';
import { findClosestAncestorWithAnyPriority } from '../priority_inheritance';
import { syncPriorityBand } from '../priority_bands';
import dayjs from 'dayjs';
import {
  allCardPriorityInfoKey,
  defaultCardPriorityId,
  enableFlashcardPrioritisationId,
} from '../consts';
import {
  CardPriorityInfo,
  PrioritySource,
  CARD_PRIORITY_CODE,
  SOURCE_SLOT,
  LAST_UPDATED_SLOT,
} from './types';
import {
  getRawCardPriorityString,
  isHiddenSlotMigrated,
  rawCardPriorityReads,
  resolveRawCardPriority,
  writeRawCardPriority,
} from './slot_access';
import * as _ from 'remeda';
import { getIESetting } from '../settings';
import {
  PriorityChangeEvent,
  defaultEventForSource,
  recordCardPriorityChange,
} from '../priority_history';

/**
 * Whether a CardPriority tag may be written, given the source being recorded.
 *
 * The rule, enforced centrally in setCardPriority so no writer can miss it:
 *
 * - `manual` — always. The user set this priority deliberately, on one rem.
 * - `incremental` — always. The rem is (or descends from) an Incremental Rem
 *   whose priority it adopts; this is what Dismiss records, and the anchor it
 *   leaves behind is what preserves the priority once the IncRem is gone.
 * - `inherited` / `default` — only while flashcard prioritisation is on. These
 *   are the bulk-index writes: derivable at any time by walking ancestors, and
 *   materialising them KB-wide is precisely the cost the opt-in exists to avoid.
 *
 * Nothing is lost by refusing the last two. getCardPriority resolves an
 * untagged rem's value through findClosestAncestorWithPriority on every read, so
 * inheritance keeps working; what is skipped is only the physical tag that makes
 * it queryable in bulk (taggedRem -> cache -> shield, percentiles, Priority
 * Review Documents).
 */
export async function mayWriteCardPrioritySource(
  plugin: RNPlugin,
  source: PrioritySource
): Promise<boolean> {
  if (source === 'manual' || source === 'incremental') return true;
  return await getIESetting(plugin, enableFlashcardPrioritisationId);
}

/**
 * Find the closest ancestor with priority (either Incremental or CardPriority)
 * UPDATED: Uses the shared logic from priority_inheritance to ensure
 * Manual Card Priority > Inc Rem Priority > Inherited Card Priority
 */
async function findClosestAncestorWithPriority(
  plugin: RNPlugin,
  rem: PluginRem
): Promise<{ priority: number; source: 'incremental' | 'card'; anchored: boolean } | null> {
  const result = await findClosestAncestorWithAnyPriority(plugin, rem);

  if (result) {
    return {
      priority: result.priority,
      source: result.sourceType === 'IncRem' ? 'incremental' : 'card',
      anchored: result.anchored,
    };
  }

  return null;
}

/**
 * Get card priority info for a rem.
 * If no priority is set, it checks for inherited priority before returning a default state.
 *
 * Performance: when called from the cache builder for many rems, the caller can
 * pre-fetch all cards once via plugin.card.getAll() and pass the per-rem subset
 * via options.preloadedCards. This skips the per-rem rem.getCards() round-trip
 * (the most expensive call inside this function for large KBs).
 *
 * The slot reads are parallelized in a single Promise.all batch; reading
 * source/lastUpdated even when priorityValue ends up null is essentially free
 * (parallel cost is governed by the slowest call) and simplifies the flow.
 */
export async function getCardPriority(
  plugin: RNPlugin,
  rem: PluginRem,
  options?: { preloadedCards?: Card[] }
): Promise<CardPriorityInfo | null> {
  // Settle whether the deprecated visible slot is retired BEFORE reading it.
  //
  // rawCardPriorityReads skips that slot only when this realm already knows the
  // answer, and the flag starts unknown in every realm — so a realm that only
  // ever reads (a widget) used to consult the visible slot for its whole life.
  // That is not harmless: the migration deletes the visible property row without
  // clearing the value behind it, and a retired slot can still be read, so a rem
  // whose hidden value has since been cleared would resolve to a frozen
  // pre-migration number instead of its inherited one. Those leftovers cannot be
  // removed — a retired slot rejects writes, and registering it again binds the
  // code to a fresh slot definition that masks them rather than exposing them —
  // so not reading them is the only defence there is.
  //
  // Memoised in slot_access after the first call, so this costs one synced-storage
  // read per realm, not one per rem.
  await isHiddenSlotMigrated(plugin);
  const [hiddenRead, visibleRead] = rawCardPriorityReads(rem);
  const [cards, hiddenValue, visibleValue, source, lastUpdated] = await Promise.all([
    options?.preloadedCards !== undefined
      ? Promise.resolve(options.preloadedCards)
      : rem.getCards(),
    hiddenRead,
    visibleRead,
    rem.getPowerupProperty(CARD_PRIORITY_CODE, SOURCE_SLOT),
    rem.getPowerupProperty(CARD_PRIORITY_CODE, LAST_UPDATED_SLOT),
  ]);
  const priorityValue = resolveRawCardPriority(hiddenValue, visibleValue);

  const now = Date.now();
  const startOfToday = dayjs().startOf('day').valueOf();
  // `?? Infinity`: disabled cards have nextRepetitionTime === null, which maps to
  // Infinity and therefore never satisfies the <= now check. This implicitly excludes
  // disabled cards from due counts and, consequently, from Priority Review Documents
  // and the due-card-priority cache — without any explicit disabled-card filter.
  //
  // It does NOT cover paused decks: pausing keeps a card's nextRepetitionTime
  // intact (measured — see findings/CARD_STATE_REFERENCE.md), so the arithmetic alone
  // would count those cards as due. What saves this path is its source: `cards`
  // comes from `rem.getCards()`, which returns [] for a rem under a paused deck.
  // Paths fed by `card.getAll()` get no such protection and must consult
  // lib/paused_decks.ts — see buildInfoFromStore in ./cache.ts.
  const dueCards = cards.filter((card) => (card.nextRepetitionTime ?? Infinity) <= now).length;
  const dueCardsOverdue = cards.filter((card) => (card.nextRepetitionTime ?? Infinity) <= startOfToday).length;
  // Per-card nextRep, captured here so the Weighted Shield of Cards can be
  // bucketed per-card later without re-fetching every card.
  const cardsNextRep: (number | null)[] = cards.map((c) => c.nextRepetitionTime ?? null);
  // When each card was last shown, from the same cards — no extra read. Feeds
  // the Priority Queue's cooling (see CardPriorityInfo.cardsLastSeen).
  const cardsLastSeen: (number | null)[] = cards.map((c) => cardLastSeenAt(c as any));
  const cardsType = cards.map((c) => cardTypeTag((c as any).type));
  const cardsCreatedAt = cards.map((c) => (typeof (c as any).createdAt === 'number' ? (c as any).createdAt : null));

  if (priorityValue) {
    const parsedPriority = parseInt(priorityValue);
    const finalPriority = !isNaN(parsedPriority) ? parsedPriority : 50;

    return {
      remId: rem._id,
      priority: finalPriority,
      source: (source as PrioritySource) || 'default',
      lastUpdated: parseInt(lastUpdated) || now,
      cardCount: cards.length,
      dueCards,
      dueCardsOverdue,
      cardsNextRep,
      cardsLastSeen,
      cardsType,
      cardsCreatedAt,
    };
  } else {
    const ancestorPriority = await findClosestAncestorWithPriority(plugin, rem);

    if (ancestorPriority) {
      return {
        remId: rem._id,
        priority: ancestorPriority.priority,
        source: 'inherited' as PrioritySource,
        lastUpdated: 0,
        cardCount: cards.length,
        dueCards,
        dueCardsOverdue,
        cardsNextRep,
        cardsLastSeen,
        cardsType,
        cardsCreatedAt,
      };
    }

    const defaultPriority = await getIESetting(plugin, defaultCardPriorityId);
    return {
      remId: rem._id,
      priority: defaultPriority,
      source: 'default' as PrioritySource,
      lastUpdated: 0,
      cardCount: cards.length,
      dueCards,
      dueCardsOverdue,
      cardsNextRep,
      cardsLastSeen,
      cardsType,
      cardsCreatedAt,
    };
  }
}

/**
 * Lightweight version of getCardPriority that only resolves the priority value (including inheritance).
 * Does NOT fetch cards or calculate counts, making it suitable for fast-path rendering.
 */
export async function getCardPriorityValue(
  plugin: RNPlugin,
  rem: PluginRem
): Promise<number> {
  // Check direct slot first (hidden, then the pre-migration visible one)
  const priorityValue = await getRawCardPriorityString(rem);

  if (priorityValue) {
    const parsed = parseInt(priorityValue);
    return !isNaN(parsed) ? parsed : 50;
  }

  // Check inheritance
  const ancestorPriority = await findClosestAncestorWithPriority(plugin, rem);
  if (ancestorPriority) {
    return ancestorPriority.priority;
  }

  // Default
  return await getIESetting(plugin, defaultCardPriorityId);
}

export interface SetCardPriorityOptions {
  /**
   * What caused this change, for the rem's priority history. Defaults to the
   * source-derived event ('incremental' / 'inherited' / 'default'), which is
   * exactly right for the automatic writers; every deliberate gesture — the
   * popup, Quick Priority, the batch tools — passes its own.
   */
  event?: PriorityChangeEvent;
  /**
   * Skip the history append entirely.
   *
   * For writers that are restating a value rather than changing it and would
   * otherwise pay a read per rem for a row that {@link foldPriorityHistory}
   * would discard anyway. Not a way to hide a real change.
   */
  skipHistory?: boolean;
  /** The rem was created by the caller a moment ago, so it cannot have the powerup yet. Saves a read. */
  isNewRem?: boolean;
  /** Receives this write's steps, for a command timing itself. */
  timer?: OpTimer;
}

/**
 * Set card priority.
 *
 * Also the single place a CardPriority change is RECORDED. Every writer already
 * had to come through here (that is what makes the band sync below reliable),
 * so the history slot gets the same guarantee for free: no call site can change
 * a priority without leaving a trace of what changed it.
 */
export async function setCardPriority(
  plugin: RNPlugin,
  rem: PluginRem,
  priority: number,
  source: PrioritySource,
  knownHasPowerup: boolean = false,
  options?: SetCardPriorityOptions
): Promise<void> {
  // Single enforcement point for the source rule — see mayWriteCardPrioritySource.
  // Refusing here rather than at each call site means a new writer cannot forget,
  // and the derivable sources ('inherited'/'default') never materialise a tag
  // while flashcard prioritisation is off.
  if (!(await mayWriteCardPrioritySource(plugin, source))) {
    console.debug(
      `[CardPriority] skipped '${source}' write on ${rem._id} — flashcard prioritisation is off`
    );
    return;
  }

  const hasPowerup =
    knownHasPowerup || (!options?.isNewRem && (await rem.hasPowerup(CARD_PRIORITY_CODE)));
  if (!hasPowerup) {
    await rem.addPowerup(CARD_PRIORITY_CODE);
  }
  options?.timer?.lap('addCardPriority');

  // Parallelize the property updates for maximum speed (Fire and Forget style).
  // The value goes through writeRawCardPriority, which writes the hidden slot and
  // — only while this KB is un-migrated — the visible one as well, so hand edits
  // of the Priority row keep working until the rows are actually removed.
  await Promise.all([
    writeRawCardPriority(plugin, rem, priority.toString()),
    rem.setPowerupProperty(CARD_PRIORITY_CODE, SOURCE_SLOT, [source]),
    rem.setPowerupProperty(CARD_PRIORITY_CODE, LAST_UPDATED_SLOT, [Date.now().toString()])
  ]);
  options?.timer?.lap('slots');

  // Record what just happened. Deliberately AFTER the value write and not folded
  // into the Promise.all above: it reads the existing history first, and a
  // failure here must not be able to take the priority write down with it
  // (recordCardPriorityChange swallows its own errors for the same reason).
  //
  // `hadPowerup: hasPowerup` is what keeps the KB-wide inherited/default index
  // cheap — a rem being tagged for the first time cannot have a history, so the
  // append skips its read and writes a single-entry array.
  if (!options?.skipHistory) {
    await recordCardPriorityChange(rem, {
      priority,
      source,
      // An unnamed write onto a rem that was not tagged a moment ago IS the
      // initial tagging; an unnamed write onto an already-tagged rem is
      // described by its source. A caller that named its gesture keeps it
      // either way — the popup labels the oldest row as the origin regardless,
      // so nothing is lost by recording that the origin was, say, the Alt+P
      // popup rather than a bare tag.
      event: options?.event ?? (hasPowerup ? defaultEventForSource(source) : 'tagged'),
      hadPowerup: hasPowerup,
    });
  }

  options?.timer?.lap('history');

  // Keep the table-cell badge in step. Static import: a dynamic import() here
  // emits a chunk the RemNote index sandbox cannot evaluate ("Cannot use
  // 'import.meta' outside a module"). priority_bands only pulls constants from
  // card_priority/types, so there is no cycle to dodge. syncPriorityBand writes
  // nothing when the band is already correct, so this cannot loop.
  try {
    await syncPriorityBand(plugin, rem);
  } catch (err) {
    console.error('[CardPriority] band sync failed', err);
  }
  options?.timer?.lap('band');
}

/**
 * Automatically assign priority to cards based on context.
 *
 * IMPORTANT: Each branch must check whether the existing priority already
 * matches (value + source) before calling setCardPriority. Writing without
 * this guard updates LAST_UPDATED_SLOT with Date.now(), which modifies the
 * Rem and re-fires GlobalRemChanged — creating an infinite ~1 s loop.
 */
export async function autoAssignCardPriority(plugin: RNPlugin, rem: PluginRem): Promise<number> {
  const existingPriority = await getCardPriority(plugin, rem);

  if (existingPriority && (existingPriority.source === 'manual' || existingPriority.source === 'incremental')) {
    return existingPriority.priority;
  }

  const incRemInfo = await getIncrementalRemFromRem(plugin, rem);
  if (incRemInfo) {
    // Skip write if already up-to-date (prevents infinite GlobalRemChanged loop)
    if (existingPriority && existingPriority.source === 'incremental' && existingPriority.priority === incRemInfo.priority) {
      return incRemInfo.priority;
    }
    await setCardPriority(plugin, rem, incRemInfo.priority, 'incremental');
    return incRemInfo.priority;
  }

  const ancestorPriority = await findClosestAncestorWithPriority(plugin, rem);

  if (ancestorPriority) {
    // Skip write if already up-to-date (prevents infinite GlobalRemChanged loop).
    // Untagged rems with matching inherited priority intentionally stay untagged: the
    // widget already falls back to getCardPriority() (which returns the inherited value
    // with lastUpdated: 0) when there's no cache entry, and the deferred batch still
    // pushes them into the cache by remId regardless of tag status. Force-tagging on
    // every ambient edit causes a write storm in the GlobalRemChanged listener.
    if (existingPriority && existingPriority.source === 'inherited' && existingPriority.priority === ancestorPriority.priority) {
      return ancestorPriority.priority;
    }
    await setCardPriority(plugin, rem, ancestorPriority.priority, 'inherited');
    return ancestorPriority.priority;
  }

  if (existingPriority && existingPriority.source === 'inherited') {
    return existingPriority.priority;
  }

  const defaultPriority = await getIESetting(plugin, defaultCardPriorityId);
  // Skip write if already up-to-date (prevents infinite GlobalRemChanged loop).
  // Untagged rems with matching default priority intentionally stay untagged: the widget
  // falls back to getCardPriority() and the deferred batch still pushes them into the
  // cache by remId regardless of tag status.
  if (existingPriority && existingPriority.source === 'default' && existingPriority.priority === defaultPriority) {
    return defaultPriority;
  }
  await setCardPriority(plugin, rem, defaultPriority, 'default');
  return defaultPriority;
}

/**
 * Calculate what the priority should be without actually saving it
 * Used for optimization to avoid unnecessary updates
 *
 * `orphaned` is set on an 'inherited' result that has no anchor above it: no
 * ancestor holds a manual/incremental card priority or is an Incremental Rem,
 * so the value is either the rem's own leftover or copied from an ancestor that
 * is itself an orphan. The value is still returned unchanged (inheritance is
 * sticky by design); the flag only lets the bulk update offer a reset.
 */
export async function calculateNewPriority(
  plugin: RNPlugin,
  rem: PluginRem,
  existingPriority: CardPriorityInfo | null = null
): Promise<{ priority: number; source: PrioritySource; orphaned?: boolean }> {
  if (existingPriority && (existingPriority.source === 'manual' || existingPriority.source === 'incremental')) {
    return { priority: existingPriority.priority, source: existingPriority.source };
  }

  const incRemInfo = await getIncrementalRemFromRem(plugin, rem);
  if (incRemInfo) {
    return { priority: incRemInfo.priority, source: 'incremental' };
  }

  const ancestorPriority = await findClosestAncestorWithPriority(plugin, rem);

  if (ancestorPriority) {
    return {
      priority: ancestorPriority.priority,
      source: 'inherited',
      ...(ancestorPriority.anchored ? {} : { orphaned: true }),
    };
  }

  if (existingPriority && existingPriority.source === 'inherited') {
    return { priority: existingPriority.priority, source: 'inherited', orphaned: true };
  }

  const defaultPriority = await getIESetting(plugin, defaultCardPriorityId);
  return { priority: defaultPriority, source: 'default' };
}


/**
 * Get all due cards with priorities from a scope (used in priorityReviewDocument.ts)
 * OPTIMIZED VERSION - Uses the pre-built cache for maximum speed
 * 
 * NOTE: This function no longer fetches actual card objects via rem.getCards()
 * because the `cards` array in the return value is NOT used by any caller.
 * The callers only use `rem`, `priority`, and `source` from the results.
 * This optimization:
 * 1. Eliminates the SDK inconsistency where rem.getCards() sometimes returns []
 * 2. Significantly improves performance by avoiding N API calls
 */
export async function getDueCardsWithPriorities(
  plugin: RNPlugin,
  scopeRem: PluginRem | null,
  includeNonPrioritized: boolean = true,
  precomputedScopeIds?: Set<RemId>,
  /**
   * Cards already read with `card.getAll()` by the caller. Only the cache-less
   * path uses them, so a Light Mode refresh that needs every card for its drain
   * and cooling as well pays for one full read instead of two.
   */
  preloadedCards?: any[]
): Promise<
  Array<{
    rem: PluginRem;
    cards: any[];  // Always empty - kept for type compatibility
    priority: number;
    source: PrioritySource;
  }>
> {
  console.log(`[getDueCardsWithPriorities] Starting OPTIMIZED cache-based gathering (no rem.getCards)...`);
  const startTime = Date.now();

  const results: Array<{
    rem: PluginRem;
    cards: any[];
    priority: number;
    source: PrioritySource;
  }> = [];

  const allCardInfos = await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey);

  if (!allCardInfos || allCardInfos.length === 0) {
    console.warn(`[getDueCardsWithPriorities] Cache is empty! Consider running cache build first.`);
    return getDueCardsWithPrioritiesSlow(plugin, scopeRem, includeNonPrioritized, precomputedScopeIds, preloadedCards);
  }

  console.log(`[getDueCardsWithPriorities] Cache loaded: ${allCardInfos.length} card priority entries`);

  const priorityMap = new Map<RemId, CardPriorityInfo>();
  allCardInfos.forEach((info) => priorityMap.set(info.remId, info));

  let scopeRemIds: Set<RemId>;

  if (precomputedScopeIds) {
    scopeRemIds = precomputedScopeIds;
    console.log(`[getDueCardsWithPriorities] Reusing precomputed scope: ${scopeRemIds.size} unique rems`);
  } else if (scopeRem) {
    console.log(`[getDueCardsWithPriorities] Gathering comprehensive scope...`);
    scopeRemIds = await buildComprehensiveScope(plugin, scopeRem._id);
    console.log(`[getDueCardsWithPriorities] Comprehensive scope contains ${scopeRemIds.size} unique rems`);
  } else {
    scopeRemIds = new Set(allCardInfos.map((info) => info.remId));
    console.log(`[getDueCardsWithPriorities] Using full KB scope: ${scopeRemIds.size} rems`);
  }

  let processedCount = 0;
  let dueCardsCount = 0;

  for (const remId of scopeRemIds) {
    const cardInfo = priorityMap.get(remId);

    if (!cardInfo) {
      // Rem not in cache - skip if not including non-prioritized
      // NOTE: We no longer call rem.getCards() here to check for cards
      // Instead, we trust the cache which is built from plugin.card.getAll()
      if (includeNonPrioritized) {
        // For non-prioritized rems, we'd need to check if they have cards
        // But since the cache is built from plugin.card.getAll(), any rem with cards
        // should already be in the cache. If it's not, it likely doesn't have cards.
        // We skip the expensive rem.getCards() call here.
      }
      continue;
    }

    // Use dueCards count from cache instead of fetching and filtering cards
    if (cardInfo.dueCards > 0) {
      dueCardsCount++;

      const rem = await plugin.rem.findOne(remId);
      if (!rem) continue;

      // Push result with empty cards array - callers don't use it
      results.push({
        rem,
        cards: [],  // Empty - not used by callers
        priority: cardInfo.priority,
        source: cardInfo.source,
      });

      processedCount++;
    }
  }

  const elapsedTime = Date.now() - startTime;
  console.log(`[getDueCardsWithPriorities] OPTIMIZED completion:`);
  console.log(`[getDueCardsWithPriorities]  - Processed ${processedCount} rems with due cards`);
  console.log(`[getDueCardsWithPriorities]  - Found ${results.length} rems with due cards to include`);
  console.log(`[getDueCardsWithPriorities]  - Time elapsed: ${elapsedTime}ms`);
  if (processedCount > 0) {
    console.log(`[getDueCardsWithPriorities]  - Average time per rem: ${(elapsedTime / processedCount).toFixed(2)}ms`);
  }

  return results;
}

/**
 * Cache-less path for gathering due cards with their priorities.
 *
 * NOT merely a degraded fallback: it is the ONLY path on mobile and in the web
 * browser, where Light Mode never builds the card-priority cache yet users still
 * rely on card priorities. Priority Review Documents there depend on this.
 *
 * It needs KB-wide data — due-card counts for every rem in scope, where the scope
 * can be the whole knowledge base — so plugin.card.getAll() is the right call
 * here, unlike the per-rem questions elsewhere that were answered with it. It
 * runs once per user-initiated document build, not on any interactive path.
 *
 * The one case it must not serve is flashcard prioritisation being switched off.
 * The cache is then empty by design, so cache-emptiness alone would route every
 * such build straight into a full card-database load — to build a flashcard
 * section for a user who opted out, whose autoAssignCardPriority writes the
 * source rule would refuse anyway. Flashcards in Priority Review Documents are
 * listed in that setting's own description as part of what it enables.
 *
 * Guarded here, at the owner of the getAll, rather than at the caller: six
 * cascade triggers taught us that per-call-site gating is the kind that gets
 * missed when a seventh caller appears.
 */
async function getDueCardsWithPrioritiesSlow(
  plugin: RNPlugin,
  scopeRem: PluginRem | null,
  includeNonPrioritized: boolean = true,
  precomputedScopeIds?: Set<RemId>,
  preloadedCards?: any[]
): Promise<
  Array<{
    rem: PluginRem;
    cards: any[];
    priority: number;
    source: PrioritySource;
  }>
> {
  if (!(await getIESetting(plugin, enableFlashcardPrioritisationId))) {
    console.log(
      '[getDueCardsWithPrioritiesSlow] Skipped — flashcard prioritisation is off, so no card ' +
        'database load. Incremental Rems are unaffected.'
    );
    return [];
  }

  console.log(`[getDueCardsWithPrioritiesSlow] Starting fallback gathering...`);

  const results: Array<{
    rem: PluginRem;
    cards: any[];
    priority: number;
    source: PrioritySource;
  }> = [];

  // Get all cards once using the reliable plugin.card.getAll() — unless the
  // caller already paid for that read.
  const allCards = preloadedCards ?? (await plugin.card.getAll());
  const now = Date.now();

  // Build a map of remId -> due card count.
  // Disabled cards (nextRepetitionTime === null → Infinity) are excluded implicitly.
  const remDueCardCount = new Map<RemId, number>();
  for (const card of allCards) {
    if ((card.nextRepetitionTime ?? Infinity) <= now) {
      remDueCardCount.set(card.remId, (remDueCardCount.get(card.remId) || 0) + 1);
    }
  }

  console.log(`[getDueCardsWithPrioritiesSlow] Found ${remDueCardCount.size} rems with due cards`);

  let remsToCheckIds: Set<RemId>;

  if (precomputedScopeIds) {
    remsToCheckIds = precomputedScopeIds;
    console.log(`[getDueCardsWithPrioritiesSlow] Reusing precomputed scope: ${remsToCheckIds.size} unique rems`);
  } else if (scopeRem) {
    console.log(`[getDueCardsWithPrioritiesSlow] Starting comprehensive scope gathering...`);
    remsToCheckIds = await buildComprehensiveScope(plugin, scopeRem._id);
    console.log(`[getDueCardsWithPrioritiesSlow] Comprehensive scope: ${remsToCheckIds.size} unique rems`);
  } else {
    // Full KB scope - use all rems that have due cards
    remsToCheckIds = new Set(remDueCardCount.keys());
    console.log(`[getDueCardsWithPrioritiesSlow] Using full KB scope: ${remsToCheckIds.size} rems with due cards`);
  }

  // Filter to only rems that have due cards
  const remsWithDueCards = Array.from(remsToCheckIds).filter(remId => remDueCardCount.has(remId));
  console.log(`[getDueCardsWithPrioritiesSlow] ${remsWithDueCards.length} rems in scope have due cards`);

  for (const remId of remsWithDueCards) {
    const rem = await plugin.rem.findOne(remId);
    if (!rem) continue;

    let priorityInfo = await getCardPriority(plugin, rem);

    if (!priorityInfo && includeNonPrioritized) {
      await autoAssignCardPriority(plugin, rem);
      priorityInfo = await getCardPriority(plugin, rem);
    }

    if (priorityInfo || includeNonPrioritized) {
      results.push({
        rem,
        cards: [],  // Empty - not used by callers
        priority: priorityInfo?.priority ?? 100,
        source: priorityInfo?.source ?? 'default',
      });
    }
  }

  console.log(`[getDueCardsWithPrioritiesSlow] Complete. Found ${results.length} rems with due cards.`);
  return results;
}


/**
 * Recalculates inherited priorities for an entire tree dynamically.
 * Highly optimized for batch operations where multiple ancestors changed.
 */
export async function recalculateTreeInheritance(
  plugin: RNPlugin,
  rootRem: PluginRem
): Promise<number> {
  return recalculateTreeInheritanceBatch(plugin, [rootRem]);
}

/**
 * Batch form of recalculateTreeInheritance: cascades from MANY roots in a single pass.
 *
 * Why this exists: bulk flows — batch card priority over a tag, batch IncRem
 * priority, interval batch save — produce one cascade root per modified rem
 * (hundreds of them). Running them one at a time repeated the whole setup per
 * root; a 625-rem batch cost ~17 minutes of background cascades, nearly all of it
 * repeated plugin.card.getAll() calls back when this function used one.
 *
 * Here the has-cards index and the defaultCardPriority setting are resolved ONCE,
 * and the union of all roots' descendants is deduplicated before the walk —
 * overlapping subtrees (common when the selection is a tag's members) are visited
 * a single time.
 *
 * @param onProgress optional callback invoked as descendant batches complete, so
 *   long-running bulk cascades can report progress instead of going silent.
 */
export async function recalculateTreeInheritanceBatch(
  plugin: RNPlugin,
  rootRems: PluginRem[],
  onProgress?: (done: number, total: number) => void
): Promise<number> {
  if (rootRems.length === 0) return 0;

  // Union of every root's descendants, deduplicated by rem id. Roots frequently
  // share subtrees (or are each other's descendants) in bulk operations, and
  // walking a rem twice is pure waste — the second pass finds the value already
  // correct and does nothing.
  const descendantsById = new Map<string, PluginRem>();
  for (const rootRem of rootRems) {
    const descendants = await rootRem.getDescendants();
    for (const d of descendants) {
      if (!descendantsById.has(d._id)) descendantsById.set(d._id, d);
    }
  }
  const descendants = [...descendantsById.values()];

  // Fast path: roots with no descendants at all (e.g. freshly-created leaf
  // extracts) have nothing to cascade into, so skip the has-cards work below.
  // This used to be the difference between a new-IncRem save costing seconds and
  // costing nothing, back when that work was a full plugin.card.getAll().
  if (descendants.length === 0) {
    return 0;
  }

  // Which descendants own flashcards. This used to call plugin.card.getAll() and
  // reduce the whole card database to a set of rem ids — a ~29s cost per cascade
  // on a large library, paid on the interactive editing path, to answer a
  // question about a handful of rems.
  //
  // Preferred source: the card-priority cache, which is itself built from one
  // getAll() at startup and therefore carries identical semantics (disabled
  // cards and paused decks included). Costs one session read.
  //
  // The cache is absent in Light Mode and incomplete until its deferred phase
  // finishes; the loop below then falls back to per-rem rem.getCards(). That
  // under-reports rems whose cards are all disabled or in a paused deck, and the
  // error direction is the safe one: fewer rems are tagged, never more, so it
  // cannot recreate the rogue-tag bug the guard below exists to prevent.
  // Disabled cards are excluded from due counts anyway (getCardPriority maps a
  // null nextRepetitionTime to Infinity). Paused-deck cards are NOT — they keep
  // a real nextRepetitionTime — so they are excluded only where the paused-deck
  // scan has been applied (./cache.ts). A stale tag on either changes nothing
  // visible.
  const cacheLoaded = await plugin.storage.getSession<boolean>('card_priority_cache_fully_loaded');
  const cachedInfos = cacheLoaded
    ? (await plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey)) || []
    : [];
  const remIdsWithCards: Set<string> | null = cacheLoaded
    ? new Set(cachedInfos.filter((i) => i.cardCount > 0).map((i) => i.remId))
    : null;

  // Hoisted out of the per-descendant loop: this is a constant for the whole walk.
  const defaultPriority = await getIESetting(plugin, defaultCardPriorityId);
  const { updateCardPriorityCache } = await import('./cache');

  let updatedCount = 0;
  const batchSize = 50;
  for (let i = 0; i < descendants.length; i += batchSize) {
    const batch = descendants.slice(i, i + batchSize);

    await Promise.all(batch.map(async (descendant) => {
      const incInfo = await getIncrementalRemFromRem(plugin, descendant);
      if (incInfo) return;

      // ROGUE-TAG GUARD (root cause fix):
      // Only touch descendants that genuinely own flashcards. getDescendants()
      // returns EVERYTHING in the subtree — tag slots, property values, list
      // items, chapter headers — and the old code refreshed/created cardPriority
      // on all of them (every one came back source 'inherited'/'default' from
      // getCardPriority, never null). That blanket walk is exactly how the rogue
      // tags spread (confirmed by the structure dump: dozens of card-less nodes
      // carrying source 'inherited'). Tagless card-less descendants inherit
      // dynamically via findClosestAncestorWithPriority() and need no physical
      // tag; card-less tagged rems are rogue artifacts the sanitizer removes —
      // we must not perpetuate them here.
      //
      // Fallback path fetches the cards to answer "has cards", then hands them to
      // getCardPriority as `preloadedCards` so they are not fetched twice — the
      // old code paid getAll() *and* a rem.getCards() inside getCardPriority for
      // every descendant it touched.
      let preloadedCards: Card[] | undefined;
      if (remIdsWithCards) {
        if (!remIdsWithCards.has(descendant._id)) return;
      } else {
        preloadedCards = await descendant.getCards();
        if (preloadedCards.length === 0) return;
      }

      const cardInfo = await getCardPriority(
        plugin,
        descendant,
        preloadedCards ? { preloadedCards } : undefined
      );
      if (!cardInfo || (cardInfo.source !== 'manual' && cardInfo.source !== 'incremental')) {
        const closerAncestor = await findClosestAncestorWithPriority(plugin, descendant);
        const targetPriority = closerAncestor ? closerAncestor.priority : defaultPriority;
        const targetSource = closerAncestor ? 'inherited' : 'default';

        if (!cardInfo || cardInfo.priority !== targetPriority || cardInfo.source !== targetSource) {
          await setCardPriority(plugin, descendant, targetPriority, targetSource, false, {
            event: 'cascade',
          });
          // We let the caller flush the cache updates
          await updateCardPriorityCache(plugin, descendant._id, false, undefined, { reason: 'cascade' });
          updatedCount++;
        }
      }
    }));

    onProgress?.(Math.min(i + batchSize, descendants.length), descendants.length);
  }
  return updatedCount;
}

export * from './types';
export * from './slot_access';
export * from './cache';
export * from './batch';
