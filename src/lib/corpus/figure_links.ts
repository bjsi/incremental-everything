import { AppEvents, BuiltInPowerupCodes, PluginRem, ReactRNPlugin, RichTextInterface, RNPlugin } from '@remnote/plugin-sdk';
import {
  LINK_FIGURES_POPUP,
  corpusFigurePowerupCode,
  corpusFigureImagesPowerupCode,
  corpusFigureStoredSlotCode,
  corpusFiguresLiveKey,
  corpusFiguresListPowerupCode,
  corpusFiguresListPowerupSlug,
  corpusFigureTypedKey,
  corpusFigureHotspotKey,
  FIGURE_PIN_HOTSPOT,
  FIGURE_SUGGEST_FLOAT,
  corpusFigurePowerupSlug,
  corpusFigureRefSlotCode,
  corpusFigureRemsKey,
  corpusFigureSuggestKey,
} from '../consts';
import { showNotice } from '../notice';
import { ancestorIds, selectedOrFocusedRems } from '../pdf_source_pins';
import { getPdfInfoFromHighlight } from '../pdfUtils';
import { sanitizeRichTextForSetText } from '../richTextSanitize';
import { resolveRemTextAsTitle, resolveRemTextSegments } from '../richTextRemRefs';
import { CorpusFigure, corpusWhy, fetchFigureImage, figureTitle, figureViewOf, FIND_FIGURES, imageLabel, openFigureView } from './figures';
import { hasLatex, toRemRichText } from './latex';
import { corpusRequest, hasCorpusCapability } from './index';

/**
 * Figure mentions as pinned references (docs/Corpus-Provider.md, `figure-mentions`).
 *
 * A note says "(see Fig. 7)". The corpus provider knows the figure; this puts a pinned
 * Rem Reference right after those words, leading to a small **figure Rem** ("Fig. 7 Kelvin
 * wave pattern") kept under a "Figures" Rem of the book's notes. The note's own words are
 * not touched. The figure Rem carries the Corpus Figure powerup, which does two things:
 * its pins are drawn as a small picture icon instead of a pushpin (registerCorpusFigurePinCSS), and
 * RemNote's hover popup over a pin shows the figure's images, fetched from the provider
 * (widgets/figure_reference_popup). No image is stored in RemNote for this.
 *
 * Links are made by the command, or offered in a notice when a document is opened; the
 * notice's review must be accepted before anything is written.
 */
export const FIGURE_MENTIONS = 'figure-mentions';

/** A cheap look before asking the provider: a caption word followed by a number. */
const MENTION_HINT =
  /\b(fig(?:s|ure|ures|ura|uras)?|tab(?:le|les|ela|elas)?|quadros?|gr[áa]ficos?|plates?|pranchas?|fotos?)\s*\.?\s*(?:n[ºo°]\.?\s*)?[\dIVXA-Z]/i;
/** Between the text parts sent to the provider: nothing a mention can run across. */
const PART_BREAK = ' • ';
const BATCH = 150;
const TIMEOUT_MS = 90_000;
/** A document larger than this is not looked through on opening. */
const SUGGEST_MAX_REMS = 20000;
/** A document opened again this long after it was looked through is looked through again. */
const RELOOK_AFTER_MS = 20_000;
const SUGGEST_DELAY_MS = 2500;

export interface FigureMention {
  /** The mention as written ("Fig. 7"). */
  match: string;
  /** Which occurrence of `match` in the Rem's text, from 0. */
  nth: number;
  figure: CorpusFigure & { ref: string };
}

export interface RemFigureMentions {
  remId: string;
  /** The Rem's text, cut short, for the review. */
  snippet: string;
  mentions: FigureMention[];
}

export interface LinkFiguresContext {
  title: string;
  items: RemFigureMentions[];
  noticeId?: string;
}

type Part = { field: 'text' | 'backText'; index: number; text: string };

const isTextEl = (el: any) => typeof el === 'string' || (el && el.i === 'm' && typeof el.text === 'string');
const textOf = (el: any): string => (typeof el === 'string' ? el : el.text);

/** The Rem's text elements, front then back, each where it sits. */
function partsOf(rem: PluginRem): Part[] {
  const out: Part[] = [];
  (['text', 'backText'] as const).forEach((field) =>
    ((rem[field] ?? []) as any[]).forEach((el, index) => {
      if (isTextEl(el) && textOf(el)) out.push({ field, index, text: textOf(el) });
    })
  );
  return out;
}

/** The part and offset where the nth occurrence of `match` ends. */
function locate(parts: Part[], match: string, nth: number): { part: Part; end: number } | null {
  let seen = 0;
  for (const part of parts) {
    let at = part.text.indexOf(match);
    while (at >= 0) {
      if (seen === nth) return { part, end: at + match.length };
      seen++;
      at = part.text.indexOf(match, at + match.length);
    }
  }
  return null;
}

const isPinTo = (el: any, remIds: Set<string>) => !!el && typeof el === 'object' && el.i === 'q' && el.pin && remIds.has(el._id);

const corpusFigureImagesSlug = corpusFigureImagesPowerupCode.toLowerCase();

// --- the figure Rems ----------------------------------------------------------

