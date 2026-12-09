import '../lib/stall_diagnostics';
import { renderWidget, usePlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { dismissNotices } from '../lib/notice';
import { corpusWhy, figureTitle } from '../lib/corpus/figures';
import { LinkFiguresContext, linkFigureMentions, RemFigureMentions } from '../lib/corpus/figure_links';
import { Tex } from '../lib/corpus/latex';

const muted = { color: 'var(--rn-clr-content-secondary)' };
const frame = '1px solid var(--rn-clr-border-primary, rgba(128,128,128,0.3))';

function Button({ label, onClick, primary, disabled }: { label: string; onClick: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      className="py-1.5 px-3 text-sm font-medium rounded"
      style={{
        background: primary ? '#3B82F6' : 'var(--rn-clr-background-secondary)',
        color: primary ? 'white' : 'var(--rn-clr-content-primary)',
        border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {label}
    </button>
  );
}

/**
 * The Rem's words around the mention, the mention in bold: the text is cut on both sides of
 * the mention, so it shows wherever it is in a long Rem. `nth` tells the mention among the
 * same words repeated in the Rem.
 */
function Snippet({ text, match, nth = 0 }: { text: string; match: string; nth?: number }) {
  // Spaces are matched loosely: the snippet's were collapsed, the mention's are the Rem's own.
  const pattern = match.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  const hits = pattern ? [...text.matchAll(new RegExp(pattern, 'g'))] : [];
  const hit = hits[Math.min(nth, hits.length - 1)];
  if (!hit) return <span>{text.length > 220 ? `${text.slice(0, 220)}…` : text}</span>;
  const at = hit.index ?? 0;
  match = hit[0];
  const from = Math.max(0, at - 130);
  return (
    <span>
      {from > 0 ? '…' : ''}
      {text.slice(from, at)}
      <b style={{ color: 'var(--rn-clr-content-primary)' }}>{match}</b>
      {text.slice(at + match.length, at + match.length + 90)}
      {text.length > at + match.length + 90 ? '…' : ''}
    </span>
  );
}

/**
 * Link Figure Mentions, the review: opened from the notice that offers the links found in
 * a document (lib/corpus/figure_links.ts). Each row is one mention and the figure it would
 * be pinned to; only the ticked ones are written, on "Link".
 */
export function LinkFiguresPopup() {
  const plugin = usePlugin();
  const [context, setContext] = useState<LinkFiguresContext | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const ctx = await plugin.widget.getWidgetContext<WidgetLocation.Popup>();
      setContext((ctx?.contextData as LinkFiguresContext) ?? null);
    })();
  }, []);

  const close = () => plugin.widget.closePopup();
  const rows = (context?.items ?? []).flatMap((item, i) => item.mentions.map((m, j) => ({ key: `${i}:${j}`, item, m })));
  const chosen = rows.filter((r) => !off.has(r.key));

  const toggle = (key: string) => {
    const next = new Set(off);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOff(next);
  };

  const link = async () => {
    if (!context || busy || !chosen.length) return;
    setBusy(true);
    setError('');
    try {
      const items: RemFigureMentions[] = context.items
        .map((item, i) => ({ ...item, mentions: item.mentions.filter((_, j) => !off.has(`${i}:${j}`)) }))
        .filter((item) => item.mentions.length);
      const { linked, missed } = await linkFigureMentions(plugin, items);
      // Awaited before closing: a popup's teardown cuts a read-then-write short.
      if (context.noticeId) await dismissNotices(plugin, context.noticeId);
      await plugin.app.toast(`🖼 ${linked} figure mention${linked === 1 ? '' : 's'} linked${missed ? `; ${missed} not found again` : ''}.`);
      close();
    } catch (e) {
      setError(corpusWhy(e));
      setBusy(false);
    }
  };

  const dismiss = async () => {
    if (context?.noticeId) await dismissNotices(plugin, context.noticeId);
    close();
  };

  return (
    <div
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void link();
        }
      }}
      className="flex flex-col gap-2 p-4"
      style={{ height: '100%', boxSizing: 'border-box', color: 'var(--rn-clr-content-primary)' }}
    >
      <div className="flex items-baseline gap-2" style={{ flexShrink: 0 }}>
        <span className="text-base font-semibold">Link Figure Mentions</span>
        <span className="text-xs" style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {context?.title}
        </span>
      </div>
      <div className="text-xs" style={{ ...muted, flexShrink: 0 }}>
        A picture pin to the figure is put right after each ticked mention; your words are not changed. Hover a pin to see the figure.
      </div>
      <div className="flex flex-col gap-1" style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
        {rows.map(({ key, item, m }) => (
          <label
            key={key}
            className="flex items-center gap-2 rounded p-1.5"
            style={{ border: frame, cursor: 'pointer', opacity: off.has(key) ? 0.55 : 1 }}
          >
            <input type="checkbox" checked={!off.has(key)} onChange={() => toggle(key)} />
            <span className="rounded flex items-center justify-center" style={{ background: 'white', width: 84, height: 60, flexShrink: 0 }}>
              {m.figure.images?.[0]?.thumb && <img src={m.figure.images[0].thumb} style={{ maxWidth: 80, maxHeight: 56, objectFit: 'contain' }} />}
            </span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <span className="text-sm block">
                <b>{m.match}</b> → <Tex text={figureTitle(m.figure)} />
                {m.figure.book?.cite ? <span style={muted}> · {m.figure.book.cite}</span> : null}
              </span>
              <span className="text-xs block" style={muted}>
                <Snippet text={item.snippet} match={m.match} nth={m.nth} />
              </span>
            </span>
          </label>
        ))}
        {!rows.length && <div className="text-sm" style={muted}>Nothing to link.</div>}
      </div>
      <div className="flex items-center gap-2" style={{ flexShrink: 0 }}>
        <span className="text-xs" style={{ flex: 1, color: error ? '#EF4444' : muted.color }}>
          {error || (busy ? 'Linking…' : `${chosen.length} of ${rows.length} ticked`)}
        </span>
        <Button label="Not now" onClick={close} disabled={busy} />
        <Button label="Dismiss" onClick={() => void dismiss()} disabled={busy} />
        <Button label={`Link ${chosen.length}`} primary disabled={busy || !chosen.length} onClick={() => void link()} />
      </div>
    </div>
  );
}

renderWidget(LinkFiguresPopup);
