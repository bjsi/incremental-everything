import { AppEvents, BuiltInPowerupCodes, PluginRem, ReactRNPlugin, RichTextInterface, RNPlugin } from '@remnote/plugin-sdk';
import { FIND_FIGURE_POPUP, SEND_IMAGE_POPUP, FIGURE_VIEW_POPUP, corpusFigureViewKey, corpusOpenPdfRequestKey } from '../consts';
import { resolveRemTextAsTitle } from '../richTextRemRefs';
import { ancestorIds, openSourceRemId, selectedOrFocusedRems } from '../pdf_source_pins';
import { getPdfInfoFromHighlight, safeRemTextToString } from '../pdfUtils';
import { runOpenPdf } from '../bridge/media_bridge_open_ops';
import { CorpusUnavailableError, corpusRequest } from './index';
import { toRemRichText } from './latex';

/**
 * Figures of the corpus provider (docs/Corpus-Provider.md): the provider keeps the figures
 * and tables of the library's books, each with one or more images (the original, an
 * upscale, a redraw, an explanatory drawing…).
 *
 * - Find Figure in Corpus (`find-figures`): the figures the focused Rem speaks of, shown
 *   in a popup; one is inserted under the Rem, stored in RemNote.
 * - Send Image to Corpus (`add-figure`): an image of the focused Rem goes into the
 *   provider's index, with a role and the place the provider proposes.
 *
 * The plugin knows nothing about how the provider keeps them: every picture travels inside
 * the provider's answers.
 */
export const FIND_FIGURES = 'find-figures';
export const ADD_FIGURE = 'add-figure';

const FIND_TIMEOUT_MS = 60_000;
const IMAGE_TIMEOUT_MS = 60_000;
const ADD_TIMEOUT_MS = 110_000;

export interface CorpusFigureImage {
  id: string;
  /** The provider's own word for what the image is (original, upscaled, mnemonic…). */
  role: string;
  roleLabel?: string;
  /** source = from the book, derived = made from the book's figure, made = not from the book. */
  group?: 'source' | 'derived' | 'made' | (string & {});
  part?: string;
  preferred?: boolean;
  width?: number | null;
  height?: number | null;
  /** A small picture, as a data: URL. */
  thumb?: string | null;
  /** An image added about the figure (explanatory, mnemonic, external), with its own texts. */
  about?: boolean;
  caption?: string;
  description?: string;
}

export interface CorpusFigureBook {
  /** The root Rem of the notes of this book, when the provider knows it. */
  notesRemId?: string | null;
  id: string;
  title?: string;
  cite?: string;
  pdfRemIds?: string[];
}

export interface CorpusFigure {
  /** A name of the figure that lasts ("book|key"); `id` may change when the index is rebuilt. */
  ref?: string;
  id: string;
  label?: string;
  caption?: string;
  description?: string;
  kind?: string;
  page?: number | null;
  section?: string;
  /** Not a figure of the book: an image someone made (explanatory, mnemonic, external). */
  made?: boolean;
  book?: CorpusFigureBook | null;
  /** How it was found, shown as is. */
  how?: string;
  /** add-figure candidates: why the provider proposes it. */
  why?: string;
  syllabus?: string | null;
  readerUrl?: string | null;
  images: CorpusFigureImage[];
}

export interface FindFiguresAnswer {
  how?: string;
  named?: string[];
  book?: CorpusFigureBook | null;
  note?: string;
  figures?: CorpusFigure[];
}

/** What the provider is told about the Rem: enough to name its book and its passage. */
export interface FigureRequest {
  remId: string;
  ancestors: string[];
  text: string;
  parentText?: string;
  selection?: string;
  sourceRemId?: string;
  page?: number;
  openSourceRemId?: string;
}

export interface FindFigureContext {
  request: FigureRequest;
  title: string;
}

/**
 * What was drawn on an image in RemNote (highlighter, pen, shapes, arrows, text): the image element's
 * `drawingData`. The strokes live in the item Rems' `drawing` field, which plugins cannot read, so
 * only the reference travels: the provider has them drawn onto the picture by the Media Bridge, from
 * RemNote's database (scripts/media_bridge/drawn_image.py).
 */