/** figure ref ("book|key") → the Rem that stands for it, remembered across sessions. */
async function figureRemMap(plugin: RNPlugin): Promise<Record<string, string>> {
  return ((await plugin.storage.getSynced<Record<string, string>>(corpusFigureRemsKey)) as Record<string, string>) ?? {};
}

/** Every figure Rem of the knowledge base, by its ref (the powerup is the truth; the map is a shortcut). */
async function indexFigureRems(plugin: RNPlugin): Promise<Record<string, string>> {
  const powerup = await plugin.powerup.getPowerupByCode(corpusFigurePowerupCode);
  const map: Record<string, string> = {};
  for (const rem of (await powerup?.taggedRem()) ?? []) {
    const ref = (await rem.getPowerupProperty(corpusFigurePowerupCode, corpusFigureRefSlotCode))?.trim();
    if (ref) map[ref] = rem._id;
  }
  await plugin.storage.setSynced(corpusFigureRemsKey, map);
  return map;
}

/** The ref of a figure Rem, or undefined when the Rem is not one. */
export async function figureRefOfRem(rem: PluginRem): Promise<string | undefined> {
  if (!(await rem.hasPowerup(corpusFigurePowerupCode))) return undefined;
  return (await rem.getPowerupProperty(corpusFigurePowerupCode, corpusFigureRefSlotCode))?.trim() || undefined;
}

/** The ref of the figure a Rem shows: its own, or its parent's when it is a figure Rem's "Images" child. */
export async function figureRefShownAt(plugin: RNPlugin, rem: PluginRem): Promise<string | undefined> {
  const own = await figureRefOfRem(rem);
  if (own) return own;
  const parent = rem.parent ? await plugin.rem.findOne(rem.parent) : undefined;
  return parent ? figureRefOfRem(parent) : undefined;
}

/**
 * The "Images" child of a figure Rem, made when missing. The figure's images are drawn under
 * it: RemNote's reference popup shows the figure Rem as the root of a small editor, and a
 * root gets no plugin widget, but its children do.
 */
async function ensureImagesRem(plugin: RNPlugin, figure: PluginRem): Promise<void> {
  for (const child of await figure.getChildrenRem()) {
    if (await child.hasPowerup(corpusFigureImagesPowerupCode)) return;
  }
  const child = await plugin.rem.createRem();
  if (!child) return;
  await child.setText(['Images']);
  await child.addPowerup(corpusFigureImagesPowerupCode);
  await child.setParent(figure, 0);
}

const STORED_MAX = 4;

/**
 * The fallback copy: the figure's images stored in RemNote, in the text of the figure Rem's
 * "Images" child, so the figure still shows where the provider cannot be reached (the helper
 * down, the web app, a phone). Stored again when the provider's images change (another
 * upscale, another one shown first). Returns true when it stored.
 */
export async function storeFigureImages(plugin: RNPlugin, imagesRem: PluginRem, figure: CorpusFigure): Promise<boolean> {
  const images = (figure.images ?? []).slice(0, STORED_MAX);
  const ids = images.map((im) => im.id).join(',');
  if (!ids) return false;
  const stored = (await imagesRem.getPowerupProperty(corpusFigureImagesPowerupCode, corpusFigureStoredSlotCode))?.trim();
  if (stored === ids) return false;
  // Claimed first: another widget of the same figure, open elsewhere, then leaves it alone.
  await imagesRem.setPowerupProperty(corpusFigureImagesPowerupCode, corpusFigureStoredSlotCode, [ids]);
  try {
    const text: unknown[] = [];
    for (const image of images) {
      const got = await fetchFigureImage(plugin, image.id);
      const parsed = await plugin.richText.parseFromMarkdown(`![](data:${got.mime};base64,${got.data})`);
      const element = (parsed ?? []).find((el) => typeof el !== 'string' && (el as any).i === 'i');
      if (!element) throw new Error('RemNote did not store the image');
      if (text.length) text.push('\n');
      if (images.length > 1) text.push(`${imageLabel(image)}\n`);
      text.push(element);
    }
    await imagesRem.setText(text as RichTextInterface);
    return true;
  } catch (e) {
    await imagesRem.setPowerupProperty(corpusFigureImagesPowerupCode, corpusFigureStoredSlotCode, [stored ?? '']);
    throw e;
  }
}

/**
 * Hides, or shows again, the own line of every "Images" Rem (bullet, stored images, tag).
 * Hidden while the provider answers, so only the live figure drawn under the Rem shows;
 * shown otherwise, so the stored images stand in. Said by the figure widget through session
 * storage, because RemNote takes a plugin's CSS only from its main widget
 * (registerFigureImagesLine, there).
 */
export async function setFigureImagesLineHidden(plugin: RNPlugin, hidden: boolean): Promise<void> {
  if (((await plugin.storage.getSession<boolean>(corpusFiguresLiveKey)) ?? false) !== hidden) {
    await plugin.storage.setSession(corpusFiguresLiveKey, hidden);
  }
}

