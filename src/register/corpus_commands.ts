import { ReactRNPlugin } from '@remnote/plugin-sdk';
import {
  askYourSourcesCommandId,
  checkStatementCommandId,
  checkStatementsInTreeCommandId,
  findInterferenceCommandId,
  findSourcesCommandId,
  findSourcesInTreeCommandId,
  followQueueInCorpusReaderCommandId,
  playPassageInCorpusReaderCommandId,
  findFigureInCorpusCommandId,
  sendImageToCorpusCommandId,
  linkFigureMentionsCommandId,
  linkFigureMentionsInTreeCommandId,
  toggleFigureSuggestionsCommandId,
  openInCorpusReaderCommandId,
} from '../lib/consts';
import { getCorpusStatus } from '../lib/corpus';
import { OPEN_IN_READER, openInCorpusReader } from '../lib/corpus/open_in_reader';
import {
  FIGURE_MENTIONS,
  linkFigureMentionsCommand,
  linkFigureMentionsInTree,
  registerFigureLinkSuggestions,
  registerFigureTypingSuggestions,
  registerFigurePinClick,
  toggleFigureSuggestions,
} from '../lib/corpus/figure_links';
import { ADD_FIGURE, FIND_FIGURES, findFigureInCorpus, registerCorpusOpenPdf, sendImageToCorpus } from '../lib/corpus/figures';
import { FOLLOW_QUEUE, playPassageInReader, registerFollowQueueInReader, toggleFollowQueueInReader } from '../lib/corpus/follow_queue_reader';
import {
  askYourSourcesCommand,
  checkStatementCommand,
  checkStatementsInTree,
  findInterferenceCommand,
  findSources,
  findSourcesInTree,
  SEMANTIC_SEARCH,
} from '../lib/find_sources';

/** First look shortly after startup (never on its path), then again until the provider is there. */
const FIRST_CHECK_MS = 8_000;
const RECHECK_MS = 5 * 60_000;

let registered = false;
let readerRegistered = false;
let followRegistered = false;
let figuresRegistered = false;
let sendImageRegistered = false;
let figureLinksRegistered = false;

/**
 * The commands that need a corpus provider able to search by meaning (`semantic-search`,
 * docs/Corpus-Provider.md), reached through the AI helper: Find Sources, Check Statement,
 * Ask Your Sources, Find Interference and the tree versions. They are not Media Bridge commands, and Pin
 * Source Quote, which only needs the AI helper, stays registered for everyone.
 *
 * Open in Corpus Reader is registered on its own capability, `open-in-reader`: a provider
 * may have a reader and no search, or the reverse.
 *
 * Registered only once the provider reports the capability, so users without one never see
 * them: looked at shortly after startup, then every few minutes until it answers (the helper
 * may start after RemNote). The SDK cannot unregister a command, so a provider that goes
 * away later leaves them in place until the next reload; until then they explain what is
 * missing (findSourcesUnavailable). Call once from the index widget.
 */