export interface ImageDrawing {
  itemRemIds?: string[];
  items?: unknown[];
  bounds?: { type?: string; width?: number; height?: number; crop?: { x: number; y: number; width: number; height: number } };
}

export interface SendImageContext {
  request: FigureRequest;
  title: string;
  /** The Rem's images, as RemNote addresses them. */
  urls: string[];
  /** The drawing on each image of `urls` (same order), null when there is none. */
  drawings?: (ImageDrawing | null)[];
  knowledgeBaseId?: string;
}

/** The Rem's images (front, then back), each once, with what was drawn on it. */
export function imagesOf(...texts: (RichTextInterface | undefined)[]): { url: string; drawing: ImageDrawing | null }[] {
  const out = new Map<string, ImageDrawing | null>();
  for (const el of texts.flatMap((t) => t ?? [])) {
    if (typeof el === 'string' || (el as any).i !== 'i') continue;
    const url = String((el as any).url ?? '');
    if (!url) continue;
    const dd = (el as any).drawingData as ImageDrawing | undefined;
    const drawing = dd && (dd.itemRemIds?.length || dd.items?.length) ? { itemRemIds: dd.itemRemIds, items: dd.items, bounds: dd.bounds } : null;
    // The same file drawn on in one place and not in another: the drawn one is what the Rem shows.
    if (!out.has(url) || (drawing && !out.get(url))) out.set(url, drawing);
  }
  return [...out].map(([url, drawing]) => ({ url, drawing }));
}

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

async function figureRequest(plugin: ReactRNPlugin, rem: PluginRem): Promise<FigureRequest> {
  const text = flat(
    [await safeRemTextToString(plugin, rem.text), rem.backText ? await safeRemTextToString(plugin, rem.backText) : '']
      .filter(Boolean)
      .join(' ')
  );
  const request: FigureRequest = { remId: rem._id, ancestors: await ancestorIds(rem), text };
  const parent = await rem.getParentRem();
  if (parent) request.parentText = flat(await safeRemTextToString(plugin, parent.text));
  try {
    const sel = await plugin.editor.getSelectedText();
    const selected = sel?.richText?.length ? await resolveRemTextAsTitle(plugin, sel.richText) : 'Untitled';
    if (selected !== 'Untitled') request.selection = flat(selected);
  } catch {
    /* no selection */
  }
  if (await rem.hasPowerup(BuiltInPowerupCodes.PDFHighlight)) {
    const { pdfRemId, pageIndex } = await getPdfInfoFromHighlight(plugin, rem);
    if (pdfRemId) request.sourceRemId = pdfRemId;
    if (pageIndex) request.page = pageIndex;
  }
  const open = await openSourceRemId(plugin).catch(() => undefined);
  if (open) request.openSourceRemId = open;
  return request;
}

const titleOf = (text: string) => (text.length > 70 ? `${text.slice(0, 70)}…` : text) || 'this Rem';

/** Command: Find Figure in Corpus. Opens the popup, which asks the provider itself. */
export async function findFigureInCorpus(plugin: ReactRNPlugin) {
  const rem = (await selectedOrFocusedRems(plugin))[0];
  if (!rem) {
    await plugin.app.toast('Find Figure in Corpus: put the cursor in a Rem first.');
    return;
  }
  const request = await figureRequest(plugin, rem);
  const context: FindFigureContext = { request, title: titleOf(request.text) };
  await plugin.widget.openPopup(FIND_FIGURE_POPUP, context as unknown as Record<string, unknown>);
}