/** In the main widget: the CSS that follows setFigureImagesLineHidden. Shown at start. */
export async function registerFigureImagesLine(plugin: ReactRNPlugin): Promise<void> {
  // Collapsed, not display:none, so RemNote's editor still measures the Rem.
  const apply = async () => {
    const hidden = !!(await plugin.storage.getSession<boolean>(corpusFiguresLiveKey));
    await plugin.app.registerCSS(
      'corpus-figure-images-line',
      hidden
        ? `[data-rem-container-tags~="${corpusFigureImagesSlug}" i] > [data-node-id] {
             height: 0 !important; min-height: 0 !important; overflow: hidden !important; visibility: hidden !important;
           }`
        : ''
    );
  };
  await plugin.storage.setSession(corpusFiguresLiveKey, false);
  plugin.event.addListener(AppEvents.StorageSessionChange, corpusFiguresLiveKey, () => void apply());
  await apply();
}

/** A figure Rem written before v1.0.287 keeps its caption's formulas as \\( … \\): made RemNote LaTeX. */
async function latexOfFigureRem(rem: PluginRem): Promise<void> {
  const text = (rem.text ?? []) as any[];
  if (!text.some((el) => isTextEl(el) && hasLatex(textOf(el)))) return;
  const next = text.flatMap((el) =>
    isTextEl(el) && hasLatex(textOf(el))
      ? toRemRichText(textOf(el)).map((piece) => (typeof piece === 'string' && typeof el !== 'string' ? { ...el, text: piece } : piece))
      : [el]
  );
  await rem.setText(next as RichTextInterface);
}

/** Every figure Rem gets its "Images" child (figure Rems made before v1.0.279 have none). */
export async function ensureFigureImagesRems(plugin: RNPlugin): Promise<void> {
  try {
    const powerup = await plugin.powerup.getPowerupByCode(corpusFigurePowerupCode);
    const lists = new Set<string>();
    for (const rem of (await powerup?.taggedRem()) ?? []) {
      if (!(await figureRefOfRem(rem))) continue;
      await ensureImagesRem(plugin, rem);
      await latexOfFigureRem(rem);
      if (rem.parent) lists.add(rem.parent);
    }
    // The Figures Rems made before v1.0.284: tagged, and moved to the top of their document.
    for (const id of lists) {
      const list = await plugin.rem.findOne(id);
      const root = list?.parent ? await plugin.rem.findOne(list.parent) : undefined;
      if (list && root) await dressFiguresList(list, root);
      if (list) await sortFiguresList(plugin, list);
    }
  } catch (e) {
    console.warn('[corpus figures] Images Rems not checked', e);
  }
}

/**
 * A Rem's name on one line, '' when it has none. Never a bare richText.toString: a Rem
 * under the notes root with an image stored in a shape its validator rejects threw
 * "Invalid input" out of the whole Link Figure Mentions. resolveRemTextAsTitle reads the
 * text runs itself, and leaves pins out.
 */
async function plainText(plugin: RNPlugin, rem: PluginRem) {
  const name = await resolveRemTextAsTitle(plugin, rem.text);
  return name === 'Untitled' ? '' : name;
}

/**
 * The figure Rems of a Figures Rem in their order: "Fig. 2" before "Fig. 10", figures before
 * tables. Done here, not by RemNote's Auto Sort, whose alphabetical order puts 10 before 2.
 * Only a list found out of order is touched.
 */
async function sortFiguresList(plugin: RNPlugin, list: PluginRem): Promise<void> {
  const children = await list.getChildrenRem();
  const figures: { rem: PluginRem; name: string }[] = [];
  for (const child of children) {
    if (await child.hasPowerup(corpusFigurePowerupCode)) figures.push({ rem: child, name: await plainText(plugin, child) });
  }
  const sorted = [...figures].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  const now = children.slice(0, figures.length).map((c) => c._id);
  if (sorted.every((f, i) => f.rem._id === now[i])) return;
  for (let i = 0; i < sorted.length; i++) await sorted[i].rem.setParent(list, i);
}

/** A Figures Rem carries its tag and is the first child of its document. */
async function dressFiguresList(list: PluginRem, root: PluginRem): Promise<void> {
  if (!(await list.hasPowerup(corpusFiguresListPowerupCode))) await list.addPowerup(corpusFiguresListPowerupCode);
  if ((await root.getChildrenRem())[0]?._id !== list._id) await list.setParent(root, 0);
}

/** The "Figures" Rem of a book: under the root of its notes, else under a "Corpus Figures" document. */
async function figuresParent(plugin: RNPlugin, figure: CorpusFigure, cache: Map<string, PluginRem>): Promise<PluginRem> {
  const key = figure.book?.id ?? '';
  const known = cache.get(key);
  if (known) return known;
  const notesId = figure.book?.notesRemId ?? undefined;
  let root = notesId ? await plugin.rem.findOne(notesId) : undefined;
  let name = 'Figures';
  if (!root) {
    root = (await plugin.rem.findByName(['Corpus Figures'], null)) ?? undefined;
    if (!root) {
      root = await plugin.rem.createRem();
      if (!root) throw new Error('RemNote did not create the Corpus Figures document');
      await root.setText(['Corpus Figures']);
      await root.setIsDocument(true);
    }
    name = figure.book?.cite || figure.book?.title || 'Other';
  }
  for (const child of await root.getChildrenRem()) {
    if ((await child.hasPowerup(corpusFiguresListPowerupCode)) || (await plainText(plugin, child)) === name) {
      await dressFiguresList(child, root);
      cache.set(key, child);
      return child;
    }
  }
  const parent = await plugin.rem.createRem();
  if (!parent) throw new Error('RemNote did not create the Figures Rem');
  await parent.setText([name]);
  await parent.setParent(root, 0);
  await parent.addPowerup(corpusFiguresListPowerupCode);
  cache.set(key, parent);
  return parent;
}

