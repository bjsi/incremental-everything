import { renderWidget, usePlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useRef, useState } from 'react';
import { corpusFigureHotspotKey } from '../lib/consts';
import { FIGURE_HOTSPOT_PX, openFigureOfRem } from '../lib/corpus/figure_links';

/** The spot leaves by itself when the mouse does not come onto it. */
const IDLE_MS = 2500;

/**
 * In the flashcard queue, over a figure pin the mouse has just come onto
 * (registerFigurePinClick): a small spot, a faint ring, that takes the click the queue would
 * keep to itself and opens the figure in the floating viewer. It closes when the mouse leaves.
 */
export function FigurePinHotspot() {
  const plugin = usePlugin();
  const [floatingWidgetId, setFloatingWidgetId] = useState<string | null>(null);
  const entered = useRef(false);
  const busy = useRef(false);

  const close = async (id = floatingWidgetId) => {
    if (id) await plugin.window.closeFloatingWidget(id).catch(() => {});
  };

  useEffect(() => {
    let id: string | null = null;
    plugin.widget
      .getWidgetContext<WidgetLocation.FloatingWidget>()
      .then((ctx) => {
        id = ctx?.floatingWidgetId ?? null;
        setFloatingWidgetId(id);
      })
      .catch(() => {});
    const timer = setTimeout(() => {
      if (!entered.current && !busy.current) void close(id);
    }, IDLE_MS);
    return () => clearTimeout(timer);
  }, [plugin]);

  const open = async () => {
    const spot = (await plugin.storage.getSession<{ remId: string }>(corpusFigureHotspotKey)) as { remId: string } | undefined;
    // The figure first, the spot after: closing the spot ends this widget and what it is doing.
    busy.current = true;
    try {
      if (spot?.remId) await openFigureOfRem(plugin, spot.remId);
    } finally {
      await close();
    }
  };

  return (
    <div
      title="Enlarge the figure"
      onMouseEnter={() => (entered.current = true)}
      onMouseMove={() => (entered.current = true)}
      onMouseLeave={() => {
        if (!busy.current) void close();
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        void open();
      }}
      style={{
        width: FIGURE_HOTSPOT_PX,
        height: FIGURE_HOTSPOT_PX,
        boxSizing: 'border-box',
        borderRadius: '50%',
        cursor: 'zoom-in',
        border: '1.5px solid rgba(59,130,246,0.55)',
        background: 'rgba(59,130,246,0.10)',
      }}
    />
  );
}

renderWidget(FigurePinHotspot);
