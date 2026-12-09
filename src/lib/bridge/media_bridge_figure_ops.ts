/**
 * Local Media Bridge — `figure-rem`: the figure Rems of figures of the user's corpus.
 *
 * A figure Rem is the small Rem that stands for one figure of a book ("Fig. 7 Kelvin wave
 * pattern"), kept under "Figures" in the notes of that book and carrying the Corpus Figure
 * powerup: a reference to it shows the figure on hover and on a click
 * (lib/corpus/figure_links.ts). Link Figure Mentions makes one when it pins a mention.
 *
 * An outside tool that wants to refer to a figure with no mention to pin it after (the
 * Corpus Reader: a flashcard whose answer shows a figure gets an Extra Card Detail child
 * that refers to the figure's Rem) asks here for the Rem, which is found or made the same
 * way. It then writes the reference itself, with `create`.
 *
 * Job: {remIds: [], figures: [{ref, label?, caption?, book?: {id, notesRemId?, cite?, title?}}]}
 *      or {remIds: [], refs: ["<book>|<key>", …]}: the figures are then asked from the
 *      corpus provider (`find-figures` with `figureRefs`).
 * Answers {rems: {ref: Rem id}, made, failures: [{ref, error}]}.
 */
import { ReactRNPlugin } from '@remnote/plugin-sdk';
import type { BridgeOpJob, BridgeOpResult } from './media_bridge_ops';
import { corpusRequest } from '../corpus';
import { CorpusFigure, FIND_FIGURES } from '../corpus/figures';
import { ensureFigureRems } from '../corpus/figure_links';

type NamedFigure = CorpusFigure & { ref: string };

const named = (value: unknown): value is NamedFigure =>
  !!value && typeof value === 'object' && typeof (value as NamedFigure).ref === 'string' && (value as NamedFigure).ref.includes('|');

export async function runFigureRem(plugin: ReactRNPlugin, job: BridgeOpJob): Promise<BridgeOpResult> {
  const figures: NamedFigure[] = (Array.isArray(job.figures) ? job.figures : []).filter(named).map((f) => ({ ...f, images: f.images ?? [] }));
  const have = new Set(figures.map((f) => f.ref));
  const refs = (Array.isArray(job.refs) ? job.refs : []).filter((r): r is string => typeof r === 'string' && r.includes('|') && !have.has(r));
  const failures: { ref: string; error: string }[] = [];
  if (refs.length) {
    try {
      const res = await corpusRequest<{ figures?: CorpusFigure[] }>(plugin, FIND_FIGURES, { figureRefs: refs }, { timeoutMs: 30_000 });
      for (const f of res.figures ?? []) if (named(f) && !have.has(f.ref)) (have.add(f.ref), figures.push(f));
    } catch (e) {
      // the provider is away: said for each figure below
    }
    for (const ref of refs) if (!have.has(ref)) failures.push({ ref, error: 'the corpus provider does not know this figure, or did not answer' });
  }
  if (!figures.length && !failures.length) return { ok: false, summary: 'figure-rem: no figure given', message: 'no figure given' };
  const done = await ensureFigureRems(plugin, figures);
  failures.push(...done.failures);
  const count = Object.keys(done.rems).length;
  return {
    ok: failures.length === 0,
    summary: `figure-rem: ${count} figure Rem${count === 1 ? '' : 's'}` + (done.made ? ` (${done.made} made)` : '') + (failures.length ? `, ${failures.length} failed` : ''),
    rems: done.rems,
    made: done.made,
    failures,
  };
}
