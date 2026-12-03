import { renderWidget, usePlugin, useTrackerPlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useRef, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { corpusWhy, FigureView, FIND_FIGURES, openInBrowser } from '../lib/corpus/figures';
import { corpusRequest } from '../lib/corpus';
import { corpusFigureViewKey } from '../lib/consts';
import { FloatingPosition, useFloatingWidgetDrag } from '../lib/floating_widget_drag';

const BAR = 34;
const MIN = { w: 360, h: 220 };
const chip = {
  height: 24,
  lineHeight: '24px',
  borderRadius: 6,
  border: 'none',
  cursor: 'pointer',
  background: 'rgba(255,255,255,0.14)',
  color: 'white',
  fontSize: 12,
  padding: '0 8px',
} as const;

/** The panel's first size: the image at its own size, at least doubled when small, within the screen. */
function firstSize(w: number, h: number) {
  const maxW = Math.round((window.screen?.availWidth ?? 1400) * 0.72);
  const maxH = Math.round((window.screen?.availHeight ?? 900) * 0.68);
  const scale = Math.min(maxW / w, maxH / h, Math.max(1, 900 / w));
  return { w: Math.max(MIN.w, Math.round(w * scale)), h: Math.max(MIN.h, Math.round(h * scale)) + BAR };
}

/**
 * A figure's image enlarged: opened by a click on the image shown under a figure Rem
 * (figure_reference_popup, through openFigureView). A floating panel sized to the image,
 * dragged by its bar and resized by its bottom-right corner. The preview shows at once and
 * the full image replaces it when the corpus provider sends it (`figure-image`). Zoom with
 * the buttons, `+`/`-`, the wheel with Ctrl/Cmd, or a click on the image; Esc closes.
 */
export function FigureViewPopup() {
  const plugin = usePlugin();
  const view = useTrackerPlugin((rp) => rp.storage.getSession<FigureView>(corpusFigureViewKey), []) as FigureView | undefined;
  const [floatingWidgetId, setFloatingWidgetId] = useState<string | null>(null);
  const [src, setSrc] = useState('');
  const [why, setWhy] = useState('');
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const positionRef = useRef<FloatingPosition | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const resizing = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    plugin.widget
      .getWidgetContext<WidgetLocation.FloatingWidget>()
      .then((ctx) => setFloatingWidgetId(ctx?.floatingWidgetId ?? null))
      .catch(() => {});
  }, [plugin]);
  useEffect(() => {
    if (view?.position) positionRef.current = { ...view.position };
  }, [view?.at]);
  const startDrag = useFloatingWidgetDrag(plugin, floatingWidgetId, positionRef);

  useEffect(() => {
    if (!view?.imageId) return;
    let alive = true;
    setSrc(view.thumb ?? '');
    setWhy('');
    setZoom(1);
    setSize(null);
    root.current?.focus();
    (async () => {
      try {
        const got = await corpusRequest<{ ok?: boolean; reason?: string; mime?: string; data?: string }>(
          plugin,
          'figure-image',
          { imageId: view.imageId },
          { timeoutMs: 60_000, capability: FIND_FIGURES }
        );
        if (!got.ok || !got.data || !/^image\//.test(got.mime ?? '')) throw new Error(got.reason || 'the provider sent no image');
        if (alive) setSrc(`data:${got.mime};base64,${got.data}`);
      } catch (e) {
        if (alive) setWhy(corpusWhy(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [view?.imageId, view?.at]);

  if (!view?.imageId) return null;

  const close = () => {
    const id = floatingWidgetId ?? view.floatId;
    if (id) void plugin.window.closeFloatingWidget(id);
  };
  const step = (by: number) => setZoom((z) => Math.min(6, Math.max(1, Math.round((z + by) * 4) / 4)));
  const box = size ?? { w: 520, h: 340 + BAR };

  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
        else if (e.key === '+' || e.key === '=') step(0.5);
        else if (e.key === '-') step(-0.5);
        else return;
        e.preventDefault();
      }}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) step(e.deltaY < 0 ? 0.25 : -0.25);
      }}
      style={{
        width: box.w,
        height: box.h,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        background: '#454759',
        borderRadius: 8,
        overflow: 'hidden',
        outline: 'none',
        position: 'relative',
        boxShadow: '0 6px 24px rgba(0,0,0,0.35)',
      }}
    >
      <div
        onPointerDown={startDrag}
        style={{ flex: 'none', height: BAR, display: 'flex', alignItems: 'center', gap: 6, padding: '0 6px 0 12px', color: 'white', fontSize: 12, cursor: 'move', touchAction: 'none', userSelect: 'none' }}
      >
        <span title={view.title} style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {view.title}
        </span>
        {why && <span style={{ opacity: 0.8 }}>preview only: {why}</span>}
        <button onClick={() => step(-0.5)} title="Zoom out (-)" style={chip}>−</button>
        <button onClick={() => step(0.5)} title="Zoom in (+)" style={chip}>+</button>
        {view.readerUrl && (
          <button onClick={() => openInBrowser(view.readerUrl!)} title="Open this figure in the corpus reader" style={chip}>
            Open in corpus ↗
          </button>
        )}
        <button onClick={close} title="Close (Esc)" style={chip}>✕</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', background: 'white' }}>
        {src ? (
          <img
            src={src}
            draggable={false}
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (w && h) setSize((s) => s ?? firstSize(w, h));
            }}
            onClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
            style={
              zoom === 1
                ? { width: '100%', height: '100%', objectFit: 'contain', cursor: 'zoom-in' }
                : { width: `${zoom * 100}%`, maxWidth: 'none', margin: 'auto', flexShrink: 0, cursor: 'zoom-out' }
            }
          />
        ) : (
          <span style={{ color: '#666', fontSize: 13, margin: 'auto' }}>{why || 'Loading the image…'}</span>
        )}
      </div>
      <div
        title="Drag to resize"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          resizing.current = { x: e.screenX, y: e.screenY, w: box.w, h: box.h };
        }}
        onPointerMove={(e) => {
          const from = resizing.current;
          if (!from) return;
          setSize({ w: Math.max(MIN.w, from.w + e.screenX - from.x), h: Math.max(MIN.h, from.h + e.screenY - from.y) });
        }}
        onPointerUp={() => (resizing.current = null)}
        onPointerCancel={() => (resizing.current = null)}
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 18,
          height: 18,
          cursor: 'nwse-resize',
          touchAction: 'none',
          background: 'linear-gradient(135deg, transparent 50%, rgba(69,71,89,0.9) 50%)',
        }}
      />
    </div>
  );
}

renderWidget(FigureViewPopup);