export function registerCorpusCommands(plugin: ReactRNPlugin) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = async () => {
    if (registered && readerRegistered && figuresRegistered && sendImageRegistered && figureLinksRegistered) return;
    const status = await getCorpusStatus(plugin, { force: true });
    const offers = (capability: string) => status.available && status.capabilities.includes(capability);
    if (!readerRegistered && offers(OPEN_IN_READER)) {
      readerRegistered = true;
      console.log(`[Corpus] ${status.name ?? 'provider'} has a reader: Open in Corpus Reader registered`);
      // The provider's own reader (a page in the browser), opened on the passage the focused
      // Rem comes from: a PDF highlight, a note under a book, an extract the reader made.
      await plugin.app.registerCommand({
        id: openInCorpusReaderCommandId,
        name: 'Open in Corpus Reader',
        description: "Open your corpus provider's reader on the passage this Rem comes from.",
        quickCode: 'oir',
        action: async () => openInCorpusReader(plugin),
      });
    }
    if (!followRegistered && offers(FOLLOW_QUEUE)) {
      followRegistered = true;
      // The provider's reader follows the queue: it opens the passage each card or
      // Incremental Rem comes from. A switch: the same command turns it off.
      registerFollowQueueInReader(plugin);
      await plugin.app.registerCommand({
        id: followQueueInCorpusReaderCommandId,
        name: 'Follow the Queue in the Corpus Reader',
        description: "Turn on or off: your corpus provider's reader opens the passage of each flashcard and Incremental Rem the queue shows.",
        quickCode: 'fqr',
        action: async () => toggleFollowQueueInReader(plugin),
      });
      await plugin.app.registerCommand({
        id: playPassageInCorpusReaderCommandId,
        name: 'Play the Passage in the Corpus Reader',
        description: 'While following the queue: the reader plays the audio of the passage it found for this card or Incremental Rem (again: stops it).',
        keyboardShortcut: 'opt+shift+p',
        quickCode: 'ppr',
        action: async () => playPassageInReader(plugin),
      });
    }
    if (!figuresRegistered && offers(FIND_FIGURES)) {
      figuresRegistered = true;
      // The provider keeps the figures of the library's books: the ones the focused Rem
      // names ("Fig. 2.1") or speaks of, in a popup; one is inserted under the Rem.
      registerCorpusOpenPdf(plugin);
      await plugin.app.registerCommand({
        id: findFigureInCorpusCommandId,
        name: 'Find Figure in Corpus',
        description: "Show the figures of your library this Rem names or speaks of, and insert one under it.",
        quickCode: 'ffc',
        action: async () => findFigureInCorpus(plugin),
      });
    }
    if (!sendImageRegistered && offers(ADD_FIGURE)) {
      sendImageRegistered = true;
      // An image of the focused Rem into the provider's index, with its role (an upscale, a
      // redraw, an explanatory or mnemonic image) and the figure or passage it belongs to.
      await plugin.app.registerCommand({
        id: sendImageToCorpusCommandId,
        name: 'Send Image to Corpus',
        description: "Add this Rem's image to your corpus provider's image index, with its role and the figure it belongs to.",
        quickCode: 'sic',
        action: async () => sendImageToCorpus(plugin),
      });
    }
    if (!figureLinksRegistered && offers(FIGURE_MENTIONS)) {
      figureLinksRegistered = true;
      // "Fig. 7" in a note gets a pinned reference to the figure's Rem right after it; the pin
      // shows the figure on hover. Offered in a notice when a document is opened, too.
      registerFigureLinkSuggestions(plugin);
      registerFigureTypingSuggestions(plugin);
      registerFigurePinClick(plugin);
      await plugin.app.registerCommand({
        id: linkFigureMentionsCommandId,
        name: 'Link Figure Mentions',
        description: 'Pin each figure of your corpus this Rem names ("Fig. 7") right after its mention; hover the pin to see the figure.',
        quickCode: 'lfm',
        action: async () => linkFigureMentionsCommand(plugin),
      });
      await plugin.app.registerCommand({
        id: linkFigureMentionsInTreeCommandId,
        name: 'Link Figure Mentions in descendants',
        quickCode: 'lfmd',
        action: async () => linkFigureMentionsInTree(plugin),
      });
      await plugin.app.registerCommand({
        id: toggleFigureSuggestionsCommandId,
        name: 'Suggest Figure Links when a document opens: on / off',
        quickCode: 'sfl',
        action: async () => toggleFigureSuggestions(plugin),
      });
    }
    // Whatever is still missing is looked for again later (the helper may start after RemNote).
    if (timer) clearTimeout(timer);
    if (!offers(SEMANTIC_SEARCH) || !readerRegistered || !figuresRegistered || !sendImageRegistered || !figureLinksRegistered) timer = setTimeout(() => void check(), RECHECK_MS);
    if (registered || !offers(SEMANTIC_SEARCH)) return;
    registered = true;
    console.log(`[Corpus] ${status.name ?? 'provider'} searches by meaning: Find Sources commands registered`);

    // Find the passages of the user's library that say what the selected Rems say, by
    // meaning; reviewed from a notice, then pinned.
    await plugin.app.registerCommand({
      id: findSourcesCommandId,
      name: 'Find Sources (by meaning)',
      quickCode: 'fsq',
      action: async () => findSources(plugin),
    });
    // Check the selected Rems' statements against the library: Find Sources, then Claude's
    // verdict (✅ ⚠️ ❌ ❔) and observation from the passages found, written as a Check Rem.
    await plugin.app.registerCommand({
      id: checkStatementCommandId,
      name: 'Check Statement against Sources',
      quickCode: 'cks',
      action: async () => checkStatementCommand(plugin),
    });
    // Ask the library a question (or about a topic) written in the Rem: the passages that
    // answer it, then Claude's answer from them, written under the Rem with its quotes.
    await plugin.app.registerCommand({
      id: askYourSourcesCommandId,
      name: 'Ask Your Sources',
      quickCode: 'ask',
      action: async () => askYourSourcesCommand(plugin),
    });
    // What the selected Rems could be confused with in the library (memory interference: the
    // same frame with another value or referent), and what contradicts or confirms them; the
    // statements are quoted and pinned under the Rem after review.
    await plugin.app.registerCommand({
      id: findInterferenceCommandId,
      name: 'Find Interference',
      description:
        'Find what in your library this note could be confused with (similar but distinct), and what contradicts or confirms it, with pinned quotes.',
      quickCode: 'intf',
      action: async () => findInterferenceCommand(plugin),
    });
    // The same over a whole summary or course document, one review for the batch.
    await plugin.app.registerCommand({
      id: findSourcesInTreeCommandId,
      name: 'Find Sources (by meaning) in descendants',
      quickCode: 'fsqd',
      action: async () => findSourcesInTree(plugin),
    });
    await plugin.app.registerCommand({
      id: checkStatementsInTreeCommandId,
      name: 'Check Statements against Sources in descendants',
      quickCode: 'cksd',
      action: async () => checkStatementsInTree(plugin),
    });
  };
  timer = setTimeout(() => void check().catch((e) => console.warn('[Corpus] command check failed', e)), FIRST_CHECK_MS);
}
