import { renderWidget, usePlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { CorpusFigure, corpusWhy, fetchFigureImage, figureTitle, FIND_FIGURES, openFigureView, openInBrowser } from '../lib/corpus/figures';
import { figureRefShownAt, setFigureImagesLineHidden, storeFigureImages } from '../lib/corpus/figure_links';
import { corpusFigureImagesPowerupCode } from '../lib/consts';
import { corpusRequest } from '../lib/corpus';
import { Tex } from '../lib/corpus/latex';

/** The longer side of the preview drawn under a figure Rem: enough for a wide pane on a dense screen. */
const PREVIEW_SIDE = 1600;

const muted = { color: 'var(--rn-clr-content-secondary)' };
const colorOf = (group?: string) => (group === 'made' ? '#8B5CF6' : group === 'derived' ? '#F59E0B' : '#3B82F6');

/**
 * Under the "Images" child of a figure Rem (lib/corpus/figure_links.ts), wherever RemNote
 * shows it in an editor: the figure's images as the corpus provider has them now (the
 * original, an upscale, redraws, explanatory images), one tab each, with the description.
 * RemNote's reference popup shows the figure Rem in a small editor, so this is what hovering
 * a figure pin shows.
 */
export function FigureReferencePopup() {
  const plugin = usePlugin();
  const [figure, setFigure] = useState<CorpusFigure | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [chosen, setChosen] = useState(0);
  const [sharp, setSharp] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const ctx = await plugin.widget.getWidgetContext<WidgetLocation.UnderRemEditor>();
      const rem = ctx?.remId ? await plugin.rem.findOne(ctx.remId) : undefined;
      const ref = rem ? await figureRefShownAt(plugin, rem) : undefined;
      if (!ref || !alive) return;
      setState('loading');
      try {
        const res = await corpusRequest<{ figures?: CorpusFigure[]; note?: string }>(
          plugin,
          FIND_FIGURES,
          { figureRefs: [ref] },
          { timeoutMs: 20_000 }
        );
        if (!alive) return;
        const found = res.figures?.[0];
        if (!found?.images?.length) throw new Error(res.note || 'the corpus has no image of this figure');
        setFigure(found);
        setState('idle');
        // The provider answers: the live figure takes the place of the images stored in the
        // Rem, and the stored copy is brought up to date behind it.
        await setFigureImagesLineHidden(plugin, true);
        if (rem && (await rem.hasPowerup(corpusFigureImagesPowerupCode))) {
          storeFigureImages(plugin, rem, found).catch((e) => console.warn('[corpus figures] images not stored', e));
        }
      } catch (e) {
        // No provider (the helper is down, the web app, a phone): the images stored in the
        // Rem show instead, and this widget shows nothing.
        console.warn('[corpus figures] live figure unavailable:', corpusWhy(e));
        await setFigureImagesLineHidden(plugin, false).catch(() => {});
        if (!alive) return;
        setState('error');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // The thumbnail the figure comes with is small (480 px): it shows at once, and a preview
  // sharp enough for the screen replaces it, asked once per image.
  useEffect(() => {
    const now = figure?.images[Math.min(chosen, (figure?.images.length ?? 1) - 1)];
    if (!now || sharp[now.id] !== undefined) return;
    let alive = true;
    fetchFigureImage(plugin, now.id, PREVIEW_SIDE)
      .then((got) => alive && setSharp((all) => ({ ...all, [now.id]: `data:${got.mime};base64,${got.data}` })))
      .catch((e) => console.warn('[corpus figures] preview not loaded', e));
    return () => {
      alive = false;
    };
  }, [figure, chosen]);

  if (state === 'loading') return null;
  if (state === 'error') return null;
  if (!figure) return null;

  const image = figure.images[Math.min(chosen, figure.images.length - 1)];
  const shown = sharp[image.id] ?? image.thumb;
  const where = [figure.book?.cite || figure.book?.title, figure.page ? `p. ${figure.page}` : ''].filter(Boolean).join(', ');
  return (
    <div className="flex flex-col gap-1 p-2" style={{ color: 'var(--rn-clr-content-primary)' }}>
      <div className="rounded flex items-center justify-center" style={{ background: 'white', padding: 4 }}>
        {shown ? (
          <img
            src={shown}
            style={{ maxWidth: '100%', maxHeight: 340, objectFit: 'contain', cursor: 'zoom-in' }}
            title="Enlarge"
            onClick={() =>
              void openFigureView(plugin, {
                imageId: image.id,
                thumb: shown ?? undefined,
                title: [figureTitle(figure), where].filter(Boolean).join(' · '),
                readerUrl: figure.readerUrl ?? null,
              })
            }
          />
        ) : (
          <span className="text-xs" style={{ color: '#666' }}>no preview</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {figure.images.map((im, i) => (
          <button
            key={im.id}
            onClick={() => setChosen(i)}
            onMouseDown={(e) => e.preventDefault()}
            className="text-xs rounded px-1.5"
            style={{
              lineHeight: '18px',
              cursor: 'pointer',
              border: `1px solid ${colorOf(im.group)}`,
              background: i === chosen ? colorOf(im.group) : 'transparent',
              color: i === chosen ? 'white' : 'var(--rn-clr-content-primary)',
            }}
          >
            {(im.roleLabel ?? im.role) + (im.part ? ` · ${im.part}` : '')}
          </button>
        ))}
        <span className="text-xs" style={{ ...muted, marginLeft: 'auto' }}>
          {where}
        </span>
        {figure.readerUrl && (
          <button
            onClick={() => openInBrowser(figure.readerUrl!)}
            onMouseDown={(e) => e.preventDefault()}
            className="text-xs rounded px-1.5"
            style={{ lineHeight: '18px', cursor: 'pointer', border: '1px solid var(--rn-clr-border-primary, rgba(128,128,128,0.4))', background: 'transparent', color: 'var(--rn-clr-content-primary)' }}
            title="Open this figure in the corpus reader"
          >
            Open in corpus ↗
          </button>
        )}
      </div>
      {figure.description && (
        <div className="text-xs" style={{ ...muted, fontStyle: 'italic' }}>
          <Tex text={figure.description} />
        </div>
      )}
    </div>
  );
}

renderWidget(FigureReferencePopup);