/** The Rem that stands for a figure, made the first time one of its mentions is linked. */
async function figureRem(
  plugin: RNPlugin,
  figure: CorpusFigure & { ref: string },
  state: { map: Record<string, string>; indexed: boolean; parents: Map<string, PluginRem>; made?: number }
): Promise<PluginRem> {
  const check = async (id?: string) => {
    const rem = id ? await plugin.rem.findOne(id) : undefined;
    return rem && (await figureRefOfRem(rem)) === figure.ref ? rem : undefined;
  };
  let rem = await check(state.map[figure.ref]);
  if (!rem && !state.indexed) {
    state.map = await indexFigureRems(plugin);
    state.indexed = true;
    rem = await check(state.map[figure.ref]);
  }
  if (rem) {
    await ensureImagesRem(plugin, rem);
    return rem;
  }
  const parent = await figuresParent(plugin, figure, state.parents);
  rem = await plugin.rem.createRem();
  if (!rem) throw new Error('RemNote did not create the figure Rem');
  const label = (figure.label ?? '').trim();
  const caption = (figure.caption ?? '').trim();
  // The caption's formulas become RemNote LaTeX: the corpus writes them between \\( and \\).
  const text: unknown[] = [];
  if (label) text.push({ i: 'm', b: true, text: label });
  if (caption && caption.toLowerCase() !== label.toLowerCase()) text.push(...toRemRichText(`${label ? ' ' : ''}${caption}`));
  await rem.setText((text.length ? text : ['Figure']) as RichTextInterface);
  await rem.addPowerup(corpusFigurePowerupCode);
  await rem.setPowerupProperty(corpusFigurePowerupCode, corpusFigureRefSlotCode, [figure.ref]);
  await rem.setParent(parent);
  await ensureImagesRem(plugin, rem);
  await sortFiguresList(plugin, parent);
  state.map[figure.ref] = rem._id;
  state.made = (state.made ?? 0) + 1;
  await plugin.storage.setSynced(corpusFigureRemsKey, state.map);
  return rem;
}

/**
 * The figure Rems of these figures, each found, or made as a linked mention makes it (under
 * "Figures" in the notes of its book). For whoever wants to refer to a figure without a
 * mention to pin it after: the bridge's `figure-rem` (lib/bridge/media_bridge_figure_ops.ts).
 * `ref` names the figure; `label`, `caption` and `book` are what a new Rem is made from.
 */
