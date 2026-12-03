import '../lib/stall_diagnostics';
import { renderWidget, usePlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useRef, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { Tex } from '../lib/corpus/latex';
import {
  CorpusFigure,
  CorpusFigureImage,
  corpusWhy,
  FindFigureContext,
  FindFiguresAnswer,
  findFigures,
  figureCaption,
  insertFigureImage,
  openInBrowser,
  requestOpenPdfAtPage,
} from '../lib/corpus/figures';

const muted = { color: 'var(--rn-clr-content-secondary)' };
const GROUPS_KEY = 'find_figure_groups';
const CAPTION_KEY = 'find_figure_caption';

/** The three kinds of image a figure can have, as the provider groups its roles. */
const GROUPS: { id: string; label: string; title: string }[] = [
  { id: 'source', label: 'From the book', title: 'The figure as the book prints it, and sharper copies of it' },
  { id: 'derived', label: 'Redraws', title: 'Redraws and variants of the figure' },
  { id: 'made', label: 'Added', title: 'Images that are not from the book: explanatory, mnemonic, external' },
];

const groupOf = (image: CorpusFigureImage) => image.group ?? 'source';
const badgeColor = (group: string) => (group === 'made' ? '#8B5CF6' : group === 'derived' ? '#F59E0B' : '#3B82F6');

function Button({
  label,
  onClick,
  primary,
  disabled,
  title,
}: {
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      className="py-1 px-2.5 text-sm font-medium rounded"
      style={{
        background: primary ? '#3B82F6' : 'var(--rn-clr-background-secondary)',
        color: primary ? 'white' : 'var(--rn-clr-content-primary)',
        border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </button>
  );
}

function RoleBadge({ image }: { image: CorpusFigureImage }) {
  return (
    <span
      className="text-xs rounded px-1.5"
      style={{ background: badgeColor(groupOf(image)), color: 'white', lineHeight: '18px', whiteSpace: 'nowrap' }}
    >
      {(image.roleLabel ?? image.role) + (image.part ? ` · ${image.part}` : '')}
    </span>
  );
}

function FigureCard({
  figure,
  images,
  inserted,
  busy,
  onInsert,
  onOpenPdf,
}: {
  figure: CorpusFigure;
  images: CorpusFigureImage[];
  inserted: Set<string>;
  busy: string | null;
  onInsert: (image: CorpusFigureImage) => void;
  onOpenPdf: () => void;
}) {
  const [chosen, setChosen] = useState(0);
  const [whole, setWhole] = useState(false);
  const image = images[Math.min(chosen, images.length - 1)];
  const description = (figure.description ?? '').trim();
  const where = [figure.book?.cite || figure.book?.title, figure.page ? `p. ${figure.page}` : ''].filter(Boolean).join(', ');
  const out = figure.syllabus && figure.syllabus !== 'in';
  const pdf = figure.book?.pdfRemIds?.[0];
  const size = image.width && image.height ? `${image.width} × ${image.height}` : '';
  return (
    <div
      className="flex gap-3 rounded p-2"
      style={{ border: '1px solid var(--rn-clr-border-primary, rgba(128,128,128,0.3))' }}
    >
      <div style={{ width: 230, flexShrink: 0 }}>
        <div
          className="rounded flex items-center justify-center"
          style={{ background: 'white', minHeight: 90, padding: 4 }}
          title={size}
        >
          {image.thumb ? (
            <img src={image.thumb} style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain' }} />
          ) : (
            <span className="text-xs" style={{ color: '#666' }}>
              no preview
            </span>
          )}
        </div>
        {images.length > 1 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {images.map((im, i) => (
              <button
                key={im.id}
                onClick={() => setChosen(i)}
                onMouseDown={(e) => e.preventDefault()}
                title={`${im.roleLabel ?? im.role}${im.width && im.height ? `, ${im.width} × ${im.height}` : ''}`}
                style={{
                  border: `2px solid ${i === chosen ? badgeColor(groupOf(im)) : 'transparent'}`,
                  borderRadius: 4,
                  padding: 1,
                  background: 'white',
                  cursor: 'pointer',
                  width: 44,
                  height: 36,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {im.thumb ? (
                  <img src={im.thumb} style={{ maxWidth: 38, maxHeight: 30, objectFit: 'contain' }} />
                ) : (
                  <span style={{ fontSize: 9, color: '#666' }}>{(im.roleLabel ?? im.role).slice(0, 4)}</span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1" style={{ flex: 1, minWidth: 0 }}>
        <div className="text-sm">
          <span className="font-semibold"><Tex text={figureCaption({ ...figure, book: null, page: null })} /></span>
        </div>
        <div className="text-xs flex flex-wrap items-center gap-1.5" style={muted}>
          <RoleBadge image={image} />
          {where && <span>{where}</span>}
          {out && <span>(out of the exam syllabus)</span>}
          {figure.how && <span>· {figure.how}</span>}
        </div>
        {description && (
          <div
            className="text-xs"
            style={{
              ...muted,
              cursor: 'pointer',
              ...(whole
                ? {}
                : { display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' }),
            }}
            onClick={() => setWhole(!whole)}
            title={whole ? 'Show less' : 'Show it all'}
          >
            <Tex text={description} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 'auto', paddingTop: 4 }}>
          <Button
            label={busy === image.id ? 'Inserting…' : inserted.has(image.id) ? '✓ Inserted, again' : 'Insert'}
            primary={!inserted.has(image.id)}
            disabled={busy !== null}
            onClick={() => onInsert(image)}
            title="Insert this image under the Rem, stored in RemNote"
          />
          {figure.readerUrl && (
            <Button label="Open in reader" onClick={() => openInBrowser(figure.readerUrl!)} title="Open the figure's passage in the corpus reader" />
          )}
          {pdf && figure.page ? (
            <Button label="Open PDF at the page" onClick={onOpenPdf} title={`Open the book's PDF at page ${figure.page}, in a new pane`} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Find Figure in Corpus: the figures the focused Rem speaks of, as the corpus provider
 * answers them (`find-figures`, docs/Corpus-Provider.md). Opened by the command of the same
 * name with the Rem's text; the box searches again by a figure's number or by meaning.
 */
export function FindFigurePopup() {
  const plugin = usePlugin();
  const [context, setContext] = useState<FindFigureContext | null>(null);
  const [answer, setAnswer] = useState<FindFiguresAnswer | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState<Set<string>>(new Set(GROUPS.map((g) => g.id)));
  const [withCaption, setWithCaption] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [inserted, setInserted] = useState<Set<string>>(new Set());
  const run = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const search = async (ctx: FindFigureContext, q: string) => {
    const mine = ++run.current;
    setLoading(true);
    setError('');
    try {
      const res = await findFigures(plugin, ctx.request, q);
      if (mine === run.current) setAnswer(res);
    } catch (e) {
      if (mine === run.current) {
        setAnswer(null);
        setError(corpusWhy(e));
      }
    } finally {
      if (mine === run.current) setLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      const ctx = await plugin.widget.getWidgetContext<WidgetLocation.Popup>();
      const data = (ctx?.contextData as FindFigureContext) ?? null;
      setContext(data);
      try {
        const saved = await plugin.storage.getLocal<string[]>(GROUPS_KEY);
        if (Array.isArray(saved) && saved.length) setGroups(new Set(saved));
        const cap = await plugin.storage.getLocal<boolean>(CAPTION_KEY);
        if (cap === false) setWithCaption(false);
      } catch {
        /* per-device convenience only */
      }
      if (data?.request) void search(data, '');
      else {
        setLoading(false);
        setError('No Rem to search for.');
      }
    })();
  }, []);

  const close = () => plugin.widget.closePopup();

  const toggleGroup = (id: string) => {
    const next = new Set(groups);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (!next.size) return;
    setGroups(next);
    void plugin.storage.setLocal(GROUPS_KEY, [...next]).catch(() => {});
  };

  const insert = async (figure: CorpusFigure, image: CorpusFigureImage) => {
    if (!context || busy) return;
    setBusy(image.id);
    try {
      // In the notes of the figure's own book the caption stands alone; elsewhere the book and page follow it.
      const ownBook = !!figure.book?.id && figure.book.id === answer?.book?.id && (!image.group || image.group === 'source');
      await insertFigureImage(plugin, context.request.remId, figure, image, { caption: withCaption, source: !ownBook });
      setInserted((s) => new Set(s).add(image.id));
      await plugin.app.toast(`🖼 ${figure.label || 'Image'} inserted under the Rem.`);
    } catch (e) {
      await plugin.app.toast(`Find Figure in Corpus: ${corpusWhy(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const openPdf = async (figure: CorpusFigure) => {
    const pdf = figure.book?.pdfRemIds?.[0];
    if (!pdf || !figure.page) return;
    // Awaited before closing: a popup's teardown cuts a write short.
    await requestOpenPdfAtPage(plugin, pdf, figure.page, figure.label || figure.caption || undefined);
    close();
  };

  const shown = (answer?.figures ?? [])
    .map((figure) => ({ figure, images: figure.images.filter((im) => groups.has(groupOf(im))) }))
    .filter((row) => row.images.length);
  const hidden = (answer?.figures?.length ?? 0) - shown.length;
  const status = loading
    ? 'Searching…'
    : error
    ? error
    : [
        shown.length ? `${shown.length} figure${shown.length === 1 ? '' : 's'}` : answer?.note || 'No figure found',
        answer?.how,
        answer?.book?.cite ? `book: ${answer.book.cite}` : '',
        shown.length && answer?.note ? answer.note : '',
        hidden > 0 ? `${hidden} hidden by the filters` : '',
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <div
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
      className="flex flex-col gap-2 p-4"
      style={{ height: '100%', boxSizing: 'border-box', color: 'var(--rn-clr-content-primary)' }}
    >
      <div className="flex items-baseline gap-2" style={{ flexShrink: 0 }}>
        <span className="text-base font-semibold">Find Figure in Corpus</span>
        <span className="text-xs" style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {context?.title}
        </span>
      </div>
      <div className="flex items-center gap-2" style={{ flexShrink: 0 }}>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && context) {
              e.preventDefault();
              void search(context, query);
            }
            if (e.key !== 'Escape') e.stopPropagation();
          }}
          placeholder="A figure's number (Fig. 2.1) or what it shows; Enter searches. Empty: the Rem's own text"
          className="text-sm rounded px-2 py-1"
          style={{
            flex: 1,
            background: 'var(--rn-clr-background-secondary)',
            color: 'var(--rn-clr-content-primary)',
            border: '1px solid var(--rn-clr-border-primary, rgba(128,128,128,0.3))',
          }}
        />
        <Button label="Search" disabled={loading || !context} onClick={() => context && void search(context, query)} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs" style={{ flexShrink: 0 }}>
        {GROUPS.map((g) => (
          <label key={g.id} title={g.title} className="flex items-center gap-1" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={groups.has(g.id)} onChange={() => toggleGroup(g.id)} />
            <span style={{ borderBottom: `2px solid ${badgeColor(g.id)}` }}>{g.label}</span>
          </label>
        ))}
        <label className="flex items-center gap-1" style={{ cursor: 'pointer', marginLeft: 8 }} title="Write the figure's caption in bold above the image (with the book and page when the Rem is not in that book's notes)">
          <input
            type="checkbox"
            checked={withCaption}
            onChange={() => {
              setWithCaption(!withCaption);
              void plugin.storage.setLocal(CAPTION_KEY, !withCaption).catch(() => {});
            }}
          />
          <span>with its caption</span>
        </label>
        <span style={{ ...muted, marginLeft: 'auto', color: error ? '#EF4444' : muted.color }}>{status}</span>
      </div>
      <div className="flex flex-col gap-2" style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
        {shown.map(({ figure, images }) => (
          <FigureCard
            key={figure.id}
            figure={figure}
            images={images}
            inserted={inserted}
            busy={busy}
            onInsert={(image) => void insert(figure, image)}
            onOpenPdf={() => void openPdf(figure)}
          />
        ))}
      </div>
      <div className="flex items-center gap-2" style={{ flexShrink: 0 }}>
        <span className="text-xs" style={{ ...muted, flex: 1 }}>
          {inserted.size ? `${inserted.size} inserted as the Rem's last children.` : 'Insert stores the image in RemNote, as the last child of the Rem.'}
        </span>
        <Button label="Close" onClick={close} />
      </div>
    </div>
  );
}

renderWidget(FindFigurePopup);
