import { ReactRNPlugin, RemId } from '@remnote/plugin-sdk';
import {
  seenRemInSessionKey,
  seenCardInSessionKey,
  currentScopeRemIdsKey,
  priorityCalcScopeRemIdsKey,
  priorityCalcScopeCompletenessKey,
  currentSubQueueIdKey,
  queueSessionCacheKey,
  incrementalQueueActiveKey,
  currentIncrementalRemTypeKey,
} from './consts';
import { IncrementalRem } from './incremental_rem';
import { QueueSessionCache } from './card_priority';

/**
 * Resets all queue-related session storage keys.
 * Called when exiting the queue or entering a new queue session.
 */
export async function resetQueueSession(plugin: ReactRNPlugin): Promise<void> {
  await plugin.storage.setSession(seenRemInSessionKey, []);
  await plugin.storage.setSession(seenCardInSessionKey, []);
  await plugin.storage.setSession(currentScopeRemIdsKey, null);
  await plugin.storage.setSession(priorityCalcScopeRemIdsKey, null);
  // Describes the scope above; must never outlive it.
  await plugin.storage.setSession(priorityCalcScopeCompletenessKey, null);
  await plugin.storage.setSession(currentSubQueueIdKey, null);
  await plugin.storage.setSession('effectiveScopeId', null);
  await plugin.storage.setSession('originalScopeId', null);
  await plugin.storage.setSession('isPriorityReviewDoc', null);
  await plugin.storage.setSession(queueSessionCacheKey, null);
  await plugin.storage.setSession('skipCardHistorySave', null);
  await plugin.storage.setSession('skipIncRemHistorySave', null);
  await plugin.storage.setSession(incrementalQueueActiveKey, false);
  await plugin.storage.setSession(currentIncrementalRemTypeKey, undefined);
}

/**
 * Clears only the seen items tracking for a new queue session.
 * Called when entering the queue to start with a clean slate.
 */
export async function clearSeenItems(plugin: ReactRNPlugin): Promise<void> {
  await plugin.storage.setSession(seenRemInSessionKey, []);
  await plugin.storage.setSession(seenCardInSessionKey, []);
  await plugin.storage.setSession(currentScopeRemIdsKey, null);
  await plugin.storage.setSession(priorityCalcScopeRemIdsKey, null);
  // Describes the scope above; must never outlive it.
  await plugin.storage.setSession(priorityCalcScopeCompletenessKey, null);
}

/**
 * Calculates the count of due Incremental Rems based on the current queue context.
 *
 * @param plugin Plugin instance
 * @param allIncRems All incremental rems in the knowledge base
 * @param sessionCache The pre-calculated session cache
 * @param isPriorityReviewDoc Whether this is a Priority Review Document
 * @param scopeForItemSelection The scope being used for item selection
 * @param performanceMode The mode in effect ('full' or 'light'), not the setting: on a
 *   phone or in the browser the setting can say Full while the plugin runs in Light Mode
 * @returns Count of due incremental rems to display
 */
export async function calculateDueIncRemCount(
  plugin: ReactRNPlugin,
  allIncRems: IncrementalRem[],
  sessionCache: QueueSessionCache,
  isPriorityReviewDoc: boolean,
  scopeForItemSelection: RemId | null,
  performanceMode: string
): Promise<number> {
  // Priority Review Docs always calculate from scope
  if (isPriorityReviewDoc) {
    const scope = new Set((await plugin.storage.getSession<RemId[]>(currentScopeRemIdsKey)) || []);
    return allIncRems.filter((rem) => scope.has(rem.remId) && Date.now() >= rem.nextRepDate).length;
  }

  // No scope means full KB
  if (!scopeForItemSelection) {
    return sessionCache.dueIncRemsInKB.length;
  }

  // Scoped queue - use cache in full mode, calculate in light mode
  if (performanceMode === 'full') {
    return sessionCache.dueIncRemsInScope.length;
  }

  // Light mode with scope - calculate manually
  const scope = new Set((await plugin.storage.getSession<RemId[]>(currentScopeRemIdsKey)) || []);
  return countDueIncRems(allIncRems, scope);
}

/**
 * How many of these Incremental Rems are due now; with a scope, only those in it.
 * The scope is a Set: with an array, every IncRem searched the whole document's ids.
 */
export function countDueIncRems(
  incRems: ReadonlyArray<{ remId: string; nextRepDate: number }>,
  scope?: ReadonlySet<string> | null,
  now: number = Date.now()
): number {
  let count = 0;
  for (const rem of incRems) {
    if (now >= rem.nextRepDate && (!scope || scope.has(rem.remId))) count++;
  }
  return count;
}
