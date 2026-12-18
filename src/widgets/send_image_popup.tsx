import '../lib/stall_diagnostics';
import { renderWidget, usePlugin, WidgetLocation } from '@remnote/plugin-sdk';
import React, { useEffect, useState } from 'react';
import '../style.css';
import '../App.css';
import '../rn_theme_vars.css';
import { Tex } from '../lib/corpus/latex';
import {
  addFigureToCorpus,
  AddFigureProposal,
  corpusWhy,
  figureCaption,
  proposeFigurePlace,
  SendImageContext,
} from '../lib/corpus/figures';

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
 * Send Image to Corpus: an image of the focused Rem goes into the corpus provider's index
 * (`add-figure`, docs/Corpus-Provider.md). The provider first says where it would put it
 * (a dry run): the figure of the book it is a copy of or is about, else the Rem's passage.
 * The user picks the role and the figure, and sends.
 */
export function SendImagePopup() {
  const plugin = usePlugin();
  const [context, setContext] = useState<SendImageContext | null>(null);
  const [index, setIndex] = useState(0);
  const [proposal, setProposal] = useState<AddFigureProposal | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [role, setRole] = useState('');
  const [figureId, setFigureId] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [sent, setSent] = useState(0);

  const load = async (ctx: SendImageContext, i: number) => {
    setLoading(true);
    setError('');
    setProposal(null);
    try {
      const res = await proposeFigurePlace(plugin, ctx, ctx.urls[i]);
      if (!res.ok) throw new Error(res.reason || 'the provider could not read the image');
      setProposal(res);
      setRole(res.suggested?.role ?? res.roles?.[0]?.id ?? '');
      setFigureId(res.suggested?.figureId ?? null);
      setCaption('');
    } catch (e) {
      setError(corpusWhy(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      const ctx = await plugin.widget.getWidgetContext<WidgetLocation.Popup>();
      const data = (ctx?.contextData as SendImageContext) ?? null;
      setContext(data);
      if (data?.urls?.length) void load(data, 0);
      else {
        setLoading(false);
        setError('No image to send.');
      }
    })();
  }, []);

  const close = () => plugin.widget.closePopup();
  const total = context?.urls.length ?? 0;

  const next = async (count = sent) => {
    if (context && index + 1 < total) {
      setIndex(index + 1);
      void load(context, index + 1);
      return;
    }
    if (count) await plugin.app.toast(`🖼 ${count} image${count === 1 ? '' : 's'} sent to the corpus.`);
    close();
  };

  const roles = proposal?.roles ?? [];
  const chosenRole = roles.find((r) => r.id === role);
  const candidates = proposal?.candidates ?? [];
  const needsFigure = !!chosenRole?.needsFigure;
  const ready = !!proposal && !!role && (!needsFigure || !!figureId) && !sending;
  const nowhere = proposal?.place
    ? "No figure: keep it with the Rem's passage"
    : proposal?.book
    ? `No figure: keep it with the book (${proposal.book.cite || proposal.book.title})`
    : 'No figure: keep it with no book';

  const send = async () => {
    if (!context || !ready) return;
    setSending(true);
    try {
      const res = await addFigureToCorpus(plugin, context, context.urls[index], { role, figureId, caption });
      if (!res.ok) throw new Error(res.reason || 'the provider refused the image');
      await plugin.app.toast(`🖼 ${res.summary ?? 'Sent to the corpus'}${res.note ? ` (${res.note})` : ''}`);
      setSent(sent + 1);
      setSending(false);
      await next(sent + 1);
    } catch (e) {
      setSending(false);
      setError(corpusWhy(e));
    }
  };

  return (
    <div
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
      className="flex flex-col gap-3 p-4"
      style={{ height: '100%', boxSizing: 'border-box', color: 'var(--rn-clr-content-primary)' }}
    >
      <div className="flex items-baseline gap-2" style={{ flexShrink: 0 }}>
        <span className="text-base font-semibold">Send Image to Corpus</span>
        {total > 1 && (
          <span className="text-xs" style={muted}>
            image {index + 1} of {total}
          </span>
        )}
        <span className="text-xs" style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {context?.title}
        </span>
      </div>

      <div className="flex gap-3" style={{ flex: 1, minHeight: 0 }}>
        <div style={{ width: 260, flexShrink: 0 }}>
          <div className="rounded flex items-center justify-center" style={{ background: 'white', minHeight: 140, padding: 4 }}>
            {proposal?.preview ? (
              <img src={proposal.preview} style={{ maxWidth: '100%', maxHeight: 300, objectFit: 'contain' }} />
            ) : (
              <span className="text-xs" style={{ color: '#666' }}>
                {loading ? 'Reading the image…' : 'no preview'}
              </span>
            )}
          </div>
          {proposal?.size && (
            <div className="text-xs mt-1" style={muted}>
              {proposal.size.width} × {proposal.size.height}
            </div>
          )}
          {proposal?.drawn && (
            <div className="text-xs mt-1" style={muted}>
              {proposal.drawn}
            </div>
          )}
          {proposal?.known && (
            <div className="text-xs mt-2 rounded px-2 py-1" style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.6)' }}>
              This file is already in the index, as {proposal.known.role}
              {proposal.known.figure.label ? ` of ${proposal.known.figure.label}` : ''}
              {proposal.known.figure.book?.cite ? ` (${proposal.known.figure.book.cite})` : ''}. Sending it again changes its role.
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3" style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
          {loading && <div className="text-sm" style={muted}>Asking the corpus provider where this image belongs…</div>}
          {error && <div className="text-sm" style={{ color: '#EF4444' }}>{error}</div>}
          {proposal && (
            <>
              <div>
                <div className="text-xs font-semibold mb-1" style={muted}>
                  WHAT IT IS
                </div>
                <div className="flex flex-col gap-0.5">
                  {roles.map((r) => (
                    <label key={r.id} className="flex items-baseline gap-2 text-sm" style={{ cursor: 'pointer' }}>
                      <input type="radio" name="role" checked={role === r.id} onChange={() => setRole(r.id)} />
                      <span className="font-medium">{r.label}</span>
                      {r.help && (
                        <span className="text-xs" style={muted}>
                          {r.help}
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold mb-1" style={muted}>
                  THE FIGURE IT BELONGS TO{proposal.book ? ` · ${proposal.book.cite || proposal.book.title}` : ''}
                </div>
                <div className="flex flex-col gap-1">
                  {candidates.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 text-sm rounded p-1"
                      style={{ cursor: 'pointer', border: frame, background: figureId === c.id ? 'rgba(59,130,246,0.12)' : undefined }}
                    >
                      <input type="radio" name="figure" checked={figureId === c.id} onChange={() => setFigureId(c.id)} />
                      <span className="rounded flex items-center justify-center" style={{ background: 'white', width: 72, height: 54, flexShrink: 0 }}>
                        {c.images[0]?.thumb && <img src={c.images[0].thumb} style={{ maxWidth: 68, maxHeight: 50, objectFit: 'contain' }} />}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span><Tex text={figureCaption(c)} /></span>
                        <span className="text-xs block" style={muted}>
                          {c.why}
                        </span>
                      </span>
                    </label>
                  ))}
                  <label className="flex items-center gap-2 text-sm p-1" style={{ cursor: needsFigure ? 'default' : 'pointer', opacity: needsFigure ? 0.5 : 1 }}>
                    <input type="radio" name="figure" disabled={needsFigure} checked={figureId === null} onChange={() => setFigureId(null)} />
                    <span>{nowhere}</span>
                  </label>
                  {needsFigure && !figureId && (
                    <div className="text-xs" style={{ color: '#F59E0B' }}>
                      {chosenRole?.label} is a copy of a figure of a book: choose the figure
                      {candidates.length ? '' : ' (none was found: name it in the Rem, e.g. "Fig. 2.1", and send again)'}.
                    </div>
                  )}
                </div>
              </div>

              {!needsFigure && (
                <div>
                  <div className="text-xs font-semibold mb-1" style={muted}>
                    CAPTION (what the image shows; it is found by these words)
                  </div>
                  <input
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') e.stopPropagation();
                    }}
                    className="text-sm rounded px-2 py-1"
                    style={{ width: '100%', boxSizing: 'border-box', background: 'var(--rn-clr-background-secondary)', color: 'var(--rn-clr-content-primary)', border: frame }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2" style={{ flexShrink: 0 }}>
        <span style={{ flex: 1 }} className="text-xs">
          {sending && <span style={muted}>Sending…</span>}
        </span>
        {total > 1 && <Button label={index + 1 < total ? 'Skip this image' : 'Skip'} disabled={sending} onClick={() => void next()} />}
        <Button label="Cancel" onClick={close} />
        <Button label="Send to corpus" primary disabled={!ready} onClick={() => void send()} />
      </div>
    </div>
  );
}

renderWidget(SendImagePopup);