export async function ensureFigureRems(plugin: RNPlugin, figures: (CorpusFigure & { ref: string })[]) {
  const state = { map: await figureRemMap(plugin), indexed: false, parents: new Map<string, PluginRem>(), made: 0 };
  const rems: Record<string, string> = {};
  const failures: { ref: string; error: string }[] = [];
  for (const figure of figures) {
    try {
      rems[figure.ref] = (await figureRem(plugin, figure, state))._id;
    } catch (e) {
      failures.push({ ref: figure.ref, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { rems, made: state.made, failures };
}

// --- finding the mentions -----------------------------------------------------

/**
 * The figures the provider knows among what these Rems name, mentions already pinned left
 * out, and a figure Rem's mention of its own figure too. Rems whose text names nothing figure-like are never sent.
 */
export async function findFigureMentions(plugin: RNPlugin, rems: PluginRem[]): Promise<RemFigureMentions[]> {
  const figureRemIds = new Set(Object.values(await figureRemMap(plugin)));
  const hinted = rems
    .map((rem) => ({ rem, parts: partsOf(rem) }))
    .filter(({ parts }) => parts.some((p) => MENTION_HINT.test(p.text)));
  // A figure Rem's text opens with the figure's own label ("Fig. 5 …"): that is not a mention,
  // so a mention of the Rem's own figure is dropped (ownRef), while its caption may still name
  // other figures ("… based on data in Table 9"). Images Rems and the Figures list hold no notes.
  const wanted: { rem: PluginRem; parts: Part[]; ownRef?: string }[] = [];
  for (const one of hinted) {
    if ((await one.rem.hasPowerup(corpusFigureImagesPowerupCode)) || (await one.rem.hasPowerup(corpusFiguresListPowerupCode))) continue;
    wanted.push({ ...one, ownRef: await figureRefOfRem(one.rem) });
  }
  const out: RemFigureMentions[] = [];
  for (let start = 0; start < wanted.length; start += BATCH) {
    const batch = wanted.slice(start, start + BATCH);
    const items = [];
    for (const { rem, parts } of batch) {
      const item: Record<string, unknown> = {
        remId: rem._id,
        ancestors: await ancestorIds(rem),
        text: parts.map((p) => p.text).join(PART_BREAK),
      };
      if (await rem.hasPowerup(BuiltInPowerupCodes.PDFHighlight)) {
        const { pdfRemId, pageIndex } = await getPdfInfoFromHighlight(plugin as ReactRNPlugin, rem);
        if (pdfRemId) item.sourceRemId = pdfRemId;
        if (pageIndex) item.page = pageIndex;
      }
      items.push(item);
    }
    const res = await corpusRequest<{ items?: { remId: string; mentions?: FigureMention[] }[] }>(
      plugin,
      FIGURE_MENTIONS,
      { items },
      { timeoutMs: TIMEOUT_MS }
    );
    for (const { rem, parts, ownRef } of batch) {
      const found = res.items?.find((it) => it.remId === rem._id)?.mentions ?? [];
      const open = found.filter((m) => {
        if (ownRef && m.figure?.ref === ownRef) return false;
        const at = m.figure?.ref ? locate(parts, m.match, m.nth) : null;
        if (!at) return false;
        // Already linked: the mention ends its text part and a figure pin follows.
        const next = ((rem[at.part.field] ?? []) as any[])[at.part.index + 1];
        return !(at.end === at.part.text.length && isPinTo(next, figureRemIds));
      });
      if (open.length) {
        // The whole text: the review popup cuts it around each mention, wherever that is.
        const text = parts.map((p) => p.text).join(' ').replace(/\s+/g, ' ').trim();
        out.push({ remId: rem._id, snippet: text.slice(0, 8000), mentions: open });
      }
    }
  }
  return out;
}

// --- writing the pins ---------------------------------------------------------

/**
 * Put a pinned reference to the figure's Rem right after each mention. The words stay as
 * they are: a text element is only split where the pin goes in. Returns how many pins
 * were written and how many mentions were no longer where they had been found.
 */
export async function linkFigureMentions(plugin: RNPlugin, items: RemFigureMentions[]) {
  const state = { map: await figureRemMap(plugin), indexed: false, parents: new Map<string, PluginRem>() };
  let linked = 0;
  let missed = 0;
  for (const item of items) {
    const rem = await plugin.rem.findOne(item.remId);
    if (!rem) {
      missed += item.mentions.length;
      continue;
    }
    const fields: Record<'text' | 'backText', any[] | undefined> = {
      text: rem.text ? [...(rem.text as any[])] : undefined,
      backText: rem.backText ? [...(rem.backText as any[])] : undefined,
    };
    const touched = new Set<'text' | 'backText'>();
    // Last mention first: a split moves only what comes after it.
    const placed = item.mentions
      .map((m) => ({ m, at: locate(partsOf(rem), m.match, m.nth) }))
      .sort((a, b) =>
        !a.at || !b.at
          ? 0
          : a.at.part.field !== b.at.part.field
          ? a.at.part.field === 'backText'
            ? -1
            : 1
          : b.at.part.index - a.at.part.index || b.at.end - a.at.end
      );
    for (const { m, at } of placed) {
      const list = at ? fields[at.part.field] : undefined;
      if (!at || !list) {
        missed++;
        continue;
      }
      const target = await figureRem(plugin, m.figure, state);
      const el = list[at.part.index];
      const whole = textOf(el);
      const left = whole.slice(0, at.end);
      const right = whole.slice(at.end);
      const piece = (text: string) => (typeof el === 'string' ? text : { ...el, text });
      const pin = { i: 'q', _id: target._id, pin: true };
      list.splice(at.part.index, 1, ...(right ? [piece(left), pin, piece(right)] : [piece(left), pin]));
      touched.add(at.part.field);
      linked++;
    }
    if (touched.has('text')) await rem.setText(sanitizeRichTextForSetText(fields.text as RichTextInterface));
    if (touched.has('backText')) await rem.setBackText(sanitizeRichTextForSetText(fields.backText as RichTextInterface));
  }
  return { linked, missed };
}

const count = (items: RemFigureMentions[]) => items.reduce((n, it) => n + it.mentions.length, 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function runLink(plugin: ReactRNPlugin, rems: PluginRem[], where: string) {
  try {
    const items = await findFigureMentions(plugin, rems);
    if (!items.length) {
      await plugin.app.toast(`Link Figure Mentions: no figure of your corpus is named ${where} (or all are linked already).`);
      return;
    }
    const { linked, missed } = await linkFigureMentions(plugin, items);
    await plugin.app.toast(`🖼 ${plural(linked, 'figure mention')} linked${missed ? `; ${missed} not found again` : ''}.`);
  } catch (e) {
    await plugin.app.toast(`Link Figure Mentions: ${corpusWhy(e)}`);
  }
}

/** Command: Link Figure Mentions, on the focused or selected Rems. */
export async function linkFigureMentionsCommand(plugin: ReactRNPlugin) {
  const rems = await selectedOrFocusedRems(plugin);
  if (!rems.length) {
    await plugin.app.toast('Link Figure Mentions: put the cursor in a Rem first.');
    return;
  }
  await runLink(plugin, rems, rems.length === 1 ? 'in this Rem' : 'in these Rems');
}

/** Command: the same over the focused Rem (or the selected ones) and everything under it. */
export async function linkFigureMentionsInTree(plugin: ReactRNPlugin) {
  const roots = await selectedOrFocusedRems(plugin);
  if (!roots.length) {
    await plugin.app.toast('Link Figure Mentions: put the cursor in the Rem whose descendants to look through.');
    return;
  }
  const seen = new Set<string>();
  const rems: PluginRem[] = [];
  for (const root of roots) {
    for (const rem of [root, ...(await root.getDescendants())]) {
      if (!seen.has(rem._id)) {
        seen.add(rem._id);
        rems.push(rem);
      }
    }
  }
  await plugin.app.toast(`Link Figure Mentions: looking through ${plural(rems.length, 'Rem')}…`);
  await runLink(plugin, rems, 'under this Rem');
}

// --- the suggestion ------------------------------------------------------------

export async function figureSuggestionsOn(plugin: RNPlugin): Promise<boolean> {
  return (await plugin.storage.getSynced<boolean>(corpusFigureSuggestKey)) !== false;
}

/** Command: turn the suggestion on document opening on or off. */
export async function toggleFigureSuggestions(plugin: ReactRNPlugin) {
  const on = !(await figureSuggestionsOn(plugin));
  await plugin.storage.setSynced(corpusFigureSuggestKey, on);
  await plugin.app.toast(
    on
      ? '🖼 Figure links will be suggested when a document that names figures of your corpus is opened.'
      : 'Figure links are no longer suggested. Link Figure Mentions still works.'
  );
}

/**
 * Index widget: when a Rem is opened as a document (a PDF included: its highlights are its
 * descendants), look through it once per session for figure mentions that can be linked,
 * and offer them in a notice. Nothing is written until the notice's review is accepted.
 */
export function registerFigureLinkSuggestions(plugin: ReactRNPlugin) {
  // Per document: when it was last looked through and the mentions offered then. A document
  // opened again is looked through again (its notes may have changed), but the same mentions
  // are not offered twice in a session.
  const looked = new Map<string, { at: number; offered: string }>();
  const fresh = (remId: string) => Date.now() - (looked.get(remId)?.at ?? 0) < RELOOK_AFTER_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  plugin.event.addListener(AppEvents.GlobalOpenRem, undefined, (message: any) => {
    const remId = message?.remId as string | undefined;
    if (!remId || fresh(remId)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        if (fresh(remId) || !(await figureSuggestionsOn(plugin))) return;
        if (!(await hasCorpusCapability(plugin, FIGURE_MENTIONS))) return;
        const doc = await plugin.rem.findOne(remId);
        if (!doc) return;
        const before = looked.get(remId)?.offered ?? '';
        looked.set(remId, { at: Date.now(), offered: before });
        const rems = [doc, ...(await doc.getDescendants())];
        if (rems.length > SUGGEST_MAX_REMS) {
          console.log(`[Corpus] figure links: "${remId}" has ${rems.length} Rems, more than ${SUGGEST_MAX_REMS}: not looked through`);
          return;
        }
        const items = await findFigureMentions(plugin, rems);
        if (!items.length) return;
        const offered = items.map((it) => `${it.remId}:${it.mentions.map((m) => `${m.match}#${m.nth}`).join(',')}`).join('|');
        if (offered === before) return;
        looked.set(remId, { at: Date.now(), offered });
        const title = (await plainText(plugin, doc)).slice(0, 80) || 'this document';
        const noticeId = `figure-links-${remId}`;
        const figures = new Set(items.flatMap((it) => it.mentions.map((m) => m.figure.ref))).size;
        const data: LinkFiguresContext = { title, items, noticeId };
        await showNotice(plugin, {
          id: noticeId,
          title: 'Figure mentions',
          message: `“${title}” names ${plural(figures, 'figure')} of your corpus in ${plural(items.length, 'Rem')} (${plural(
            count(items),
            'mention'
          )}). Review them to pin each figure after its mention.`,
          tone: 'info',
          action: { label: 'Review', popup: LINK_FIGURES_POPUP, data },
        });
      } catch (e) {
        console.warn('[Corpus] figure link suggestion failed', e);
      }
    }, SUGGEST_DELAY_MS);
  });
}

// --- the suggestion while typing ------------------------------------------------

/** What the caret-side panel offers: the mention just typed and its figure. */
export interface TypedFigureOffer {
  remId: string;
  mention: FigureMention;
  at: number;
  floatId?: string;
  /** Set by the panel when the user turns the offer down (Esc): not offered again. */
  dismissed?: boolean;
}

/** The text before the caret ends in a mention ("… see Fig. 7"), closing bracket or stop allowed. */
const TYPED_MENTION = new RegExp(`${MENTION_HINT.source}[\\w.\\-–]*[)\\]]?$`, 'i');
const TYPED_DELAY_MS = 450;
const CARET_OFFSET_PX = 26;

/**
 * Index widget: while the user types, a mention of a figure the provider knows ("Fig. 7",
 * in a Rem of that figure's book) is answered by a small panel under the caret, with the
 * figure. Tab pins the figure after the mention; Esc, or typing on, leaves it. Follows the
 * same on/off as the suggestion on opening a document.
 */
export function registerFigureTypingSuggestions(plugin: ReactRNPlugin) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let floatId: string | undefined;
  const close = async () => {
    const id = floatId;
    floatId = undefined;
    if (id) await plugin.window.closeFloatingWidget(id).catch(() => {});
  };
  plugin.event.addListener(AppEvents.EditorTextEdited, undefined, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const selection = (await plugin.editor.getSelection()) as any;
        const editorText = await plugin.editor.getFocusedEditorText();
        const caretAt = selection?.range && selection.range.start === selection.range.end ? selection.range.start : -1;
        // The text runs themselves, pins left out and the end not trimmed: a space typed
        // after the mention means the user typed on.
        const before =
          editorText && caretAt >= 0
            ? (await resolveRemTextSegments(plugin, await plugin.richText.substring(editorText, 0, caretAt)))
                .filter((seg) => seg.kind !== 'pin')
                .map((seg) => seg.text)
                .join('')
            : '';
        if (!before || !TYPED_MENTION.test(before.slice(-80))) return void (await close());
        if (!(await figureSuggestionsOn(plugin)) || !(await hasCorpusCapability(plugin, FIGURE_MENTIONS))) return void (await close());
        const rem = await plugin.focus.getFocusedRem();
        if (!rem) return void (await close());
        const mentions = (await findFigureMentions(plugin, [rem]))[0]?.mentions ?? [];
        // The mention at the caret: the last one the text before the caret ends with.
        const tail = before.replace(/[)\].,;:\s]+$/, '');
        const mention = [...mentions].reverse().find((m) => tail.endsWith(m.match));
        if (!mention) return void (await close());
        const last = (await plugin.storage.getSession<TypedFigureOffer>(corpusFigureTypedKey)) as TypedFigureOffer | undefined;
        const same = last && last.remId === rem._id && last.mention.match === mention.match && last.mention.nth === mention.nth;
        if (same && last?.dismissed) return void (await close());
        const caret = await plugin.editor.getCaretPosition();
        const position = { top: (caret?.y ?? 200) + CARET_OFFSET_PX, left: caret?.x ?? 400 };
        if (floatId && (await plugin.window.isFloatingWidgetOpen(floatId))) {
          await plugin.window.setFloatingWidgetPosition(floatId, position);
        } else {
          floatId = await plugin.window.openFloatingWidget(FIGURE_SUGGEST_FLOAT, position, undefined, false);
        }
        await plugin.storage.setSession(corpusFigureTypedKey, { remId: rem._id, mention, at: Date.now(), floatId } as TypedFigureOffer);
      } catch (e) {
        console.warn('[Corpus] figure suggestion while typing failed', e);
      }
    }, TYPED_DELAY_MS);
  });
}

