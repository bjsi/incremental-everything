// widgets/card_info_bar_light.tsx
//
// The bar under a flashcard in Super Light Mode (lib/super_light.ts), registered in
// place of card_info_bar.
//
// RemNote mounts this slot again for every card, and each mount loads the widget's
// whole bundle. The full bar follows some twenty session keys and both caches; this
// one reads the Rem's own priority slots and shows the absolute value, and the review
// figures that come with the card it has to look up anyway. No percentile, no shield,
// no FSRS. Its imports are kept few on purpose: what is imported here is parsed on
// every card.
//
// It also says when the card is not the Card Cluster member RemNote loaded, so that
// the right Extra Card Details are shown (lib/cluster_extra_detail.ts).
//
// Two things it shares with the full bar, because other code depends on them:
//  - it broadcasts the card on screen (clusterVisibleCardId / clusterVisibleRemId),
//    which the session record, the true/false cluster styles and the multiple-choice
//    scissors read;
//  - it reports its height, so the dock (lib/card_info_bar_dock) can pin it above the
//    answer buttons.

import React from 'react';
import { AppEvents, renderWidget, usePlugin, useTrackerPlugin } from '@remnote/plugin-sdk';
import '../rn_theme_vars.css';
import { pendingCardPriorityKey } from '../lib/consts';
import { reportCardInfoBarHeight } from '../lib/card_info_bar_dock';
import { setClusterExtraDetailNeeded } from '../lib/cluster_extra_detail';
import { PendingCardPriority, pendingCardPriorityFor } from '../lib/card_priority/pending_priority';
import {
  isHiddenSlotMigrated,
  rawCardPriorityReads,
  resolveRawCardPriority,
} from '../lib/card_priority/slot_access';
import {
  CARD_PRIORITY_CODE,
  LAST_UPDATED_SLOT,
  PrioritySource,
  SOURCE_SLOT,
} from '../lib/card_priority/types';
import { computeReviewStats, ReviewStats } from '../lib/review_stats';
import { percentileToHslColor } from '../lib/utils';

/** How often the widget context is asked for the card, to follow Card Cluster members. */
const CLUSTER_POLL_MS = 500;

interface ShownPriority {
  remId: string;
  priority: number;
  source: PrioritySource;
  lastUpdated: number;
}

