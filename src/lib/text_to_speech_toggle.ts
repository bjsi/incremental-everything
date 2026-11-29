// Toggle RemNote's built-in Text to Speech powerup (`tts`) on the Rem(s) the user is on,
// from the editor or the queue.
//
// RemNote ships the toggle only as the editor command `/tts` ("Text to Speech", quick
// code tts, no default shortcut; read in the 1.30.8 bundle): it adds or removes the
// powerup on the selected Rems and needs an editor, so it cannot reach the card on screen
// in the queue. The powerup applies recursively: a Rem below one that has it is read
// aloud too, which is what the native toggle reports as "on" (hasRecursivePowerup).
//
// Targets: in the queue, the card or IncRem on screen (a live previewer selection wins,
// see lib/queue_target), resolved once per queue turn so a late keypress cannot land on
// the next card (lib/queue_turn). In the editor, the selection through
// lib/editor_selection (Omnibar-resilient), else the focused Rem.

import { BuiltInPowerupCodes, PluginRem, RNPlugin, SelectionType } from '@remnote/plugin-sdk';
import { getEffectiveSelection } from './editor_selection';
import { isQueueUrl } from './open_in_window';
import { resolveQueueCommandTarget } from './queue_target';
import { captureQueuePress, createTurnTargetResolver } from './queue_turn';
import { showMessageDialog } from './message_dialog';

const TTS_CODE = BuiltInPowerupCodes.TextToSpeech;

/** How far up the tree to look for an ancestor that already carries the powerup. */
const MAX_ANCESTOR_DEPTH = 40;

const resolveQueueTarget = createTurnTargetResolver<string>(
  async (plugin) => (await resolveQueueCommandTarget(plugin)).remId
);

async function editorTargetIds(plugin: RNPlugin): Promise<string[]> {
  const selection = await getEffectiveSelection(plugin);
  if (selection?.type === SelectionType.Rem && selection.remIds?.length) return selection.remIds;
  if (selection?.type === SelectionType.Text && selection.remId) return [selection.remId];
  const focused = await plugin.focus.getFocusedRem();
  return focused ? [focused._id] : [];
}

/** The nearest ancestor that has the powerup itself, so a Rem inherits it from there. */
async function inheritedFrom(
  rem: PluginRem,
  memo: Map<string, PluginRem | null>
): Promise<PluginRem | null> {
  const walked: string[] = [];
  let current = await rem.getParentRem();
  let found: PluginRem | null = null;
  for (let depth = 0; current && depth < MAX_ANCESTOR_DEPTH; depth++) {
    const known = memo.get(current._id);
    if (known !== undefined) {
      found = known;
      break;
    }
    walked.push(current._id);
    if (await current.hasPowerup(TTS_CODE)) {
      found = current;
      break;
    }
    current = await current.getParentRem();
  }
  for (const id of walked) memo.set(id, found);
  return found;
}

const remName = async (plugin: RNPlugin, rem: PluginRem): Promise<string> => {
  const text = (await plugin.richText.toString(rem.text ?? [])).trim();
  return text.length > 40 ? `${text.slice(0, 39)}…` : text || 'Untitled';
};

const plural = (n: number) => `${n} Rem${n === 1 ? '' : 's'}`;

export async function toggleTextToSpeech(plugin: RNPlugin): Promise<void> {
  // Before any await: which queue turn this keypress belongs to.
  const press = captureQueuePress();
  const queueTarget = resolveQueueTarget(plugin, press);
  queueTarget.catch(() => undefined); // only awaited in the queue

  let remIds: string[];
  if (isQueueUrl(await plugin.window.getURL())) {
    const resolution = await queueTarget;
    if (resolution.status === 'moved') {
      await showMessageDialog(plugin, {
        title: 'Text to Speech not changed',
        message:
          'The queue moved to the next card before this shortcut could tell which card it was meant for, so it changed nothing.',
        detail: 'Press it again on the card you want.',
        tone: 'info',
      });
      return;
    }
    remIds = resolution.value ? [resolution.value] : [];
  } else {
    remIds = await editorTargetIds(plugin);
  }

  const rems = remIds.length ? ((await plugin.rem.findMany(remIds)) ?? []) : [];
  if (!rems.length) {
    await plugin.app.toast('No Rem for Text to Speech: place the cursor in a Rem, or select Rems.');
    return;
  }

  const direct = await Promise.all(rems.map((r) => r.hasPowerup(TTS_CODE)));

  // Every target has it itself → turn it off on all of them (the native toggle's "off").
  if (direct.every(Boolean)) {
    for (const rem of rems) await rem.removePowerup(TTS_CODE);
    // Removing it here does not silence a Rem that inherits it from an ancestor.
    const memo = new Map<string, PluginRem | null>();
    const stillOn: PluginRem[] = [];
    for (const rem of rems) {
      const source = await inheritedFrom(rem, memo);
      if (source) stillOn.push(source);
    }
    if (stillOn.length) {
      await plugin.app.toast(
        `Text to Speech removed, but still on through the ancestor “${await remName(plugin, stillOn[0])}”.`
      );
    } else {
      await plugin.app.toast(
        rems.length === 1 ? 'Text to Speech off.' : `Text to Speech off for ${plural(rems.length)}.`
      );
    }
    return;
  }

  // Otherwise turn it on where it is missing, unless an ancestor already gives it.
  const memo = new Map<string, PluginRem | null>();
  let added = 0;
  let inherited: PluginRem | null = null;
  let inheritedCount = 0;
  for (let i = 0; i < rems.length; i++) {
    if (direct[i]) continue;
    const source = await inheritedFrom(rems[i], memo);
    if (source) {
      inherited ??= source;
      inheritedCount++;
      continue;
    }
    await rems[i].addPowerup(TTS_CODE);
    added++;
  }

  if (added === 0 && inherited) {
    await plugin.app.toast(
      `Text to Speech is already on here, inherited from “${await remName(plugin, inherited)}”: toggle it on that Rem.`
    );
    return;
  }
  const note = inheritedCount ? ` (${plural(inheritedCount)} already had it from an ancestor)` : '';
  await plugin.app.toast(
    rems.length === 1 ? 'Text to Speech on.' : `Text to Speech on for ${plural(added)}${note}.`
  );
}