// --- a click on a figure pin ---------------------------------------------------

/**
 * Index widget: a click on a reference to a figure Rem (its pin) opens the figure enlarged,
 * in the floating viewer, at once. RemNote hands the click on a reference to a Rem with a
 * plugin's powerup to that plugin (AppEvents.ClickRemReference, keyed by the powerup's code)
 * and then leaves its own click alone; hovering still opens the reference popup. The event
 * carries no modifier keys, so every click does this, Shift included.
 */
export function registerFigurePinClick(plugin: ReactRNPlugin) {
  let busy = false;
  plugin.event.addListener(AppEvents.ClickRemReference, corpusFigurePowerupCode, async (message: any) => {
    if (busy || !message?.remId) return;
    busy = true;
    try {
      await openFigureOfRem(plugin, message.remId);
    } finally {
      busy = false;
    }
  });

  // In the flashcard queue RemNote keeps the click on a reference to itself (it opens the
  // reference popup) and tells no plugin. It does tell of the mouse coming over a reference,
  // with where: a small unseen floating spot is put there, over the pin, and takes the click.
  let spotId: string | undefined;
  let known: Set<string> | undefined;
  const asked = new Set<string>();
  let opening = false;
  plugin.event.addListener(AppEvents.MouseOverLink, undefined, async (message: any) => {
    try {
      const remId = message?.remId as string | undefined;
      if (!remId || typeof message.clientX !== 'number' || opening) return;
      // Quick: the spot must be there before the click. The figure Rems are known from the
      // plugin's own list, read once; a Rem not in it is asked about only the first time.
      if (!known) known = new Set(Object.values(await figureRemMap(plugin)));
      if (!known.has(remId)) {
        if (asked.has(remId)) return;
        asked.add(remId);
        const rem = await plugin.rem.findOne(remId);
        if (!rem || !(await figureRefOfRem(rem))) return;
        known.add(remId);
      }
      opening = true;
      if (!(await inQueueNow(plugin))) return;
      if (spotId && (await plugin.window.isFloatingWidgetOpen(spotId))) return;
      await plugin.storage.setSession(corpusFigureHotspotKey, { remId, at: Date.now() });
      const half = FIGURE_HOTSPOT_PX / 2;
      spotId = await plugin.window.openFloatingWidget(
        FIGURE_PIN_HOTSPOT,
        { top: Math.max(0, message.clientY - half), left: Math.max(0, message.clientX - half) },
        undefined,
        false
      );
    } catch (e) {
      console.warn('[Corpus] figure pin spot failed', e);
    } finally {
      opening = false;
    }
  });
}

