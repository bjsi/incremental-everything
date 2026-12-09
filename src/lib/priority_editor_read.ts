// lib/priority_editor_read.ts
//
// What the editor's priority badge (widgets/priority_editor) reads about its Rem.
//
// RemNote mounts that widget once per visible Rem, and most visible Rems are neither
// Incremental Rems nor flashcards: the widget draws nothing for them. It used to find
// that out last, after resolving the card priority (a walk up the ancestors whenever
// the Rem has no value of its own, which is every plain Rem) and looking for a PDF or
// HTML host. With many Rems on screen those walks ran side by side and filled the
// plugin bridge (worst in Light Mode, where card Rems have no stored value either).
//
// Here the cheap facts come first: the display setting, the IncRem tag, the cards and
// the CardPriority tag. Only a Rem the widget will draw goes on to the rest.

import { PluginRem, RNPlugin } from '@remnote/plugin-sdk';
import { powerupCode, priorityEditorDisplayModeId } from './consts';
import { CardPriorityInfo, getCardPriority } from './card_priority';
import { IncrementalRem, getIncrementalRemFromRem } from './incremental_rem';
import { hasRemReadPoint } from './remReadPoint';
import { getIESetting } from './settings';

export interface PriorityEditorRemData {
  rem: PluginRem;
  incRemInfo: IncrementalRem | null;
  cardInfo: CardPriorityInfo | null;
  hasCards: boolean;
  /** The Rem carries the CardPriority powerup. */
  hasPowerup: boolean;
  hasReadPoint: boolean;
  displayMode: string;
  /** False when the widget shows nothing for this Rem: no further read is worth making. */
  drawn: boolean;
}

export async function readPriorityEditorRem(
  plugin: RNPlugin,
  remId: string
): Promise<PriorityEditorRemData | null> {
  const rem = await plugin.rem.findOne(remId);
  if (!rem) return null;

  const [rawMode, isIncRem] = await Promise.all([
    getIESetting(plugin, priorityEditorDisplayModeId),
    rem.hasPowerup(powerupCode),
  ]);
  const displayMode = rawMode || 'all';
  const notDrawn: PriorityEditorRemData = {
    rem,
    incRemInfo: null,
    cardInfo: null,
    hasCards: false,
    hasPowerup: false,
    hasReadPoint: false,
    displayMode,
    drawn: false,
  };
  if (displayMode === 'disable') return notDrawn;
  if (displayMode === 'incRemOnly' && !isIncRem) return notDrawn;

  const [cards, hasPowerup] = await Promise.all([rem.getCards(), rem.hasPowerup('cardPriority')]);
  const hasCards = !!cards && cards.length > 0;
  // The card side shows only in 'all' mode (the widget's showCardEditor).
  const showsCard = displayMode === 'all' && (hasCards || hasPowerup);
  if (!isIncRem && !showsCard) return notDrawn;

  const [incRemInfo, cardInfo] = await Promise.all([
    isIncRem ? getIncrementalRemFromRem(plugin, rem, { knownTagged: true }) : Promise.resolve(null),
    // The cards are already here: the resolution does not ask for them again.
    showsCard ? getCardPriority(plugin, rem, { preloadedCards: cards ?? [] }) : Promise.resolve(null),
  ]);

  // Read-point indicator. One extra property read, and only for IncRems.
  const hasReadPoint = incRemInfo ? await hasRemReadPoint(rem) : false;

  return {
    rem,
    incRemInfo,
    cardInfo,
    hasCards,
    hasPowerup,
    hasReadPoint,
    displayMode,
    drawn: true,
  };
}
