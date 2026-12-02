import { AppEvents, ReactRNPlugin } from '@remnote/plugin-sdk';
import { ancestorIds } from '../pdf_source_pins';
import { safeRemTextToString } from '../pdfUtils';
import { corpusRequest } from './index';

/**
 * Follow the Queue in the Corpus Reader: while the mode is on, each card the queue shows
 * is told to the corpus provider (`follow-queue`, docs/Corpus-Provider.md), and again when
 * its answer is revealed, so the provider's reader can open the passage the card comes
 * from. The plugin knows nothing about the reader; it only says which Rem is on screen.
 *
 * Nothing waits for the provider: the queue never slows down for it. Call
 * registerFollowQueueInReader once from the index widget.
 */
export const FOLLOW_QUEUE = 'follow-queue';

const MAX_TEXT = 300;
const TIMEOUT_MS = 10_000;

let on = false;
let currentCardId: string | undefined;
let currentRevealed = false;

async function tell(plugin: ReactRNPlugin, payload: Record<string, unknown>) {
  try {
    await corpusRequest(plugin, FOLLOW_QUEUE, payload, { timeoutMs: TIMEOUT_MS });
  } catch (e) {
    console.warn('[FollowQueueReader] the provider did not take the card:', (e as Error).message);
  }
}

async function send(plugin: ReactRNPlugin, cardId: string, revealed: boolean) {
  const card = await plugin.card.findOne(cardId);
  const rem = card ? await plugin.rem.findOne(card.remId) : undefined;
  // The queue may have moved on during the reads.
  if (!on || !rem || cardId !== currentCardId) return;
  const text = (await safeRemTextToString(plugin, rem.text)).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  await tell(plugin, { remId: rem._id, cardId, ancestors: await ancestorIds(rem), text, revealed });
}

export function registerFollowQueueInReader(plugin: ReactRNPlugin) {
  plugin.event.addListener(AppEvents.QueueLoadCard, undefined, (data: any) => {
    currentCardId = data?.cardId;
    currentRevealed = false;
    if (on && currentCardId) void send(plugin, currentCardId, false);
  });
  // Card Clusters reveal each member in turn: the one revealed is the one on screen.
  plugin.event.addListener(AppEvents.RevealAnswer, undefined, (data: any) => {
    if (data?.cardId) currentCardId = data.cardId;
    currentRevealed = true;
    if (on && currentCardId) void send(plugin, currentCardId, true);
  });
  plugin.event.addListener(AppEvents.QueueExit, undefined, () => {
    currentCardId = undefined;
    currentRevealed = false;
    if (on) void tell(plugin, { stop: true });
  });
}

/** The reader plays the audio of the passage it found for the card on screen (or stops it). */
export async function playPassageInReader(plugin: ReactRNPlugin) {
  if (!on) {
    await plugin.app.toast('Turn on "Follow the Queue in the Corpus Reader" first.');
    return;
  }
  try {
    const answer = await corpusRequest<{ found?: boolean; audio?: boolean }>(plugin, FOLLOW_QUEUE, { play: true }, { timeoutMs: TIMEOUT_MS });
    if (answer && answer.found === false) await plugin.app.toast('The reader found no passage for this card.');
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
    'Follow the Queue in the Corpus Reader: on. Keep the reader open in the browser; it opens the passage of each card.'
  );
  if (currentCardId) await send(plugin, currentCardId, currentRevealed);
}