/** Command: Send Image to Corpus. The focused Rem must hold an image. */
export async function sendImageToCorpus(plugin: ReactRNPlugin) {
  const rem = (await selectedOrFocusedRems(plugin))[0];
  if (!rem) {
    await plugin.app.toast('Send Image to Corpus: put the cursor in a Rem that holds an image.');
    return;
  }
  const images = imagesOf(rem.text, rem.backText);
  if (!images.length) {
    await plugin.app.toast('Send Image to Corpus: this Rem holds no image.');
    return;
  }
  const request = await figureRequest(plugin, rem);
  const kb = await plugin.kb.getCurrentKnowledgeBaseData();
  const context: SendImageContext = {
    request,
    title: titleOf(request.text),
    urls: images.map((im) => im.url),
    drawings: images.map((im) => im.drawing),
    knowledgeBaseId: kb?._id,
  };
  await plugin.widget.openPopup(SEND_IMAGE_POPUP, context as unknown as Record<string, unknown>);
}

/** The reason of a failed provider call, for a toast or the popup. */
export const corpusWhy = (e: unknown) =>
  e instanceof CorpusUnavailableError ? e.message : e instanceof Error ? e.message : String(e);

export function findFigures(plugin: RNPlugin, request: FigureRequest, query = '') {
  return corpusRequest<FindFiguresAnswer>(
    plugin,
    FIND_FIGURES,
    { ...request, ...(query.trim() ? { query: query.trim() } : {}) },
    { timeoutMs: FIND_TIMEOUT_MS }
  );
}

/** "Figure 2.1 — Channel and fairway definition": the label, then the caption unless it already opens with it. */
export function figureTitle(figure: CorpusFigure): string {
  const label = (figure.label ?? '').trim();
  const caption = (figure.caption ?? '').trim();
  return label && caption && !caption.toLowerCase().startsWith(label.toLowerCase()) ? `${label} — ${caption}` : caption || label;
}

/** "(PIANC 121, p. 37; upscaled)": the book and page, and the image's role when it is not the book's own. */
export function figureSource(figure: CorpusFigure, image?: CorpusFigureImage): string {
  const where = [figure.book?.cite || figure.book?.title, figure.page ? `p. ${figure.page}` : ''].filter(Boolean).join(', ');
  const role = image && image.group && image.group !== 'source' ? (image.roleLabel ?? image.role).toLowerCase() : '';
  const tail = [where, role].filter(Boolean).join('; ');
  return tail ? `(${tail})` : '';
}

/** "Figure 2.1 — Channel and fairway definition (PIANC 121, p. 37)". */
export function figureCaption(figure: CorpusFigure, image?: CorpusFigureImage): string {
  return [figureTitle(figure), figureSource(figure, image)].filter(Boolean).join(' ');
}

/**
 * Insert one image of a figure as the last child of `remId`: the provider hands over the
 * picture (`figure-image`), RemNote stores it (the data-URI door of lib/localize_media),
 * and the new Rem's text is the caption in bold, a line break, and the image. The provider is then told
 * the Rem the image lives in (`figure-inserted`). Returns the new Rem's id.
 */