function CardInfoBarLight() {
  const plugin = usePlugin();

  // Inside a Card Cluster the slot stays mounted across the members and its context
  // keeps the first Rem; only the context's cardId moves on, with no QueueLoadCard.
  // Hence the poll, as in the full bar.
  const [current, setCurrent] = React.useState<{ remId?: string; cardId?: string; stats?: ReviewStats }>({});

  React.useEffect(() => {
    let mounted = true;
    let lastCardId: string | undefined;
    // The Rem of lastCardId, once looked up.
    let lastRemId: string | undefined;
    let lastClusterPair: string | undefined;

    const applyCardId = async (cardId: string) => {
      if (!mounted || cardId === lastCardId) return;
      lastCardId = cardId;
      lastRemId = undefined;
      const card = await plugin.card.findOne(cardId);
      if (!mounted || cardId !== lastCardId) return;
      lastRemId = card?.remId;
      setCurrent({
        remId: card?.remId,
        cardId,
        stats: card ? computeReviewStats(card.repetitionHistory, card.nextRepetitionTime) : undefined,
      });
    };

    // The context's remId is the member RemNote loaded, its cardId the one on screen.
    // Both from one context read: QueueLoadCard is ahead of the context.
    const applyCluster = async (loadedRemId: string | undefined, cardId: string) => {
      if (!mounted || !loadedRemId || !lastRemId || cardId !== lastCardId) return;
      const pair = `${loadedRemId}|${lastRemId}`;
      if (pair === lastClusterPair) return;
      lastClusterPair = pair;
      await setClusterExtraDetailNeeded(plugin, loadedRemId !== lastRemId);
    };

    const fromContext = async () => {
      try {
        const ctx: any = await plugin.widget.getWidgetContext().catch(() => null);
        if (!mounted || !ctx?.cardId) return;
        await applyCardId(ctx.cardId);
        await applyCluster(ctx.remId, ctx.cardId);
      } catch {
        /* the next tick asks again */
      }
    };
    void fromContext();

    const onLoadCard = (data: any) => {
      if (data?.cardId) void applyCardId(data.cardId);
    };
    plugin.event.addListener(AppEvents.QueueLoadCard, undefined, onLoadCard);
    const interval = setInterval(fromContext, CLUSTER_POLL_MS);

    return () => {
      mounted = false;
      clearInterval(interval);
      plugin.event.removeListener(AppEvents.QueueLoadCard, undefined, onLoadCard);
    };
  }, [plugin]);

  React.useEffect(() => {
    const { cardId, remId } = current;
    if (!cardId) return;
    void (async () => {
      try {
        await plugin.storage.setSession('clusterVisibleCardId', cardId);
        if (remId) await plugin.storage.setSession('clusterVisibleRemId', remId);
      } catch (err) {
        console.error('[CardInfoBarLight] could not broadcast the card on screen:', err);
      }
    })();
  }, [plugin, current.cardId, current.remId]);

  // The Rem's own slots. A tracker, so a priority changed while the card is up shows.
  const read = useTrackerPlugin(
    async (rp): Promise<ShownPriority | null> => {
      if (!current.remId) return null;
      const rem = await rp.rem.findOne(current.remId);
      if (!rem) return null;
      // Settles whether the retired visible slot is still worth asking (slot_access.ts).
      await isHiddenSlotMigrated(rp);
      const [hiddenRead, visibleRead] = rawCardPriorityReads(rem);
      const [hidden, visible, source, lastUpdated] = await Promise.all([
        hiddenRead,
        visibleRead,
        rem.getPowerupProperty(CARD_PRIORITY_CODE, SOURCE_SLOT).catch(() => null),
        rem.getPowerupProperty(CARD_PRIORITY_CODE, LAST_UPDATED_SLOT).catch(() => null),
      ]);
      const priority = parseInt(resolveRawCardPriority(hidden, visible) ?? '', 10);
      // No value of its own (it would come from an ancestor): nothing to show here.
      if (isNaN(priority)) return null;
      return {
        remId: rem._id,
        priority,
        source: (source as PrioritySource) || 'default',
        lastUpdated: parseInt(String(lastUpdated ?? ''), 10) || 0,
      };
    },
    [current.remId]
  );

  // What the priority popup has just saved, until the read above catches up.
  const pendingRaw = useTrackerPlugin(
    (rp) => rp.storage.getSession<PendingCardPriority>(pendingCardPriorityKey),
    []
  );
  // A read left over from the previous cluster member is not this card's.
  const base = read && read.remId === current.remId ? read : null;
  const pending = pendingCardPriorityFor(pendingRaw, current.remId, base);
  const shown = pending
    ? { priority: pending.priority, source: pending.source }
    : base
      ? { priority: base.priority, source: base.source }
      : null;

  const observerRef = React.useRef<ResizeObserver | null>(null);
  const barRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (!el) return;
      const observer = new ResizeObserver(() => {
        void reportCardInfoBarHeight(plugin, el.offsetHeight);
      });
      observer.observe(el);
      observerRef.current = observer;
    },
    [plugin]
  );
  const rendersBar = !!shown;
  React.useEffect(() => {
    if (!rendersBar) void reportCardInfoBarHeight(plugin, 0);
  }, [plugin, rendersBar]);

  if (!shown || !current.remId) return null;

  const remId = current.remId;
  const color = percentileToHslColor(shown.priority);
  const stats = current.stats && current.stats.reps > 0 ? current.stats : null;
  const setByHand = shown.source === 'manual' || shown.source === 'incremental';

  return (
    <div ref={barRef}>
      <div
        role="button"
        onClick={() => void plugin.widget.openPopup('priority', { remId })}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '2px 8px',
          minHeight: '36px',
          padding: '6px 12px',
          boxSizing: 'border-box',
          backgroundColor: 'var(--rn-clr-background-secondary)',
          border: '1px solid var(--rn-clr-border-primary)',
          borderLeft: `4px solid ${color}`,
          borderRadius: '8px',
          cursor: 'pointer',
        }}
      >
        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--rn-clr-content-secondary)' }}>
          Priority:
        </span>
        <span
          style={{
            fontSize: '12px',
            fontWeight: setByHand ? 800 : 600,
            padding: '2px 6px',
            borderRadius: '4px',
            minWidth: '36px',
            textAlign: 'center',
            fontVariantNumeric: 'tabular-nums',
            color: 'white',
            backgroundColor: color,
          }}
        >
          P{shown.priority}
        </span>
        {stats && (
          <span style={{ fontSize: '11px', color: 'var(--rn-clr-content-secondary)', whiteSpace: 'nowrap' }}>
            <strong>{stats.reps}</strong> Reps <span style={{ color: '#ef4444' }}>({stats.lapses})</span>
            {' · '}⏳ <strong>{stats.totalMinutes}</strong> min{' · '}
            <strong>{stats.cardAgeText}</strong> age
          </span>
        )}
      </div>
    </div>
  );
}

renderWidget(CardInfoBarLight);
