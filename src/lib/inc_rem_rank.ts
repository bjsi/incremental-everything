// lib/inc_rem_rank.ts
//
// An Incremental Rem's place among the Incremental Rems, for Light Mode.
//
// Full Mode ranks an item among IncRems and cards together, which takes the
// card-priority cache. Light Mode has no such cache, but it does hold the IncRem list,
// so an IncRem can still be ranked among its own kind: in the whole knowledge base
// and, inside a queue, in the document being practised.
//
// The figure is the one the queue's answer buttons show as "% KB" for the same Rem
// (calculateRelativePercentile on the same list), so the two agree.

import { calculateRelativePercentileAt } from './utils';

export interface IncRemRank {
  /** 0–100, one decimal; small means high priority. */
  percent: number;
  /** How many Incremental Rems it is ranked among, itself included. */
  total: number;
}

/**
 * The rank of `remId` at `priority` among `items`; with a scope, among those in it.
 *
 * A Rem missing from the list (just made incremental, not yet in the cache) is ranked
 * as if it were in it. With a scope it must belong to the scope: a Rem outside the
 * document has no place in it. Null when there is nothing to rank against.
 */
export function rankIncRemAmong(
  items: ReadonlyArray<{ remId: string; priority: number }> | null | undefined,
  remId: string | undefined,
  priority: number,
  scope?: ReadonlySet<string> | null
): IncRemRank | null {
  if (!items || !remId) return null;
  if (scope && !scope.has(remId)) return null;
  const universe = scope ? items.filter((item) => scope.has(item.remId)) : [...items];
  if (!universe.some((item) => item.remId === remId)) universe.push({ remId, priority });
  if (universe.length < 2) return null;
  const percent = calculateRelativePercentileAt(universe, remId, priority);
  return percent === null ? null : { percent, total: universe.length };
}