export async function insertFigureImage(
  plugin: RNPlugin,
  remId: string,
  figure: CorpusFigure,
  image: CorpusFigureImage,
  options: { caption?: boolean; source?: boolean } = {}
): Promise<string> {
  const parent = await plugin.rem.findOne(remId);
  if (!parent) throw new Error('the Rem is gone');
  const got = await corpusRequest<{ ok?: boolean; reason?: string; mime?: string; data?: string }>(
    plugin,
    'figure-image',
    { imageId: image.id },
    { timeoutMs: IMAGE_TIMEOUT_MS, capability: FIND_FIGURES }
  );
  if (!got.ok || !got.data || !/^image\//.test(got.mime ?? '')) throw new Error(got.reason || 'the provider sent no image');
  const parsed = await plugin.richText.parseFromMarkdown(`![](data:${got.mime};base64,${got.data})`);
  const element = (parsed ?? []).find((el) => typeof el !== 'string' && (el as any).i === 'i');
  if (!element) throw new Error('RemNote did not store the image');
  // The caption in bold, a line break, then the image. The book and page follow the caption,
  // not bold, unless the Rem sits in that book's own notes (`source: false`).
  const title = options.caption === false ? '' : figureTitle(figure);
  const source = options.caption === false || options.source === false ? '' : figureSource(figure, image);
  const lead: unknown[] = [];
  // The caption's formulas become RemNote LaTeX (the corpus writes them between \\( and \\)).
  if (title) lead.push(...toRemRichText(source ? title : `${title}\n`, true));
  if (source) lead.push(`${title ? ' ' : ''}${source}\n`);
  const text = [...lead, element] as RichTextInterface;
  const rem = await plugin.rem.createRem();
  if (!rem) throw new Error('RemNote did not create the Rem');
  await rem.setText(text);
  await rem.setParent(parent);
  // Telling the provider is a courtesy: the image is in RemNote either way.
  await corpusRequest(plugin, 'figure-inserted', { imageId: image.id, remId: rem._id }, { timeoutMs: 15_000, capability: FIND_FIGURES }).catch(
    (e) => console.warn('[Corpus] figure-inserted failed', e)
  );
  return rem._id;
}

// --- add-figure ---------------------------------------------------------------

export interface AddFigureRole {
  id: string;
  label: string;
  help?: string;
  /** The role is a copy of a figure of a book: one must be chosen. */
  needsFigure?: boolean;
}

export interface AddFigureProposal {
  ok?: boolean;
  reason?: string;
  roles?: AddFigureRole[];
  book?: CorpusFigureBook | null;
  /** The passage the Rem belongs to, when the provider found one. */
  place?: { book: string; chunk: string; how?: string; url?: string } | null;
  candidates?: CorpusFigure[];
  suggested?: { figureId?: string | null; role?: string };
  /** What was drawn on the image in RemNote, said in words: drawn onto the picture, or why not. */
  drawn?: string | null;
  /** The same file is already in the index. */
  known?: { imageId: string; role: string; figure: CorpusFigure } | null;
  preview?: string | null;
  size?: { width: number; height: number } | null;
}

export interface AddFigureResult {
  ok?: boolean;
  reason?: string;
  summary?: string;
  note?: string;
}

const addPayload = (context: SendImageContext, url: string) => ({
  ...context.request,
  image: { url, drawing: context.drawings?.[context.urls.indexOf(url)] ?? undefined },
  knowledgeBaseId: context.knowledgeBaseId,
});

export function proposeFigurePlace(plugin: RNPlugin, context: SendImageContext, url: string) {
  return corpusRequest<AddFigureProposal>(plugin, ADD_FIGURE, { ...addPayload(context, url), dryRun: true }, { timeoutMs: ADD_TIMEOUT_MS });
}

export function addFigureToCorpus(
  plugin: RNPlugin,
  context: SendImageContext,
  url: string,
  choice: { role: string; figureId?: string | null; caption?: string }
) {
  return corpusRequest<AddFigureResult>(
    plugin,
    ADD_FIGURE,
    { ...addPayload(context, url), role: choice.role, figureId: choice.figureId ?? null, caption: choice.caption ?? '' },
    { timeoutMs: ADD_TIMEOUT_MS }
  );
}

// --- opening things from the popup -------------------------------------------

/** An http(s) address, opened in the browser. */
export function openInBrowser(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  const opened = window.open(url, '_blank');
  if (opened && !opened.closed) return;
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => document.body.removeChild(link), 100);
}

/**
 * The popup asks the index widget to open a PDF at a page: opening and scrolling outlive
 * the popup, which is torn down as soon as it closes.
 */
export async function requestOpenPdfAtPage(plugin: RNPlugin, pdfRemId: string, page: number, quote?: string) {
  await plugin.storage.setSession(corpusOpenPdfRequestKey, { pdfRemId, page, quote, at: Date.now() });
}

/** Index widget: serve the popup's open-PDF requests (the Media Bridge's open-pdf, run here). */
export function registerCorpusOpenPdf(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.StorageSessionChange, corpusOpenPdfRequestKey, async (raw: any) => {
    const req = raw?.pdfRemId ? raw : await plugin.storage.getSession<any>(corpusOpenPdfRequestKey);
    if (!req?.pdfRemId || !req.at || Date.now() - req.at > 10_000) return;
    await plugin.storage.setSession(corpusOpenPdfRequestKey, undefined);
    try {
      const result = await runOpenPdf(plugin, {
        id: `corpus-figure-${req.at}`,
        op: 'open-pdf',
        remIds: [req.pdfRemId],
        page: req.page,
        y: null,
        quote: req.quote,
        pane: 'new',
      });
      if (!result.ok || result.reached === false) await plugin.app.toast(`Open PDF: ${result.summary}`);
    } catch (e) {
      await plugin.app.toast(`Open PDF: ${corpusWhy(e)}`);
    }
  });
}

