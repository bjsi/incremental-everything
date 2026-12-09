import { AppEvents, renderWidget, usePlugin, useTrackerPlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useRef, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { corpusFigureTypedKey } from '../lib/consts';
import { linkFigureMentions, TypedFigureOffer } from '../lib/corpus/figure_links';
import { figureTitle } from '../lib/corpus/figures';
import { Tex } from '../lib/corpus/latex';

const KEYS = ['tab', 'escape'];

/**
 * Under the caret, while a figure mention is being typed (registerFigureTypingSuggestions):
 * the figure the mention names. Tab, or a click, pins the figure after the mention; Esc
 * turns the offer down. The two keys are taken from the editor only while the panel shows.
 */
export function FigureSuggestFloat() {
  const plugin = usePlugin();
  const offer = useTrackerPlugin((rp) => rp.storage.getSession<TypedFigureOffer>(corpusFigureTypedKey), []) as
    | TypedFigureOffer
    | undefined;
  const [floatingWidgetId, setFloatingWidgetId] = useState<string | null>(null);
  const latest = useRef<TypedFigureOffer | undefined>(undefined);
  latest.current = offer;
  const busy = useRef(false);

  useEffect(() => {
    plugin.widget
      .getWidgetContext<WidgetLocation.FloatingWidget>()
      .then((ctx) => setFloatingWidgetId(ctx?.floatingWidgetId ?? null))
      .catch(() => {});
  }, [plugin]);

  const close = async () => {
    if (floatingWidgetId) await plugin.window.closeFloatingWidget(floatingWidgetId).catch(() => {});
  };
  const accept = async () => {
    const now = latest.current;
    if (!now || busy.current) return;
    busy.current = true;
    try {
      const { linked } = await linkFigureMentions(plugin, [{ remId: now.remId, snippet: '', mentions: [now.mention] }]);
      if (!linked) await plugin.app.toast('The mention is no longer where it was: nothing pinned.');
    } catch (e) {
      console.warn('[Corpus] figure not pinned', e);
    } finally {
      busy.current = false;
      await close();
    }
  };
  const dismiss = async () => {
    const now = latest.current;
    if (now) await plugin.storage.setSession(corpusFigureTypedKey, { ...now, dismissed: true });
    await close();
  };

  useEffect(() => {
    if (!floatingWidgetId) return;
    void plugin.window.stealKeys(floatingWidgetId, KEYS);
    const onKey = ({ key }: { key: string }) => {
      if (key === 'tab') void accept();
      else if (key === 'escape') void dismiss();
    };
    plugin.event.addListener(AppEvents.StealKeyEvent, floatingWidgetId, onKey);
    return () => {
      plugin.event.removeListener(AppEvents.StealKeyEvent, floatingWidgetId, onKey);
      void plugin.window.releaseKeys(floatingWidgetId, KEYS).catch(() => {});
    };
  }, [floatingWidgetId]);

  if (!offer?.mention || offer.dismissed) return null;
  const figure = offer.mention.figure;
  const thumb = figure.images?.[0]?.thumb;
  return (
    <div style={{ padding: 3 }}>
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          void accept();
        }}
        title="Pin this figure after the mention"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: 6,
          maxWidth: 380,
          borderRadius: 8,
          cursor: 'pointer',
          background: 'var(--rn-clr-background-primary)',
          color: 'var(--rn-clr-content-primary)',
          border: '1px solid var(--rn-clr-border-primary, rgba(128,128,128,0.3))',
          boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
          fontSize: 12,
        }}
      >
        {thumb && (
          <span style={{ background: 'white', borderRadius: 4, width: 96, height: 64, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <img src={thumb} style={{ maxWidth: 92, maxHeight: 60, objectFit: 'contain' }} />
          </span>
        )}
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Tex text={figureTitle(figure)} /></span>
          <span style={{ display: 'block', color: 'var(--rn-clr-content-secondary)' }}>
            {figure.book?.cite || figure.book?.title}
            {figure.page ? `, p. ${figure.page}` : ''}
          </span>
          <span style={{ display: 'block', color: 'var(--rn-clr-content-secondary)', marginTop: 2 }}>
            <b>Tab</b> pins it · <b>Esc</b> not this one
          </span>
        </span>
      </div>
    </div>
  );
}

renderWidget(FigureSuggestFloat);
