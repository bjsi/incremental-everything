import { renderWidget, usePlugin, useTrackerPlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useRef, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { corpusWhy, fetchFigureImage, FigureView, openInBrowser } from '../lib/corpus/figures';
import { corpusFigureViewKey } from '../lib/consts';
import { FloatingPosition, useFloatingWidgetDrag } from '../lib/floating_widget_drag';
import { plainLatex, Tex } from '../lib/corpus/latex';

const BAR = 34;
const TABS = 30;
const colorOf = (group?: string) => (group === 'made' ? '#8B5CF6' : group === 'derived' ? '#F59E0B' : '#3B82F6');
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
function firstSize(w: number, h: number, chrome: number) {
  const maxW = Math.round((window.screen?.availWidth ?? 1400) * 0.72);
  const maxH = Math.round((window.screen?.availHeight ?? 900) * 0.68) - (chrome - BAR);
  const scale = Math.min(maxW / w, maxH / h, Math.max(1, 900 / w));
  return { w: Math.max(MIN.w, Math.round(w * scale)), h: Math.max(MIN.h, Math.round(h * scale)) + chrome };
}

/**
 * A figure's image enlarged: opened by a click on the image shown under a figure Rem
 * (figure_reference_popup, through openFigureView). A floating panel sized to the image,
 * dragged by its bar and resized by its bottom-right corner. The preview shows at once and
 * the full image replaces it when the corpus provider sends it (`figure-image`). Zoom with
 * the buttons, `+`/`-`, the wheel with Ctrl/Cmd, or a click on the image: the panel grows and
 * shrinks with the image. Esc closes.
 */
export function FigureViewPopup() {
  const plugin = usePlugin();
  const view = useTrackerPlugin((rp) => rp.storage.getSession<FigureView>(corpusFigureViewKey), []) as FigureView | undefined;
  const [floatingWidgetId, setFloatingWidgetId] = useState<string | null>(null);
  const [src, setSrc] = useState('');
  const [why, setWhy] = useState('');
  // The image's own proportions, its width as shown now, and the panel's size. The panel
  // follows the image ("+" and "-" resize both); the image follows the panel only once it fits
  // in it, so dragging the corner first clears the scrollbars and then enlarges the image.
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [shown, setShown] = useState(0);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const positionRef = useRef<FloatingPosition | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const resizing = useRef<{ x: number; y: number; w: number; h: number; follow: boolean } | null>(null);
  // The image shown: the one the viewer was opened at, or another of the figure chosen here.
  const [pick, setPick] = useState<string | null>(null);
  // The height of the description under the image, measured: with the bar and the row of
  // images it is the panel's height that is not the image's.
  const foot = useRef<HTMLDivElement>(null);
  const [footH, setFootH] = useState(0);
  const chromeBefore = useRef(0);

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

  useEffect(() => setPick(null), [view?.at]);
  const images = view?.images ?? [];
  const imageId = pick && images.some((im) => im.id === pick) ? pick : view?.imageId;
  const current = images.find((im) => im.id === imageId);
  const words = current?.description ?? view?.description ?? '';
  const chrome = BAR + (images.length > 1 ? TABS : 0) + footH;

  useEffect(() => {
    const el = foot.current;
    if (!el) return setFootH(0);
    const measure = () => setFootH(Math.ceil(el.getBoundingClientRect().height));
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [words, !!view?.imageId]);
  // The panel grows and shrinks by what the description takes, so the image keeps its size.
  useEffect(() => {
    const by = chrome - chromeBefore.current;
    chromeBefore.current = chrome;
    if (by) setSize((s) => (s ? { w: s.w, h: s.h + by } : s));
  }, [chrome]);

  useEffect(() => {
    if (!imageId || !view) return;
    let alive = true;
    setSrc((imageId === view.imageId ? view.thumb : undefined) ?? current?.thumb ?? '');
    setWhy('');
    setNatural(null);
    setShown(0);
    setSize(null);
    root.current?.focus();
    (async () => {
      try {
        const got = await fetchFigureImage(plugin, imageId);
        if (alive) setSrc(`data:${got.mime};base64,${got.data}`);
      } catch (e) {
        if (alive) setWhy(corpusWhy(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [imageId, view?.at]);

  if (!view?.imageId) return null;

  const close = () => {
    const id = floatingWidgetId ?? view.floatId;
    if (id) void plugin.window.closeFloatingWidget(id);
  };
  const box = size ?? { w: 520, h: 340 + chrome };
  const ratio = natural ? natural.h / natural.w : 0.6;
  // The most room the panel may take from where it sits, and the image width that fits a panel.
  const most = () => ({
    w: Math.max(MIN.w, (window.screen?.availWidth ?? 1400) - (positionRef.current?.left ?? 0) - 40),
    h: Math.max(MIN.h, (window.screen?.availHeight ?? 900) - (positionRef.current?.top ?? 0) - 140 - (chrome - BAR)),
  });
  const fitIn = (w: number, h: number) => Math.floor(Math.min(w, (h - chrome) / ratio));
  // "+" and "-": the image changes size and the panel is made to hold it, as far as the screen
  // allows; scrollbars come only past that.
  const zoomTo = (width: number) => {
    const w = Math.round(Math.min(Math.max(width, 160), (natural?.w ?? 2000) * 8));
    const room = most();
    setShown(w);
    setSize({ w: Math.min(Math.max(w, MIN.w), room.w), h: Math.min(Math.max(Math.ceil(w * ratio), MIN.h), room.h) + chrome });
  };
  const step = (factor: number) => zoomTo((shown || fitIn(box.w, box.h)) * factor);
  const overflowing = shown > box.w + 1 || Math.ceil(shown * ratio) > box.h - chrome + 1;

  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
        else if (e.key === '+' || e.key === '=') step(1.25);
        else if (e.key === '-') step(0.8);
        else return;
        e.preventDefault();
      }}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) step(e.deltaY < 0 ? 1.1 : 1 / 1.1);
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
        <span title={plainLatex(view.title ?? '')} style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <Tex text={view.title} />
        </span>
        {why && <span style={{ opacity: 0.8 }}>preview only: {why}</span>}
        <button onClick={() => step(0.8)} title="Zoom out (-)" style={chip}>−</button>
        <button onClick={() => step(1.25)} title="Zoom in (+)" style={chip}>+</button>
        {view.readerUrl && (
          <button onClick={() => openInBrowser(view.readerUrl!)} title="Open this figure in the corpus reader" style={chip}>
            Open in corpus ↗
          </button>
        )}
        <button onClick={close} title="Close (Esc)" style={chip}>✕</button>
      </div>
      {images.length > 1 && (
        <div style={{ flex: 'none', height: TABS, display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px', overflow: 'hidden' }}>
          {images.map((im) => (
            <button
              key={im.id}
              onClick={() => setPick(im.id)}
              title={`Show the ${im.label.toLowerCase()} image`}
              style={{
                ...chip,
                height: 22,
                lineHeight: '20px',
                whiteSpace: 'nowrap',
                border: `1px solid ${colorOf(im.group)}`,
                background: im.id === imageId ? colorOf(im.group) : 'transparent',
              }}
            >
              {im.label}
            </button>
          ))}
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', background: 'white' }}>
        {src ? (
          <img
            src={src}
            draggable={false}
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (!w || !h) return;
              // The full image replacing the preview keeps the size already on screen.
              setNatural({ w, h });
              if (!size) {
                const first = firstSize(w, h, chrome);
                setSize(first);
                setShown(Math.floor(Math.min(first.w, (first.h - chrome) / (h / w))));
              }
            }}
            onClick={() => step(1.25)}
            style={{ width: shown || '100%', maxWidth: 'none', margin: 'auto', flexShrink: 0, cursor: 'zoom-in', display: 'block' }}
          />
        ) : (
          <span style={{ color: '#666', fontSize: 13, margin: 'auto' }}>{why || 'Loading the image…'}</span>
        )}
      </div>
      {words && (
        <div
          ref={foot}
          style={{ flex: 'none', maxHeight: 104, overflowY: 'auto', boxSizing: 'border-box', padding: '6px 24px 8px 12px', color: 'rgba(255,255,255,0.88)', fontSize: 12, lineHeight: 1.45, fontStyle: 'italic' }}
        >
          <Tex text={words} />
        </div>
      )}
      <div
        title="Drag to resize"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          resizing.current = { x: e.screenX, y: e.screenY, w: box.w, h: box.h, follow: !overflowing };
        }}
        onPointerMove={(e) => {
          const from = resizing.current;
          if (!from) return;
          const next = { w: Math.max(MIN.w, from.w + e.screenX - from.x), h: Math.max(MIN.h, from.h + e.screenY - from.y) };
          setSize(next);
          // The image keeps its size while it overflows the panel; once the panel holds it
          // whole, it grows and shrinks with the panel.
          const fit = fitIn(next.w, next.h);
          if (from.follow || fit >= shown) {
            from.follow = true;
            setShown(fit);
          }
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
          background: `linear-gradient(135deg, transparent 50%, ${words ? 'rgba(255,255,255,0.45)' : 'rgba(69,71,89,0.9)'} 50%)`,
        }}
      />
    </div>
  );
}

renderWidget(FigureViewPopup);