/** One image of a figure from the provider (`figure-image`): whole, or a preview no larger than `maxSide`. */
export async function fetchFigureImage(plugin: RNPlugin, imageId: string, maxSide?: number): Promise<{ mime: string; data: string }> {
  const got = await corpusRequest<{ ok?: boolean; reason?: string; mime?: string; data?: string }>(
    plugin,
    'figure-image',
    // maxSide: a preview for the screen, its longer side no larger than this (a provider that
    // does not know it sends the whole image).
    { imageId, ...(maxSide ? { maxSide } : {}) },
    { timeoutMs: IMAGE_TIMEOUT_MS, capability: FIND_FIGURES }
  );
  if (!got.ok || !got.data || !/^image\//.test(got.mime ?? '')) throw new Error(got.reason || 'the provider sent no image');
  return { mime: got.mime!, data: got.data };
}

// --- the figure viewer --------------------------------------------------------

export type FigureView = {
  imageId: string;
  thumb?: string;
  title?: string;
  readerUrl?: string | null;
  /** What the figure shows, in words, under the image. */
  description?: string;
  /** Every image of the figure, to change to (shown when more than one). */
  images?: { id: string; label: string; group?: string; thumb?: string; description?: string }[];
  /** Set by openFigureView: when it was asked, where the panel was put, and the panel's id. */
  at?: number;
  position?: { top: number; left: number };
  floatId?: string;
};

/** The name of an image among a figure's images: its role, and its part when it has one. */
export const imageLabel = (im: CorpusFigureImage) => (im.roleLabel ?? im.role) + (im.part ? ` · ${im.part}` : '');

/** The words under an image: its own when it was added about the figure, else the figure's description. */
export const imageWords = (figure: CorpusFigure, im: CorpusFigureImage) =>
  im.about ? [im.caption, im.description].filter(Boolean).join(' — ') : figure.description ?? '';

/** A figure as the floating viewer takes it, opened at one of its images. */
export function figureViewOf(figure: CorpusFigure, image: CorpusFigureImage, thumb?: string | null): FigureView {
  const where = [figure.book?.cite || figure.book?.title, figure.page ? `p. ${figure.page}` : ''].filter(Boolean).join(', ');
  return {
    imageId: image.id,
    thumb: thumb ?? image.thumb ?? undefined,
    title: [figureTitle(figure), where].filter(Boolean).join(' · '),
    readerUrl: figure.readerUrl ?? null,
    description: imageWords(figure, image),
    images: figure.images.map((im) => ({
      id: im.id,
      label: imageLabel(im),
      group: im.group,
      thumb: im.thumb ?? undefined,
      description: imageWords(figure, im),
    })),
  };
}

/**
 * Shows an image of a figure enlarged, in the floating viewer (widget figure_view_popup).
 * One viewer at a time: an open one is closed first.
 */
export async function openFigureView(plugin: RNPlugin, view: FigureView): Promise<void> {
  const before = (await plugin.storage.getSession<FigureView>(corpusFigureViewKey)) as FigureView | undefined;
  if (before?.floatId) await plugin.window.closeFloatingWidget(before.floatId).catch(() => {});
  const screenWidth = typeof window !== 'undefined' ? window.screen?.availWidth ?? 1400 : 1400;
  const position = { top: 70, left: Math.max(20, Math.round(screenWidth * 0.12)) };
  await plugin.storage.setSession(corpusFigureViewKey, { ...view, at: Date.now(), position });
  const floatId = await plugin.window.openFloatingWidget(FIGURE_VIEW_POPUP, position, undefined, false);
  await plugin.storage.setSession(corpusFigureViewKey, { ...view, at: Date.now(), position, floatId });
}