/** The flashcard queue is showing. TEST_SPOT_EVERYWHERE is for trying the spot in the editor. */
const TEST_SPOT_EVERYWHERE = false;
const inQueueNow = async (plugin: RNPlugin) => TEST_SPOT_EVERYWHERE || (await plugin.queue.getCurrentQueueScreenType()) !== undefined;

/** The side of the spot put over a figure pin in the queue. */
export const FIGURE_HOTSPOT_PX = 30;

/** Opens the figure a figure Rem stands for in the floating viewer; the Rem itself when the provider is away. */
export async function openFigureOfRem(plugin: RNPlugin, remId: string): Promise<void> {
  const rem = await plugin.rem.findOne(remId);
  try {
    const ref = rem ? await figureRefOfRem(rem) : undefined;
    if (!ref) return;
    const res = await corpusRequest<{ figures?: CorpusFigure[] }>(plugin, FIND_FIGURES, { figureRefs: [ref] }, { timeoutMs: 20_000 });
    const figure = res.figures?.[0];
    const image = figure?.images?.[0];
    if (!figure || !image) {
      await plugin.app.toast('The corpus has no image of this figure.');
      return;
    }
    await openFigureView(plugin, figureViewOf(figure, image));
  } catch (e) {
    // No provider here (the helper down, the web app, a phone): the Rem itself has the images.
    console.warn('[Corpus] figure not opened', e);
    if (rem) await plugin.window.openRem(rem);
  }
}

