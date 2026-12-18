import { AppEvents, PluginRem, ReactRNPlugin } from '@remnote/plugin-sdk';
import { queueIncRemShownKey } from '../consts';
import { remToActionItemType } from '../incremental_rem/action_items';
import { ancestorIds } from '../pdf_source_pins';
import { getIncrementalReadingPosition, getPdfInfoFromHighlight, safeRemTextToString } from '../pdfUtils';
import { corpusRequest } from './index';

/**
 * Follow the Queue in the Corpus Reader: while the mode is on, each card the queue shows
 * is told to the corpus provider (`follow-queue`, docs/Corpus-Provider.md), and again when
 * its answer is revealed, so the provider's reader can open the passage the card comes
 * from. So is each Incremental Rem the queue shows, which has no answer to wait for. The
 * plugin knows nothing about the reader; it only says which Rem is on screen.
 *
 * Nothing waits for the provider: the queue never slows down for it. Call
 * registerFollowQueueInReader once from the index widget.
 */
export const FOLLOW_QUEUE = 'follow-queue';

const TIMEOUT_MS = 10_000;
// The queue widget's signal is read right after it is written. An older one is what was
// left by an Incremental Rem shown before this module started listening.
const INC_REM_SIGNAL_FRESH_MS = 5_000;

/** What the queue widget leaves in the session at each Incremental Rem it mounts for. */
interface IncRemShown {
  remId: string;
  at: number;
}

type OnScreen =
  | { kind: 'card'; cardId: string; revealed: boolean }
  | { kind: 'incRem'; remId: string };

let on = false;
let screen: OnScreen | undefined;

const idOf = (item: OnScreen) => (item.kind === 'card' ? `card:${item.cardId}` : `rem:${item.remId}`);

async function tell(plugin: ReactRNPlugin, payload: Record<string, unknown>) {
  try {
    await corpusRequest(plugin, FOLLOW_QUEUE, payload, { timeoutMs: TIMEOUT_MS });
  } catch (e) {
    console.warn('[FollowQueueReader] the provider did not take the queue item:', (e as Error).message);
  }
}

async function remPayload(plugin: ReactRNPlugin, rem: PluginRem) {
  const text = (await safeRemTextToString(plugin, rem.text)).replace(/\s+/g, ' ').trim();
  return { remId: rem._id, ancestors: await ancestorIds(rem), text };
}

/**
 * What kind of Incremental Rem this is and, in a PDF, where: a highlight's page, or the
 * page the reading of the PDF has reached.
 */
async function incRemPlace(plugin: ReactRNPlugin, rem: PluginRem) {
  const place: { incRem: string; sourceRemId?: string; page?: number } = { incRem: 'rem' };
  try {
    const item = await remToActionItemType(plugin, rem, { silent: true });
    if (!item) return place;
    place.incRem = item.type;
    let page: number | null = null;
    if (item.type === 'pdf-highlight') page = (await getPdfInfoFromHighlight(plugin, rem)).pageIndex;
    else if (item.type === 'pdf') page = await getIncrementalReadingPosition(plugin, rem._id, item.rem._id);
    else return place;
    place.sourceRemId = item.rem._id;
    if (page) place.page = page;
  } catch (e) {
    console.warn('[FollowQueueReader] could not read where the Incremental Rem is:', e);
  }
  return place;
}

async function send(plugin: ReactRNPlugin, item: OnScreen) {
  let payload: Record<string, unknown>;
  if (item.kind === 'card') {
    const card = await plugin.card.findOne(item.cardId);
    const rem = card ? await plugin.rem.findOne(card.remId) : undefined;
    if (!rem) return;
    payload = { ...(await remPayload(plugin, rem)), cardId: item.cardId, revealed: item.revealed };
  } else {
    const rem = await plugin.rem.findOne(item.remId);
    if (!rem) return;
    // Nothing is hidden on an Incremental Rem: its passage may open at once.
    payload = { ...(await remPayload(plugin, rem)), ...(await incRemPlace(plugin, rem)), revealed: true };
  }
  // The queue may have moved on during the reads.
  if (!on || !screen || idOf(screen) !== idOf(item)) return;
  await tell(plugin, payload);
}

export function registerFollowQueueInReader(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.QueueLoadCard, undefined, (data: any) => {
    // An Incremental Rem loads without a card id; which one it is comes from its widget, below.
    if (!data?.cardId) {
      if (screen?.kind === 'card') screen = undefined;
      return;
    }
    screen = { kind: 'card', cardId: data.cardId, revealed: false };
    if (on) void send(plugin, screen);
  });
  // Card Clusters reveal each member in turn: the one revealed is the one on screen.
  plugin.event.addListener(AppEvents.RevealAnswer, undefined, (data: any) => {
    const cardId = data?.cardId ?? (screen?.kind === 'card' ? screen.cardId : undefined);
    if (!cardId) return;
    screen = { kind: 'card', cardId, revealed: true };
    if (on) void send(plugin, screen);
  });
  plugin.event.addListener(AppEvents.QueueExit, undefined, () => {
    screen = undefined;
    if (on) void tell(plugin, { stop: true });
  });
  // The Incremental Rem turns. The widget may mount more than once in a turn (an extract
  // made, a view switched): the Rem is told once, until a card or another Rem takes the screen.
  plugin.track(async (rp) => {
    const shown = await rp.storage.getSession<IncRemShown>(queueIncRemShownKey);
    if (!shown?.remId || Date.now() - shown.at > INC_REM_SIGNAL_FRESH_MS) return;
    if (screen?.kind === 'incRem' && screen.remId === shown.remId) return;
    screen = { kind: 'incRem', remId: shown.remId };
    if (on) void send(plugin, screen);
  });
}

/** The reader plays the audio of the passage it found for the card on screen (or stops it). */
export async function playPassageInReader(plugin: ReactRNPlugin) {
  if (!on) {
    await plugin.app.toast('Turn on "Follow the Queue in the Corpus Reader" first.');
    return;
  }
  const what = screen?.kind === 'incRem' ? 'Incremental Rem' : 'card';
  try {
    const answer = await corpusRequest<{ found?: boolean; audio?: boolean }>(plugin, FOLLOW_QUEUE, { play: true }, { timeoutMs: TIMEOUT_MS });
    if (answer && answer.found === false) await plugin.app.toast(`The reader found no passage for this ${what}.`);
    else if (answer && answer.audio === false) await plugin.app.toast('The passage has no audio in the reader yet.');
  } catch (e) {
    await plugin.app.toast(`The Corpus Reader did not answer: ${(e as Error).message}`);
  }
}

export async function toggleFollowQueueInReader(plugin: ReactRNPlugin) {
  on = !on;
  if (!on) {
    await tell(plugin, { stop: true });
    await plugin.app.toast('Follow the Queue in the Corpus Reader: off');
    return;
  }
  await plugin.app.toast(
    'Follow the Queue in the Corpus Reader: on. Keep the reader open in the browser; it opens the passage of each card and Incremental Rem.'
  );
  if (screen) await send(plugin, screen);
}