// --- the look of a figure pin --------------------------------------------------

/** A framed picture (a sun over two hills), drawn in lines: the figure pin's icon, as a CSS mask. */
const FIGURE_ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="3" y="4" width="18" height="16" rx="2.5"/>' +
      '<circle cx="8.5" cy="9" r="1.5"/>' +
      '<path d="M3.5 18l5-4 3 2.5 3.5-3.5 5.5 5"/>' +
      '</svg>'
  );

/**
 * A pin to a figure Rem is drawn as a picture, not a pushpin. A reference container
 * carries the referenced Rem's tags in `data-rem-tags` (see registerPinReferenceCSS), so
 * the powerup's slug singles these pins out. Only the mask of the pin's own icon is swapped.
 */
export async function registerCorpusFigurePinCSS(plugin: ReactRNPlugin) {
  const pin = `[data-test="Rem Reference Container"][data-rem-reference-pin="true"][data-rem-reference-id][data-rem-tags~="${corpusFigurePowerupSlug}" i]`;
  const list = `.rem[data-rem-tags~="${corpusFiguresListPowerupSlug}" i]`;
  await plugin.app.registerCSS(
    'corpus-figure-pin',
    `
    ${pin} {
      border: none !important;
      padding: 0 !important;
    }
    /* RemNote draws a pin as a span masked with its pushpin (.rem-reference__pin, the mask set
       inline). Only that mask and its colour are swapped: the pin's own elements stay as they
       are, so it is hovered, clicked and focused like any other pin. As a mask, the icon takes
       the theme's accent in light and dark alike. */
    ${pin} .rem-reference__pin {
      -webkit-mask-image: url("${FIGURE_ICON}") !important;
      mask-image: url("${FIGURE_ICON}") !important;
      background-color: var(--rn-clr-border-accent, #3B82F6) !important;
      opacity: 0.85;
      transition: opacity 0.12s, transform 0.12s;
    }
    ${pin}:hover .rem-reference__pin {
      opacity: 1;
      transform: scale(1.12);
    }
    /* The "Figures" Rem of a book's notes (the CorpusFiguresList tag): the picture icon in the
       bullet's place, the name bold in an accent gradient, a dashed rule under it. The bullet
       stays where it is, unseen, so it is still clicked and dragged. */
    ${list} [data-test="Rem Bullet Container"] {
      position: relative;
    }
    ${list} [data-test="Rem Bullet Container"] [data-test="Rem Bullet"] {
      opacity: 0;
    }
    ${list} [data-test="Rem Bullet Container"]::before {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 19px;
      height: 19px;
      transform: translate(-50%, -50%);
      pointer-events: none;
      background-color: var(--rn-clr-border-accent, #3B82F6);
      -webkit-mask: url("${FIGURE_ICON}") center / contain no-repeat;
      mask: url("${FIGURE_ICON}") center / contain no-repeat;
    }
    ${list} .rem-text {
      border-bottom: 1px dashed color-mix(in srgb, var(--rn-clr-border-accent, #3B82F6) 45%, transparent);
      padding-bottom: 2px;
    }
    ${list} .rem-text .linear-editor-item {
      font-weight: 750;
      font-size: 1.06em;
      background: linear-gradient(90deg, var(--rn-clr-border-accent, #3B82F6), #14b8a6);
      -webkit-background-clip: text;
      background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    ${list} [data-test="Tag Bar"] .hierarchy-editor__tag-bar__tag:has(.rem-powerup-icon) {
      display: none;
    }
    /* The figure Rems themselves: the powerup's tag is noise in the Figures list. */
    [data-rem-tags~="${corpusFigurePowerupSlug}" i] [data-test="Tag Bar"] .hierarchy-editor__tag-bar__tag:has(.rem-powerup-icon) {
      display: none;
    }
  `
  );
}
