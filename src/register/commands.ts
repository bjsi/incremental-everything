import {
  ReactRNPlugin,
  RNPlugin,
  SelectionType,
  PluginRem,
  BuiltInPowerupCodes,
  RICH_TEXT_FORMATTING,
  RichTextInterface,
  RemType,
  QueueInteractionScore,
} from '@remnote/plugin-sdk';
import { openMasteryDrill } from '../lib/mastery_drill_launch';
import { convertRemTree } from '../lib/markup_to_richtext';
import { aiTranscribeHighlight, restoreHighlightBeforeAi } from '../lib/ai_ocr';
import { pinSourceQuote, pinSourceQuotesInTree } from '../lib/pdf_source_pins';
import { toggleFollowQueueSources } from '../lib/follow_queue_sources';
import { sendFocusedPaneToAnotherWindow } from '../lib/send_to_window';
import { localizeMediaInRems } from '../lib/localize_media';
import { showMessageDialog } from '../lib/message_dialog';
import { openEditorReviewRecovery } from '../lib/editor_review_recovery';
import {
  addVideoTranscript,
  describeTranscript,
  shouldTidy,
  tidyTranscript,
  transcriptTargetForRem,
  TranscriptTarget,
} from '../lib/video_transcript';
import { TranscriptSource } from '../lib/youtube_transcript';
import { chooseLocalVideo, localVideoTitle, setCardVideo, setLocalVideo } from '../lib/local_video';
import { markRemsAsFreshlyCreated } from '../lib/incRemHelpers';
import { isHintNode } from '../lib/richTextSanitize';
import {
  powerupCode,
  currentIncRemKey,
  editorReviewTimerRemIdKey,
  recoverEditorReviewCommandId,
  pageRangeWidgetId,
  noIncRemTimerKey,
  alwaysUseLightModeOnMobileId,
  alwaysUseLightModeOnWebId,
  dismissedPowerupCode,
  currentSubQueueIdKey,
  dismissIncRemCommandId,
  pluginHubHiddenKey,
  showPluginHubCommandId,
  nextInQueueCommandId,
  togglePdfHighlightBordersCommandId,
  convertExtractedMarkupCommandId,
  aiTranscribeHighlightCommandId,
  restoreHighlightBeforeAiCommandId,
  pinSourceQuoteCommandId,
  pinSourceQuotesInTreeCommandId,
  localizeMediaCommandId,
  localizeMediaTreeCommandId,
  currentIncrementalRemTypeKey,
  incremReviewStartTimeKey,
  allCardPriorityInfoKey,
  allIncrementalRemKey,
  seenCardInSessionKey,
  seenRemInSessionKey,
  priorityCalcScopeRemIdsKey,
  sourceFloatingTargetKey,
  sourceFloatingActiveIdKey,
  sourceFloatingPositionKey,
  sourceFloatingDefaultPosition,
  preservedHistoryPowerupCode,
  priorityBandColorsReloadKey,
  priorityBandVerboseLogsKey,
  enableMasteryDrillId,
  enableFlashcardPrioritisationId,
  hasImagePowerupName,
  cardEnablementAnchorKey,
  parentPickConfirmCommandId,
  parentPickCancelCommandId,
  parentPickActiveIdKey,
  parentPickConfirmRequestKey,
  historyMoveActiveIdKey,
  historyMoveConfirmRequestKey,
} from '../lib/consts';
import { endParentPick } from '../lib/parent_pick';
import { endHistoryMove } from '../lib/history_move_end';
import { computeWeightedShieldBreakdown, formatDuration } from '../lib/utils';
import {
  planPreserveHistoryAndRemove,
  executePreserveHistoryAndRemove,
} from '../lib/history_transfer';
import {
  planTransferIncRemToParent,
  executeTransferIncRemToParent,
} from '../lib/incremental_rem/transfer';
import { resolvePowerupSlotDiagnostic } from '../lib/powerup_slot_compat';
import { dumpRawPowerupSlots } from '../lib/raw_slot_dump';
import { togglePdfHighlightBorders } from '../lib/ui_helpers';
import { CardPriorityInfo, expandCardInfosToCards, isPerCardDue } from '../lib/card_priority/types';
import { IncrementalRem as IncrementalRemType } from '../lib/incremental_rem/types';
import { buildDocumentScope } from '../lib/scope_helpers';
import { initIncrementalRem } from './powerups';
import { getIncrementalRemFromRem, getCurrentIncrementalRem, requestQueueDashboardRefocus } from '../lib/incremental_rem';
import {
  queueNextRepetition,
  captureQueueReviewSeconds,
  enqueueReviewJob,
  enqueueReviewJobs,
  newReviewJobId,
} from '../lib/incremental_rem/review_jobs';
import { safeRemTextToString, registerRemsAsPdfKnown, getActivePdfForIncRem, getAllPDFsInRem, getDescendantsToDepth, getRemCardContent, resolveSourcePopupTarget } from '../lib/pdfUtils';
import { getHoveredReference } from './events';
import { practicePriorityQueue, findPriorityQueueDoc, isQueueOpen } from '../lib/priority_review_document/queue_doc';
import { flashcardHistorySpec, clearHistoryShard } from '../lib/history_shards';
import {
  getOperatingSystem,
  getPlatform,
  isMobileDevice,
  isWebPlatform,
  shouldUseLightMode,
  computeShouldUseLightMode,
  getEffectivePerformanceMode,
  getFriendlyOSName,
  getFriendlyPlatformName,
  handleMobileDetectionOnStartup,
} from '../lib/mobileUtils';
import {
  computeSuperLightStatus,
  describeSuperLightStatus,
  getSuperLightDeviceOverride,
  getSuperLightStatus,
} from '../lib/super_light';
import { handleQuickPriorityChange } from '../lib/quick_priority';
import {
  removeAllCardPriorityTags,
  sanitizeAllRogueCardPriorityTags,
  updateAllCardPriorities,
  setCardPriority,
} from '../lib/card_priority';
import { createOpTimer, OpTimer } from '../lib/op_timer';
import dayjs from 'dayjs';
import { createTurnQueue } from '../lib/turn_queue';
import { holdCardPriorityCacheEntry, loadCardPriorityCache, rereadCardPriorityCacheWhenCardsExist } from '../lib/card_priority/cache';
import { loadIncrementalRemCache } from '../lib/incremental_rem/cache';
import {
  isHiddenSlotMigrated,
  isVisiblePrioritySlotRetired,
} from '../lib/card_priority/slot_access';
import {
  countCardPriorityTaggedRems,
  migrationProgressReporter,
  runCardPriorityHiddenSlotMigration,
  undoCardPriorityHiddenSlotMigration,
  isCleanSweep,
} from '../lib/card_priority/hidden_slot_migration';
import { computeClozeAutoPriority, ClozeAutoPriorityInfo } from '../lib/cloze_priority';
import {
  REMOVE_PARENT_POWERUP_CODE,
  REMOVE_FROM_QUEUE_POWERUP_CODE,
} from './queue_display_powerups';
import { getPerformanceMode } from '../lib/utils';
import { handleReviewInEditorRem } from '../lib/review_actions';
import { resolveQueueCommandTarget } from '../lib/queue_target';
import { getQueueVisibleCard } from '../lib/queue_visible_card';
import { pressCycleImageSize } from '../lib/image_size_session';
import {
  setRemReadPoint,
  isDescendantOf,
  findNearestAncestorIncRem,
  resolveReadPointIncRem,
} from '../lib/remReadPoint';
import {
  detectCase,
  nextCase,
  transformCase,
  transformTitleCase,
  parseAcronymList,
} from '../lib/text_case_converter_utils';
import {
  OUTLINE_SNAPSHOT_KEY,
  OutlineSnapshot,
  revertSnapshot,
  isMetaRem,
  getHeadingLevel,
  applyHeadingLevel,
  HeadingLevel,
} from '../lib/outline_restructure';
import {
  HEADING_SNAPSHOT_KEY,
  HeadingSnapshot,
  revertHeadingSnapshot,
} from '../lib/heading_assign';
import {
  registerSelectionTracker,
  getEffectiveSelection,
  getEffectiveSelectionWithSource,
} from '../lib/editor_selection';
import { createExtract } from '../lib/extract';
import {
  confirmNoDuplicateSource,
  registerRemPagesIfTracked,
  SOURCE_SITES_POPUP,
  websiteOfRem,
} from '../lib/duplicate_source';
import { bulletizeSelection } from '../lib/bulletize';
import {
  inlinizeListSelection,
  breakInlineListToChildren,
  restoreListRem,
} from '../lib/listify';
import { resolvePriorityTargets } from '../lib/priority_targets';
import { toggleTextToSpeech } from '../lib/text_to_speech_toggle';
// Static, not dynamic: any chunk a dynamic import() emits here is evaluated by
// the RemNote index sandbox as a classic script and dies on `import.meta`.
import {
  syncPriorityBands,
  removeAllPriorityBands,
  clearBandEligibilityCache,
  syncAllHighlightBands,
} from '../lib/priority_bands';
import { CARD_PRIORITY_CODE } from '../lib/card_priority/types';
import { batchPriorityTargetRemIdsKey, titleCaseAcronymsId } from '../lib/consts';
import {
  searchBrowseAckKey,
  searchBrowseFloatIdKey,
  searchBrowseRequestKey,
  searchBrowseWidgetId,
} from '../lib/consts';
import { getIESetting } from '../lib/settings';
import { copyTextToClipboard } from '../lib/clipboard';
import { collectRemIdChoices, copyRemIdPopupWidgetId } from '../lib/copy_rem_id';

// Opens a priority popup against one or many rems. Single-rem calls behave
// exactly as before; multi-rem calls hand the full id list to the widget through
// session storage (openPopup's contextData is not a reliable place for arrays
// the widget re-reads across renders) and flag batchMode so it applies to all.
async function openPriorityPopupForTargets(
  plugin: ReactRNPlugin,
  widgetId: 'priority' | 'priority_light',
  remIds: string[]
) {
  // Clear stale targets first so a widget that mounts mid-write can never read
  // the previous command's selection.
  await plugin.storage.setSession('priorityPopupTargetRemId', undefined);
  await plugin.storage.setSession(
    batchPriorityTargetRemIdsKey,
    remIds.length > 1 ? remIds : null
  );

  await plugin.widget.openPopup(widgetId, {
    remId: remIds[0],
    ...(remIds.length > 1 ? { batchMode: true, batchCount: remIds.length } : {}),
  });
}

export async function registerCommands(plugin: ReactRNPlugin) {
  // Subscribe to EditorSelectionChanged so getEffectiveSelection() can recover
  // multi-rem selections after Cmd+/ Omnibar steals focus. See lib/editor_selection.ts.
  registerSelectionTracker(plugin);

  // "Peek" toggle: show/hide the pdfextract & incremental marker borders over
  // PDF-viewer highlights, so a cluttered page can be read cleanly on demand.
  // Mirrors the highlight-toolbar button; both share the same local flag.
  // An Editor Review Timer lost to a crash or quit (lib/editor_review_recovery.ts).
  await plugin.app.registerCommand({
    id: recoverEditorReviewCommandId,
    name: 'Recover Interrupted Editor Review',
    quickCode: 'rer',
    action: async () => {
      if (!(await openEditorReviewRecovery(plugin))) {
        await plugin.app.toast('No interrupted Editor Review to recover.');
      }
    },
  });

  await plugin.app.registerCommand({
    id: togglePdfHighlightBordersCommandId,
    name: 'Toggle PDF Highlight Marker Borders',
    quickCode: 'tb',
    action: async () => {
      const enabled = await togglePdfHighlightBorders(plugin);
      await plugin.app.toast(
        enabled ? 'Highlight marker borders shown' : 'Highlight marker borders hidden (peek)'
      );
    },
  });

  // Convert literal markup left by PDF text-layer extraction into rich text.
  // RemNote's highlight extraction runs no parser, so formulas arrive as the
  // characters \[ ... \] and bold as **...**; this turns them into real nodes.
  await plugin.app.registerCommand({
    id: convertExtractedMarkupCommandId,
    name: 'Convert extracted markup to rich text',
    quickCode: 'cem',
    keyboardShortcut: 'opt+shift+m',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      if (!focused) {
        await plugin.app.toast('No focused rem — place your cursor in a rem first.');
        return;
      }
      const kids = await focused.getDescendants();
      const { scanned, converted } = await convertRemTree(
        plugin,
        focused._id,
        kids.length > 0
      );
      await plugin.app.toast(
        converted === 0
          ? `Nothing to convert (${scanned} rem${scanned === 1 ? '' : 's'} scanned).`
          : `Converted ${converted} of ${scanned} rem${scanned === 1 ? '' : 's'}.`
      );
    },
  });

  // Replace a PDF highlight's raw text layer with an AI transcription of the
  // highlighted region (formulae as KaTeX). Needs scripts/ai_ocr_helper.py running.
  await plugin.app.registerCommand({
    id: aiTranscribeHighlightCommandId,
    name: 'AI Transcribe PDF Highlight',
    quickCode: 'ait',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      if (!focused) {
        await plugin.app.toast('No focused rem — place your cursor in a PDF highlight Rem first.');
        return;
      }
      await aiTranscribeHighlight(plugin, focused._id);
    },
  });

  await plugin.app.registerCommand({
    id: restoreHighlightBeforeAiCommandId,
    name: 'Restore PDF Highlight Text Before AI',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      if (!focused) {
        await plugin.app.toast('No focused rem — place your cursor in the highlight Rem first.');
        return;
      }
      await restoreHighlightBeforeAi(plugin, focused._id);
    },
  });

  // Store externally linked images and audio in RemNote itself, so the rem no
  // longer depends on the server the link points at.
  const runLocalizeMedia = async (includeDescendants: boolean) => {
    const selection = await plugin.editor.getSelection();
    const focused = await plugin.focus.getFocusedRem();
    const roots =
      selection?.type === SelectionType.Rem
        ? (await plugin.rem.findMany(selection.remIds)) ?? []
        : focused
        ? [focused]
        : [];
    if (roots.length === 0) {
      await plugin.app.toast('No focused rem — place your cursor in a rem first.');
      return;
    }
    const rems = new Map<string, PluginRem>();
    for (const root of roots) {
      rems.set(root._id, root);
      if (!includeDescendants) continue;
      for (const descendant of await root.getDescendants()) rems.set(descendant._id, descendant);
    }
    // One report, at the end: a toast raised while another is still on screen
    // can vanish, so there is no progress toast (progress goes to the console),
    // and anything that failed is reported in a dialog rather than a toast.
    let result;
    try {
      result = await localizeMediaInRems(plugin, [...rems.values()]);
    } catch (error) {
      console.error('[localize-media] aborted', error);
      await showMessageDialog(plugin, {
        title: 'Storing linked media failed',
        message: String(error),
        tone: 'error',
      });
      return;
    }
    const { scanned, updatedRems, localized, failed } = result;
    const stored = `Stored ${localized} file${localized === 1 ? '' : 's'} in RemNote, updating ${updatedRems} rem${updatedRems === 1 ? '' : 's'}.`;
    if (failed.length > 0) {
      await showMessageDialog(plugin, {
        title: `${failed.length} linked file${failed.length === 1 ? '' : 's'} could not be stored`,
        message: `${stored} The following could not be fetched and stay linked:`,
        quote: failed.join('\n'),
        detail: 'In the browser a file is only reachable when its server allows cross-site requests; the desktop app has no such limit.',
        tone: 'error',
      });
      return;
    }
    await plugin.app.toast(
      localized === 0
        ? `No externally linked images or audio (${scanned} rem${scanned === 1 ? '' : 's'} scanned).`
        : stored
    );
  };

  await plugin.app.registerCommand({
    id: localizeMediaCommandId,
    name: 'Store linked images & audio in RemNote',
    quickCode: 'slm',
    action: async () => runLocalizeMedia(false),
  });

  await plugin.app.registerCommand({
    id: localizeMediaTreeCommandId,
    name: 'Store linked images & audio in RemNote (with descendants)',
    action: async () => runLocalizeMedia(true),
  });
  // Pin the focused Rem's source passage in the open PDF, reusing highlights already on the page.
  await plugin.app.registerCommand({
    id: pinSourceQuoteCommandId,
    name: 'Pin Source Quote',
    quickCode: 'psq',
    keyboardShortcut: 'opt+shift+q',
    action: async () => {
      await pinSourceQuote(plugin);
    },
  });

  // Same, for every Quote Rem in the focused Rem's subtree (the Rem included).
  await plugin.app.registerCommand({
    id: pinSourceQuotesInTreeCommandId,
    name: 'Pin Source Quote (Quote Rems in descendants)',
    quickCode: 'psqd',
    keyboardShortcut: 'ctrl+opt+shift+q',
    action: async () => {
      await pinSourceQuotesInTree(plugin);
    },
  });

  // Preserve history & remove: delete a rem's content (and its whole subtree)
  // the way native delete does, but first consolidate all repetition history in
  // the subtree — flashcards, Incremental and Dismissed powerups — onto the
  // target's Dismissed powerup so the Study Dashboard keeps the study time.
  await plugin.app.registerCommand({
    id: 'preserve-history-and-remove',
    name: 'Preserve history & remove',
    quickCode: 'phr',
    action: async () => {
      // Resolve the target rem in BOTH contexts — the focused rem in the editor,
      // or the current rem in the queue (the active card's rem, or the active
      // IncRem via session storage). Mirrors 'Review in Editor (Execute Repetition)'.
      let target: PluginRem | undefined;
      const url = await plugin.window.getURL();
      const isQueue = !!(url && url.includes('/flashcards'));
      if (isQueue) {
        const currentQueueItem = await plugin.queue.getCurrentCard();
        let remId = currentQueueItem?.remId;
        if (!remId) {
          remId = (await plugin.storage.getSession<string>(currentIncRemKey)) || undefined;
        }
        target = remId ? (await plugin.rem.findOne(remId)) || undefined : undefined;
      } else {
        target = await plugin.focus.getFocusedRem();
      }

      if (!target) {
        await plugin.app.toast(
          isQueue
            ? 'No active card or Incremental Rem in the queue.'
            : 'No focused rem — place your cursor in a rem first.'
        );
        return;
      }
      if (await target.hasPowerup(preservedHistoryPowerupCode)) {
        await plugin.app.toast('This rem is already a preserved-history tombstone.');
        return;
      }

      // Resolve the name up-front so the confirmation can name the exact rem —
      // critical in the queue, where the previewer/sidebar can hold a different
      // rem than the one you think is selected.
      const rawName = await safeRemTextToString(plugin, target.text);
      const remName = rawName.length > 80 ? rawName.slice(0, 80) + '…' : rawName;

      await plugin.app.toast('🔍 Scanning subtree…');
      const plan = await planPreserveHistoryAndRemove(plugin, target);

      const repCount = plan.merged.length;
      const timeStr = formatDuration(Math.round(plan.totalReviewSeconds)) || '0s';
      const historyLine =
        repCount > 0
          ? `• ${repCount} review(s) (≈ ${timeStr}) will be preserved on this rem`
          : `• No review history found — this will FULLY delete the rem`;

      const ok = confirm(
        `🪦 Preserve history & remove\n\n` +
          `Rem: "${remName}"\n\n` +
          (plan.descendantCount > 0
            ? `• ${plan.descendantCount} descendant rem(s) will be permanently deleted\n`
            : '') +
          (plan.cards.length > 0 ? `• ${plan.cards.length} flashcard(s) will be removed\n` : '') +
          `${historyLine}\n` +
          (plan.externalRefCount > 0
            ? `• ${plan.externalRefCount} reference(s) from elsewhere will break\n`
            : '') +
          `\n⚠️ This cannot be undone.\n\nContinue?`
      );
      if (!ok) {
        await plugin.app.toast('Cancelled.');
        return;
      }

      // In the queue, advance off the current card BEFORE deleting it. Otherwise
      // the queue keeps trying to render a rem/card we just removed and crashes
      // ("Something went wrong"). removeCurrentCardFromQueue advances without
      // recording a review (unlike rateCurrentCard). addToBackStack=false since
      // the card is about to be deleted. Best-effort — it may not apply to an
      // IncRem-type queue item.
      if (isQueue) {
        try {
          await plugin.queue.removeCurrentCardFromQueue(false);
        } catch (e) {
          console.warn('[PreserveHistory] Could not advance the queue before deletion:', e);
        }
      }

      try {
        await executePreserveHistoryAndRemove(plugin, plan);
        await plugin.app.toast(
          repCount > 0
            ? `✅ Content removed. ${repCount} review(s) (${timeStr}) preserved.`
            : `✅ Rem fully deleted (no history to preserve).`
        );
      } catch (e) {
        console.error('[PreserveHistory] Error:', e);
        await plugin.app.toast('❌ Error during Preserve history & remove — see console.');
      }
    },
  });


  // Transfer Incremental data to the parent Rem.
  //
  // For when the wrong Rem in a hierarchy ended up being the Incremental one —
  // typically an extract created under an outline header, where the header is
  // what you actually want to schedule. Everything moves (priority, next-rep
  // date, the full history, reading state); nothing is recreated, so the interval
  // progression survives. The move is recorded as a 'transferred' marker at the
  // end of the destination's history, naming where it came from.
  await plugin.app.registerCommand({
    id: 'transfer-increm-to-parent',
    name: 'Transfer Incremental Data to Parent Rem',
    description:
      "Moves this Incremental Rem's priority, next-repetition date, full repetition history and reading state onto its parent Rem, and stops the Rem itself from being Incremental.",
    quickCode: 'ttp',
    action: async () => {
      // Resolve the target in BOTH contexts, exactly as 'Preserve history & remove'
      // does: the focused rem in the editor, the active card/IncRem in the queue.
      let source: PluginRem | undefined;
      const url = await plugin.window.getURL();
      const isQueue = !!(url && url.includes('/flashcards'));
      if (isQueue) {
        const currentQueueItem = await plugin.queue.getCurrentCard();
        let remId = currentQueueItem?.remId;
        if (!remId) {
          remId = (await plugin.storage.getSession<string>(currentIncRemKey)) || undefined;
        }
        source = remId ? (await plugin.rem.findOne(remId)) || undefined : undefined;
      } else {
        source = await plugin.focus.getFocusedRem();
      }

      if (!source) {
        await plugin.app.toast(
          isQueue
            ? 'No active card or Incremental Rem in the queue.'
            : 'No focused rem — place your cursor in the Incremental Rem first.'
        );
        return;
      }

      const outcome = await planTransferIncRemToParent(plugin, source);
      if (!outcome.ok) {
        await plugin.app.toast(outcome.message);
        return;
      }

      const timeStr = formatDuration(Math.round(outcome.totalReviewSeconds)) || '0s';
      const ok = confirm(
        outcome.mode === 'finish'
          ? `🔀 Finish an interrupted transfer\n\n` +
              `From: "${outcome.sourceName}"\n` +
              `To:   "${outcome.destinationName}"\n\n` +
              `An earlier transfer already moved this Rem's data onto the parent but stopped ` +
              `before removing it from here, so both Rems carry the same history ` +
              `(${outcome.history.length} entr(ies)). All of them are on the parent.\n\n` +
              `"${outcome.sourceName}" stops being an Incremental Rem. Its text and children are untouched.\n\nContinue?`
          : `🔀 Transfer Incremental data to parent\n\n` +
          `From: "${outcome.sourceName}"\n` +
          `To:   "${outcome.destinationName}"\n\n` +
          `• ${outcome.history.length} history entr(ies) move across` +
          (outcome.repCount > 0 ? ` (${outcome.repCount} review(s), ≈ ${timeStr})` : '') +
          `\n` +
          (outcome.priority !== null
            ? `• Priority ${outcome.priority} and the next-repetition date move too\n`
            : `• Next-repetition date moves (priority could not be read — it will not be written)\n`) +
          (outcome.hasReadingState ? `• Reading state (pages / read points) moves too\n` : '') +
          (outcome.destinationDismissedReps > 0
            ? `• ${outcome.destinationDismissedReps} dismissed entr(ies) already on the parent are revived and kept\n`
            : '') +
          (outcome.schedulerChange
            ? `\n⚠️ The scheduler changes: this Rem uses ${outcome.schedulerChange.from}, ` +
              `the parent will use ${outcome.schedulerChange.to}. The scheduler comes from the ` +
              `Rem's type and does not move with the data — change it in the Reschedule popup ` +
              `(Ctrl+J) on the parent afterwards if needed.\n`
            : '') +
          `\n"${outcome.sourceName}" stops being an Incremental Rem. Its text and children are untouched.\n\nContinue?`
      );
      if (!ok) {
        await plugin.app.toast('Cancelled.');
        return;
      }

      // In the queue, the source is what is on screen. Advance off it in the same
      // tick its powerup is removed (executeTransferIncRemToParent does that), and
      // flag the dashboard refocus BEFORE the destructive call, like Dismiss does.
      const currentIncRemId = await plugin.storage.getSession<string>(currentIncRemKey);
      const advanceQueue = isQueue && currentIncRemId === source._id;
      if (advanceQueue) {
        await requestQueueDashboardRefocus(plugin, 'transfer-to-parent-command');
      }

      try {
        await executeTransferIncRemToParent(plugin, outcome, { advanceQueue });
        const doneMessage =
          outcome.mode === 'finish'
            ? `✅ Interrupted transfer finished — "${outcome.sourceName}" is no longer Incremental.`
            : `✅ Incremental data moved to "${outcome.destinationName}".`;
        console.log(`[TransferIncRem] ${doneMessage}`);
        await plugin.app.toast(doneMessage);
      } catch (e) {
        console.error('[TransferIncRem] Error:', e);
        await plugin.app.toast('❌ Error during the transfer — see console.');
      }
    },
  });

  // Isolation probe for the RemNote runtime deprecation of
  // plugin.powerup.getPowerupSlotByCode. Runs as a command (not a widget) so it
  // executes even though the Debug widget can no longer mount — its data-load
  // path itself calls the deprecated method and throws before render.
  // Confirms (a) getPowerupSlotByCode throws "is deprecated" from the app side,
  // and (b) the sibling getPowerupByCode still works — isolating the regression.
  await plugin.app.registerCommand({
    id: 'probe-slot-api',
    name: 'Probe Slot API (deprecation check)',
    quickCode: 'probeslot',
    action: async () => {
      console.log(`\n========== POWERUP SLOT API PROBE ==========`);

      // getPowerupByCode — control: expected to still work.
      for (const code of [powerupCode, 'cardPriority', BuiltInPowerupCodes.DailyDocument]) {
        try {
          const pu = await plugin.powerup.getPowerupByCode(code);
          console.log(`getPowerupByCode('${code}') → OK, _id=${pu?._id ?? '(undefined)'}`);
        } catch (e) {
          console.log(`getPowerupByCode('${code}') → THREW: ${String(e)}`);
        }
      }

      // getPowerupSlotByCode — the suspected-deprecated method.
      const slotCases: Array<[string, string]> = [
        [powerupCode, 'nextRepDate'],                 // plugin powerup (Incremental)
        ['cardPriority', 'priority'],                 // plugin powerup (CardPriority)
        [BuiltInPowerupCodes.PDFHighlight, 'Data'],   // built-in powerup
      ];
      for (const [pu, slot] of slotCases) {
        try {
          const slotRem = await plugin.powerup.getPowerupSlotByCode(pu, slot);
          console.log(`getPowerupSlotByCode('${pu}', '${slot}') → OK, _id=${slotRem?._id ?? '(undefined)'}`);
        } catch (e) {
          console.log(`getPowerupSlotByCode('${pu}', '${slot}') → THREW: ${String(e)}`);
        }
      }

      // getPowerupSlotByCodeSafe — the workaround shim. Reports which path
      // resolved each slot: 'native' (method still works), 'fallback' (native
      // failed, children-walk resolved it), or 'unresolved'.
      console.log(`\n--- workaround shim (getPowerupSlotByCodeSafe) ---`);
      for (const [pu, slot] of slotCases) {
        const { slot: rem, path, nativeError } = await resolvePowerupSlotDiagnostic(plugin, pu, slot);
        const errNote = nativeError ? `  (native threw: ${nativeError.replace(/^Error:\s*/, '')})` : '';
        console.log(`getPowerupSlotByCodeSafe('${pu}', '${slot}') → path=${path}, _id=${rem?._id ?? '(undefined)'}${errNote}`);
      }

      console.log(`===========================================\n`);
      await plugin.app.toast('Slot API probe done — open DevTools console to read results.');
    },
  });

  await plugin.app.registerCommand({
    id: 'extract-with-priority',
    name: 'Extract with Priority',
    keyboardShortcut: 'opt+shift+x',
    quickCode: 'ep',
    action: async () => {
      // Skip the inheritance cascade during creation: the priority popup that
      // follows fires its own cascade (via intervalBatchSave) with the user's
      // chosen priority, so the creation-time cascade is redundant and only
      // starves the popup's data load. Mirrors highlightActions' showPriorityPopup.
      const result = await createExtract(plugin, { skipInitialCascade: true });
      if (!result) {
        return;
      }
      // Clear stale session storage to prevent race condition with widget context
      await plugin.storage.setSession('priorityPopupTargetRemId', undefined);

      if (Array.isArray(result)) {
        // Multi-rem selection: store all remIds for the popup to apply in batch
        const remIds = result.map(r => r._id);
        if (remIds.length === 0) return;
        await plugin.storage.setSession('batchPriorityIntervalRemIds', remIds);
        // Fold the popup's save into each rem's fresh 'madeIncremental' marker.
        await markRemsAsFreshlyCreated(plugin, remIds);
        await plugin.widget.openPopup('priority_interval', {
          remId: remIds[0], // First rem as reference for defaults
          batchMode: true,
        });
      } else {
        // Single rem
        await plugin.storage.setSession('batchPriorityIntervalRemIds', null);
        await markRemsAsFreshlyCreated(plugin, [result._id]);
        await plugin.widget.openPopup('priority_interval', {
          remId: result._id,
        });
      }
    },
  });

  type ClozeResult = {
    clozeRem: PluginRem;
    parentRem: PluginRem;
    autoPriority: ClozeAutoPriorityInfo;
  };

  // Clozes made in quick succession from one Rem overlap. Each must see the previous one's
  // highlight in the parent's text, or its own write erases it, and the previous one's tag, or
  // both count the same earlier clozes and get the same priority.
  const takeClozeTurn = createTurnQueue();

  const createClozeDeletion = async (): Promise<ClozeResult | undefined> => {
    const timer = createOpTimer();
    // Read at the key press, since the selection moves on while this press waits its turn.
    const selectionRead = plugin.editor.getSelection();
    const turn = takeClozeTurn();
    try {
      await turn.ready;
      timer.lap('wait');
      return await createClozeInTurn(await selectionRead, turn.release, timer);
    } finally {
      turn.release();
    }
  };

  const createClozeInTurn = async (
    selection: Awaited<ReturnType<typeof plugin.editor.getSelection>>,
    releaseTurn: () => void,
    timer: OpTimer
  ): Promise<ClozeResult | undefined> => {
      if (!selection || selection.type !== SelectionType.Text) return;
      if (selection.range.start === selection.range.end) {
        await plugin.app.toast('Please select some text to create a cloze deletion.');
        return;
      }

      const rem = await plugin.rem.findOne(selection.remId);
      if (!rem) return;

      timer.lap('read');

      const r_start = Math.min(selection.range.start, selection.range.end);

      const frontText = rem.text || [];
      const backText = rem.backText || [];
      const hasBackText = backText.length > 0;

      // Plain string from rich text (text nodes only, non-text nodes → '').
      // Used for text-only position matching — immune to RemNote's i:'q' cursor-width (2 chars).
      const rtPlainStr = (rt: RichTextInterface): string =>
        rt.map((item: any) => typeof item === 'string' ? item : (item.i === 'm' ? (item.text || '') : '')).join('');

      const selStr   = rtPlainStr(selection.richText as RichTextInterface);
      const selLen   = selStr.length;
      const frontStr = rtPlainStr(frontText);
      const backStr  = rtPlainStr(backText);

      // Find all offsets at which `needle` occurs in `haystack`.
      const findAllOccurrences = (haystack: string, needle: string): number[] => {
        const offsets: number[] = [];
        if (!needle) return offsets;
        let idx = 0;
        while (true) {
          const found = haystack.indexOf(needle, idx);
          if (found === -1) break;
          offsets.push(found);
          idx = found + 1;
        }
        return offsets;
      };

      // Correct r_start from RemNote's cursor model into plain-string space.
      //
      // RemNote's editor counts each non-text node (i:'q' reference/pin) as 2 chars,
      // while rtPlainStr gives them 0 chars. Each such node before the cursor therefore
      // inflates r_start by 2 relative to our plain-string offset (net: -1 per node,
      // because it contributes 2 to the editor cursor but 0 to plain-string length,
      // and the node itself occupied 1 slot in the old nodeLen=1 model but 0 in ours).
      //
      // Correction: walk the combined rich text (front + back), accumulate editor-model
      // position alongside plain-string position, stop when editor-model pos reaches r_start,
      // and read the plain-string pos at that point.
      const toCorrectedPlainStart = (richText: RichTextInterface, editorOffset: number): number => {
        let editorPos = 0;
        let plainPos  = 0;
        for (const item of richText) {
          if (editorPos >= editorOffset) break;
          const node = typeof item === 'string' ? { i: 'm' as const, text: item as string } : (item as any);
          if (node.i === 'm') {
            const len = node.text?.length || 0;
            const step = Math.min(len, editorOffset - editorPos);
            editorPos += step;
            plainPos  += step;
          } else {
            // Non-text nodes: count as 2 in editor model, 0 in plain-string model.
            editorPos += 2;
            // plainPos unchanged — these nodes contribute nothing to the plain string.
          }
        }
        return plainPos;
      };

      // Build the combined (front + back) rich text as RemNote sees it in its cursor model
      // so we can convert r_start → plain-string offset correctly.
      const combinedRichText = [...frontText, ...backText];
      const plainStart = toCorrectedPlainStart(combinedRichText, r_start);

      // --- Rem-reference selection support ---------------------------------------
      // A selection can contain rem-reference nodes ({ i: 'q' }). References are
      // zero-width in plain-string space, which defeats the text matching in two ways:
      //  - a reference-only selection has selStr '' (selLen 0) → nothing to search for;
      //  - a reference at the edge of a mixed (text + reference) selection lands exactly
      //    on the sect_r_start/sect_r_end boundary and is skipped by the strict range
      //    test in processSection (`currIdx > localStart && currIdx < localEnd`).
      //
      // RemNote clozes a reference by setting the CLOZE (cId) property directly on the
      // { i: 'q' } node (see RichTextElementRemInterface). We collect the reference _ids
      // in the selection here; the specific node objects are resolved by identity once
      // the section and range are known (see selectedRefNodes below), and applied in
      // processSection / processParentSection.
      const selectedRefIds = new Set<string>(
        (selection.richText as any[])
          .filter((it) => it && typeof it !== 'string' && it.i === 'q')
          .map((it) => it._id)
      );
      // Reference-only selection (no text): there is no string to search for, so reuse
      // the text occurrence machinery by matching the reference _id instead. Each
      // candidate's section-relative plain offset feeds allFrontOffsets/allBackOffsets,
      // letting the existing bestFront/bestBack → isBack → sect_r_start logic pick the
      // section and disambiguate duplicates identically to text (same back-text handling).
      const selRef = selLen === 0
        ? (selection.richText as any[]).find((it) => it && typeof it !== 'string' && it.i === 'q')
        : undefined;
      const refCandOffsets = (section: RichTextInterface): number[] => {
        const out: number[] = [];
        if (!selRef) return out;
        let plain = 0;
        for (const item of section) {
          const isStr = typeof item === 'string';
          const node = isStr ? { i: 'm' as const, text: item as string } : (item as any);
          if (!isStr && node.i === 'q' && node._id === selRef._id) out.push(plain);
          // Plain-string offsets: only text nodes advance the position (references = 0).
          plain += node.i === 'm' ? (node.text?.length || 0) : 0;
        }
        return out;
      };

      // Among all occurrences of the selected text, pick the one whose plain-string
      // start position is closest to the corrected plain-string offset.
      // This correctly handles duplicate phrases — indexOf always returned the first one,
      // and raw r_start was unreliable due to pin node cursor-width inflation.
      const pickBestOccurrence = (offsets: number[], baseOffset: number = 0): number => {
        if (offsets.length === 0) return -1;
        return offsets.reduce((best, off) =>
          Math.abs((off + baseOffset) - plainStart) < Math.abs((best + baseOffset) - plainStart) ? off : best
        , offsets[0]);
      };

      // For a reference-only selection, use the reference's section-relative offsets;
      // otherwise fall back to text matching. Either way the section/disambiguation
      // logic below is identical.
      const allFrontOffsets = selRef ? refCandOffsets(frontText) : findAllOccurrences(frontStr, selStr);
      const allBackOffsets  = selRef ? refCandOffsets(backText)
                                     : (hasBackText ? findAllOccurrences(backStr, selStr) : []);

      let isBack = false;
      let sect_r_start = 0;

      // Pick the best occurrence in each section. For back text, plain positions are
      // offset by frontStr.length in the combined plain-string space.
      const bestFront = pickBestOccurrence(allFrontOffsets, 0);
      const bestBack  = pickBestOccurrence(allBackOffsets, frontStr.length);

      if (bestFront >= 0 && bestBack < 0) {
        isBack = false;
        sect_r_start = bestFront;
      } else if (bestBack >= 0 && bestFront < 0) {
        isBack = true;
        sect_r_start = bestBack;
      } else if (bestFront >= 0 && bestBack >= 0) {
        // Both sections have a candidate — pick whichever is closest to the corrected plain offset.
        const frontDist = Math.abs(bestFront - plainStart);
        const backDist  = Math.abs((bestBack + frontStr.length) - plainStart);
        if (frontDist <= backDist) {
          isBack = false;
          sect_r_start = bestFront;
        } else {
          isBack = true;
          sect_r_start = bestBack;
        }
      } else {
        // Fallback: use corrected plainStart directly
        isBack = false;
        sect_r_start = plainStart;
      }

      const sect_r_end = sect_r_start + selLen;

      // Now that the section (isBack) and range are resolved, collect the actual
      // reference node objects the user selected: those in the chosen section whose
      // _id is in the selection and whose zero-width plain position falls within
      // [sect_r_start, sect_r_end] (inclusive, so an edge reference isn't skipped by
      // the strict range test). processSection / processParentSection then apply the
      // cloze / highlight to these nodes by identity. Guarded by _id so a reference
      // merely adjacent to the selection isn't caught.
      const selectedRefNodes = new Set<any>();
      if (selectedRefIds.size > 0) {
        const section = isBack ? backText : frontText;
        let plain = 0;
        for (const item of section) {
          const isStr = typeof item === 'string';
          const node = isStr ? { i: 'm' as const, text: item as string } : (item as any);
          if (!isStr && node.i === 'q' && selectedRefIds.has(node._id)
              && plain >= sect_r_start && plain <= sect_r_end) {
            selectedRefNodes.add(item);
          }
          plain += node.i === 'm' ? (node.text?.length || 0) : 0;
        }
      }

      const clozeId = Math.random().toString(36).substring(2, 10);

      // Determine arrow character from the rem's practice direction.
      const practiceDir = hasBackText ? await rem.getPracticeDirection() : 'none';
      const arrowChar = practiceDir === 'forward' ? '⇒'
                      : practiceDir === 'backward' ? '⇐'
                      : practiceDir === 'both' ? '⇔'
                      : '⇔'; // fallback
      const remType = rem.type;

      // Hint nodes themselves are dropped in processSection (isHintNode); this clears
      // any hint/cloze-state flags left on the remaining nodes, so RemNote does not
      // treat them as belonging to the newly-created cloze.
      const stripInheritedHintProps = (n: any) => {
        delete n[RICH_TEXT_FORMATTING.CLOZE_HINT];
        delete n[RICH_TEXT_FORMATTING.CARD_HINT_FRONT];
        delete n[RICH_TEXT_FORMATTING.CARD_HINT_BACK];
        delete n[RICH_TEXT_FORMATTING.MULTILINE_CARD_HINT];
        delete n[RICH_TEXT_FORMATTING.HIDDEN_CLOZE];
        delete n[RICH_TEXT_FORMATTING.REVEALED_CLOZE];
      };

      // Process one rich text section. localStart/localEnd are section-relative character positions.
      // - Delimiter nodes (i:'s') → replaced by arrowChar.
      // - Existing cloze marks outside the selection → stripped, yellow highlight + red font applied.
      // - Text inside [localStart, localEnd) → new clozeId applied.
      const processSection = (
        richText: RichTextInterface,
        applySelection: boolean,
        localStart: number,
        localEnd: number
      ): any[] => {
        const arr: any[] = [];
        let currIdx = 0;
        for (const item of richText) {
          const isStr  = typeof item === 'string';
          const node   = isStr ? { i: 'm' as const, text: item as string } : (item as any);
          // Text-only positions: non-'m' nodes have length 0 (immune to RemNote's i:'q' cursor-width).
          const nodeLen = node.i === 'm' ? (node.text?.length || 0) : 0;
          // Hints ("less/more") are not part of the sentence — leave them out of the
          // cloze rem, but keep counting their length: the section offsets include it.
          if (isHintNode(item)) {
            currIdx += nodeLen;
            continue;
          }
          const nodeStart = currIdx;
          const nodeEnd   = currIdx + nodeLen;
          // For zero-length nodes use a point check; for text nodes use the range overlap check.
          const inSel = applySelection && (
            nodeLen > 0
              ? (nodeStart < localEnd && nodeEnd > localStart)
              : (currIdx > localStart && currIdx < localEnd)
          );

          if (node.i === 's') {
            arr.push(inSel
              ? { i: 'm' as const, text: arrowChar, [RICH_TEXT_FORMATTING.CLOZE]: clozeId }
              : { i: 'm' as const, text: arrowChar }
            );
          } else if (node.i === 'm') {
            const textStr  = node.text || '';
            const baseNode: any = { ...node };
            const hadCloze = RICH_TEXT_FORMATTING.CLOZE in baseNode;
            delete baseNode[RICH_TEXT_FORMATTING.CLOZE];
            stripInheritedHintProps(baseNode);

            if (!inSel) {
              if (hadCloze) {
                arr.push(isStr
                  ? { i: 'm' as const, text: textStr, [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 }
                  : { ...baseNode, [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 });
              } else {
                arr.push(isStr ? textStr : baseNode);
              }
            } else {
              const relStart = Math.max(0, localStart - nodeStart);
              const relEnd   = Math.min(nodeLen, localEnd - nodeStart);
              if (relStart > 0) {
                const pre = textStr.substring(0, relStart);
                arr.push(hadCloze
                  ? { ...baseNode, text: pre, [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 }
                  : (isStr ? pre : { ...baseNode, text: pre }));
              }
              arr.push({ ...baseNode, text: textStr.substring(relStart, relEnd), [RICH_TEXT_FORMATTING.CLOZE]: clozeId });
              if (relEnd < nodeLen) {
                const post = textStr.substring(relEnd);
                arr.push(hadCloze
                  ? { ...baseNode, text: post, [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 }
                  : (isStr ? post : { ...baseNode, text: post }));
              }
            }
          } else {
            const baseNode: any = { ...node };
            const hadCloze = RICH_TEXT_FORMATTING.CLOZE in baseNode;
            delete baseNode[RICH_TEXT_FORMATTING.CLOZE];
            stripInheritedHintProps(baseNode);
            // Selected references (selectedRefNodes) are clozed here — they're
            // zero-width, so `inSel` (positional) may not flag them (edge/only case).
            if (inSel || selectedRefNodes.has(item)) {
              arr.push({ ...baseNode, [RICH_TEXT_FORMATTING.CLOZE]: clozeId });
            } else if (hadCloze) {
              arr.push({ ...baseNode, [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 });
            } else {
              arr.push(baseNode);
            }
          }
          currIdx += nodeLen;
        }
        return arr;
      };

      // Apply bold (concept) or italic (descriptor) to all text nodes in a node array,
      // matching how RemNote renders the front of concept/descriptor rems.
      const applyTypeFormatting = (nodes: any[]): any[] => {
        if (remType !== RemType.CONCEPT && remType !== RemType.DESCRIPTOR) return nodes;
        const prop = remType === RemType.CONCEPT ? RICH_TEXT_FORMATTING.BOLD : RICH_TEXT_FORMATTING.ITALIC;
        return nodes.map((node: any) => {
          if (typeof node === 'string') return { i: 'm' as const, text: node, [prop]: true };
          if (node.i === 'm') return { ...node, [prop]: true };
          return node;
        });
      };

      // Build child text: processed front + (arrow separator if needed) + processed back + parent pin.
      const buildChildText = (): RichTextInterface => {
        const rawFrontPart = processSection(frontText, !isBack, sect_r_start, sect_r_end);
        const frontPart = applyTypeFormatting(rawFrontPart);
        const result: any[] = [...frontPart];
        if (hasBackText) {
          const hasExplicitDelim = frontText.some((item: any) => typeof item !== 'string' && item?.i === 's');
          if (!hasExplicitDelim) {
            result.push({ i: 'm' as const, text: ' ' + arrowChar + ' ' });
          }
          const backPart = processSection(backText, isBack, sect_r_start, sect_r_end);
          result.push(...backPart);
        }
        result.push({ i: 'q', _id: rem._id, pin: true });
        return result;
      };

      // Suppress GlobalRemChanged during the batch of writes below.
      // Without this, each write (createRem, setText, setParent, addTag, addPowerup,
      // parent setText, setCardPriority × 3 properties) fires a GlobalRemChanged event.
      // After the 1s debounce, each runs the expensive property drift path
      // (autoAssignCardPriority → ancestor walk → cache flush), causing a ~60s UI freeze.
      await plugin.storage.setSession('plugin_operation_active', true);

      try {
        // 1. Create child rem
        const clozeRem = await plugin.rem.createRem();
        if (!clozeRem) return;

        await clozeRem.setText(buildChildText());
        // Before the parent's own write below, as this one changes the parent too.
        await clozeRem.setParent(rem);
        timer.lap('create');

        const tagClozeChild = async (existingTagId: string | null) => {
          let clozeExtractTagId = existingTagId;
          if (!clozeExtractTagId) {
            const newTag = await plugin.rem.createRem();
            if (newTag) {
              await newTag.setText(['cloze-extract']);
              clozeExtractTagId = newTag._id;
            }
          }
          if (clozeExtractTagId) await clozeRem.addTag(clozeExtractTagId);

          // Apply the Remove Parent powerup to the cloze rem so its parent is hidden
          // from queue display only when this specific cloze is the current card.
          // Tagging the parent with Remove from Queue (the previous behavior) would
          // also hide it for sibling/descendant flashcards (e.g. descriptor children),
          // breaking their context. Scoping the effect to the cloze itself avoids that.
          await clozeRem.addPowerup(REMOVE_PARENT_POWERUP_CODE);
        };

        // Mark selected text in parent with yellow highlight + red font.
        // Uses the same section-relative positions (sect_r_start/sect_r_end).
        const processParentSection = (richText: RichTextInterface, localStart: number, localEnd: number): RichTextInterface => {
          const arr: any[] = [];
          let currIdx = 0;
          for (const item of richText) {
            const isStr  = typeof item === 'string';
            const node   = isStr ? { i: 'm' as const, text: item as string } : (item as any);
            // Text-only positions: non-'m' nodes pass through unchanged.
            const nodeLen = node.i === 'm' ? (node.text?.length || 0) : 0;

            if (nodeLen === 0) {
              // Selected reference nodes get the same yellow-highlight + red-font
              // mark as clozed text, so the parent shows they became a cloze extract.
              arr.push(selectedRefNodes.has(item)
                ? { ...(node as any), [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 }
                : item);
            } else {
              const nodeStart = currIdx;
              const nodeEnd   = currIdx + nodeLen;
              if (nodeEnd <= localStart || nodeStart >= localEnd) {
                arr.push(item);
              } else {
                const textStr  = node.text || '';
                const relStart = Math.max(0, localStart - nodeStart);
                const relEnd   = Math.min(nodeLen, localEnd - nodeStart);
                if (relStart > 0) {
                  arr.push(isStr ? textStr.substring(0, relStart) : { ...node, text: textStr.substring(0, relStart) });
                }
                arr.push({ ...node, text: textStr.substring(relStart, relEnd), [RICH_TEXT_FORMATTING.HIGHLIGHT]: 3, [RICH_TEXT_FORMATTING.TEXT_COLOR]: 1 });
                if (relEnd < nodeLen) {
                  arr.push(isStr ? textStr.substring(relEnd) : { ...node, text: textStr.substring(relEnd) });
                }
              }
              currIdx += nodeLen;
            }
          }
          return arr;
        };

        // The new Rem and this mark are what the user is waiting for, so they come before every
        // read and write that only the priority needs. It also means a second Alt+Z pressed
        // soon after reads the parent with this mark in place.
        if (isBack) {
          await rem.setBackText(processParentSection(backText, sect_r_start, sect_r_end));
        } else {
          await rem.setText(processParentSection(frontText, sect_r_start, sect_r_end));
        }
        timer.lap('parentMark');

        // Before tagging the new cloze, so that the count covers only earlier ones.
        const autoPriority = await computeClozeAutoPriority(plugin, rem, timer);
        timer.lap('priority');

        await tagClozeChild(autoPriority.clozeExtractTagId);
        timer.lap('tag');
        releaseTurn();

        await setCardPriority(plugin, clozeRem, autoPriority.priority, 'manual', false, { event: 'cloze', isNewRem: true, timer });
        // The new cloze card cannot be read yet, but its facts are known: due now,
        // created now, never shown. Writing them keeps the entry usable by the
        // Priority Queue's cooling (which reads the per-card arrays, not the
        // counts); the deferred re-read then replaces them with the real card.
        const clozeCreatedAt = Date.now();
        holdCardPriorityCacheEntry(plugin, {
          remId: clozeRem._id,
          priority: autoPriority.priority,
          source: 'manual',
          cardCount: 1,
          dueCards: 1,
          dueCardsOverdue: 0,
          cardsNextRep: [clozeCreatedAt],
          cardsLastSeen: [null],
          cardsType: ['cloze'],
          cardsCreatedAt: [clozeCreatedAt],
        } as any);
        rereadCardPriorityCacheWhenCardsExist(plugin, clozeRem._id);
        console.log(`[Cloze] pressed at ${dayjs(timer.startedAt).format('HH:mm:ss.SSS')}, created in ${timer.report()}`);

        return { clozeRem, parentRem: rem, autoPriority };
      } finally {
        // Clear the suppression flag after a delay longer than the GlobalRemChanged
        // debounce (1000ms) so any pending events are also suppressed.
        setTimeout(async () => {
          await plugin.storage.setSession('plugin_operation_active', false);
        }, 2000);
      }
  };

  plugin.app.registerCommand({
    id: 'create-cloze-deletion',
    name: 'Create Cloze Deletion',
    keyboardShortcut: 'opt+z',
    action: async () => { await createClozeDeletion(); },
  });

  // Open the currently-hovered PDF/HTML source reference in a centered popup
  // (PDFWebReader) without navigating away — keeps the queue alive. Hover a pin,
  // then press the shortcut. Plain (non-source) references are ignored.
  plugin.app.registerCommand({
    id: 'open-source-in-popup',
    name: 'Open Hovered Source in Popup',
    keyboardShortcut: 'opt+o',
    action: async () => {
      const hovered = getHoveredReference();
      if (!hovered?.remId) {
        await plugin.app.toast('Hover a PDF/HTML source reference first, then press the shortcut.');
        return;
      }
      const target = await resolveSourcePopupTarget(plugin, hovered.remId);
      if (!target) {
        await plugin.app.toast('That reference is not a PDF/HTML source.');
        return;
      }
      await plugin.widget.openPopup('pdf_source_popup', {
        hostRemId: target.hostRemId,
        hoveredRemId: target.hoveredRemId,
        kind: target.kind,
        pageIndex: target.pageIndex,
      });
    },
  });

  // "Pick in editor" (lib/parent_pick.ts). The card holds the target and the
  // outside-the-IncRem confirmation, so the shortcut only asks it to act.
  // opt+shift+enter because mod+shift+enter is RemNote's Add Portal.
  // Also confirms "↪ Move to another Rem" (lib/history_move_pick.ts), whose
  // card is the same kind of editor pick; only one of the two is open at a time.
  plugin.app.registerCommand({
    id: parentPickConfirmCommandId,
    name: 'Confirm Pick in Editor',
    quickCode: 'pph',
    description:
      'Place the Rem waiting for a parent, or move the waiting history record, to the Rem that has the cursor',
    keyboardShortcut: 'opt+shift+enter',
    action: async () => {
      if (await plugin.storage.getSession<string>(historyMoveActiveIdKey)) {
        await plugin.storage.setSession(historyMoveConfirmRequestKey, Date.now());
        return;
      }
      if (!(await plugin.storage.getSession<string>(parentPickActiveIdKey))) {
        await plugin.app.toast(
          'Nothing is waiting for a pick. Use 📍 Pick in editor (Select Parent) or ↪ in Repetition History first.'
        );
        return;
      }
      await plugin.storage.setSession(parentPickConfirmRequestKey, Date.now());
    },
  });

  plugin.app.registerCommand({
    id: parentPickCancelCommandId,
    name: 'Cancel Pick in Editor',
    quickCode: 'cpp',
    description: 'Drop the Rem waiting for a parent, or the history record waiting to be moved',
    action: async () => {
      await endParentPick(plugin);
      await endHistoryMove(plugin);
    },
  });

  // Floating (non-blocking) variant: same source viewer, but opened to the right
  // side of the screen so the queue/editor stays visible for peeking back and
  // forth. Auto-closes on card advance (see QueueLoadCard listener in events.ts).
  plugin.app.registerCommand({
    id: 'open-source-in-floating',
    name: 'Open Hovered Source in Floating Window',
    keyboardShortcut: 'opt+shift+o',
    action: async () => {
      const hovered = getHoveredReference();
      if (!hovered?.remId) {
        await plugin.app.toast('Hover a PDF/HTML source reference first, then press the shortcut.');
        return;
      }
      const target = await resolveSourcePopupTarget(plugin, hovered.remId);
      if (!target) {
        await plugin.app.toast('That reference is not a PDF/HTML source.');
        return;
      }

      // Close any existing floating source window so they don't stack.
      const existingId = await plugin.storage.getSession<string>(sourceFloatingActiveIdKey);
      if (existingId) {
        try { await plugin.window.closeFloatingWidget(existingId); } catch { /* already gone */ }
      }

      // openFloatingWidget has no contextData param — hand off via session storage.
      await plugin.storage.setSession(sourceFloatingTargetKey, {
        hostRemId: target.hostRemId,
        hoveredRemId: target.hoveredRemId,
        kind: target.kind,
        pageIndex: target.pageIndex,
      });

      // Anchor to the top-right portion of the screen, or wherever the user last
      // dragged it (size is set in the widget registration). The 4th arg `closeWhenClickOutside: false` is essential:
      // PDFWebReader renders in a sandboxed iframe, so clicking inside it counts
      // as a click "outside" the widget and would otherwise close the float —
      // preventing highlighting / selecting / clicking highlights in the PDF.
      // The float is closed instead via its ✕ button or the QueueLoadCard listener.
      const position =
        (await plugin.storage.getSession<{ top: number; right: number }>(sourceFloatingPositionKey)) ||
        sourceFloatingDefaultPosition;
      const id = await plugin.window.openFloatingWidget(
        'pdf_source_floating',
        position,
        undefined,
        false
      );
      await plugin.storage.setSession(sourceFloatingActiveIdKey, id);
    },
  });

  plugin.app.registerCommand({
    id: 'send-pane-to-another-window',
    name: 'Send Pane to Another Window',
    description: "Opens the focused pane's document in another RemNote window, then closes the pane here",
    action: async () => {
      await sendFocusedPaneToAnotherWindow(plugin);
    },
  });

  plugin.app.registerCommand({
    id: 'follow-queue-sources',
    name: "Follow the Queue's Sources in This Window",
    action: async () => {
      await toggleFollowQueueSources(plugin);
    },
  });

  plugin.app.registerCommand({
    id: 'create-cloze-deletion-with-priority',
    name: 'Create Cloze Deletion with Priority',
    keyboardShortcut: 'opt+shift+z',
    action: async () => {
      const result = await createClozeDeletion();
      if (!result) return;
      const { clozeRem, parentRem, autoPriority } = result;

      const parentContent = await getRemCardContent(plugin, parentRem);
      const parentText = parentContent.front
        + (parentContent.back ? ` → ${parentContent.back}` : '');

      await plugin.storage.setSession('priorityPopupTargetRemId', undefined);
      await plugin.widget.openPopup('priority_light', {
        remId: clozeRem._id,
        parentExtractContext: {
          parentRemId: parentRem._id,
          parentText,
          parentPriority: autoPriority.parentPriority,
          parentPrioritySource: autoPriority.parentPrioritySource,
          clozeChildCount: autoPriority.clozeChildCount,
          parentOwnCardCount: autoPriority.parentOwnCardCount,
          totalExistingCount: autoPriority.totalExistingCount,
          decrementsApplied: autoPriority.decrementsApplied,
          stepSize: autoPriority.stepSize,
          suggestedPriority: autoPriority.priority,
        },
      });
    },
  });

  plugin.app.registerCommand({
    id: 'set-priority',
    name: 'Set Priority',
    keyboardShortcut: 'opt+p',
    quickCode: 'pri',
    action: async () => {
      console.log('--- Set Priority Command Triggered ---');
      const { remIds, source } = await resolvePriorityTargets(plugin);
      console.log(`Set Priority targets: ${remIds.length} rem(s) from ${source}`);

      if (!remIds.length) {
        console.log('Set Priority: No selection, focused Rem or card in queue found. Aborting.');
        await plugin.app.toast('Could not find a Rem to set priority for.');
        return;
      }

      await openPriorityPopupForTargets(plugin, 'priority', remIds);
    },
  });

  // NEW: Light Priority Command
  plugin.app.registerCommand({
    id: 'set-priority-light',
    name: 'Quick Set Priority',
    description: 'Instant popup to set Incremental and Card priorities',
    keyboardShortcut: 'ctrl+opt+p', // Shortcuts: Ctrl + Option + P
    quickCode: 'qpri',
    action: async () => {
      const tCmd = performance.now();
      console.log('[set-priority-light] Command triggered');

      const { remIds, source } = await resolvePriorityTargets(plugin);
      console.log(
        `[set-priority-light] context detection done: ${Math.round(performance.now() - tCmd)}ms, ` +
        `${remIds.length} rem(s) from ${source}`
      );

      if (!remIds.length) {
        await plugin.app.toast('No Rem found to set priority.');
        return;
      }

      await openPriorityPopupForTargets(plugin, 'priority_light', remIds);
      console.log(`[set-priority-light] openPopup returned: ${Math.round(performance.now() - tCmd)}ms`);
    },
  });

  plugin.app.registerCommand({
    id: 'reschedule-incremental',
    name: 'Reschedule Incremental Rem',
    keyboardShortcut: 'ctrl+j', // Will be Ctrl+J on Mac also!
    quickCode: 'res',
    action: async () => {
      console.log('--- Reschedule Incremental Rem Command Triggered ---');
      let remId: string | undefined;
      const url = await plugin.window.getURL();
      console.log('Current URL:', url);

      let isTargetingQueueContext = false;

      // Check if we are in the queue AND targeting the flashcard explicitly
      if (url.includes('/flashcards')) {
        console.log('In flashcards view.');
        const currentQueueItem = await plugin.queue.getCurrentCard();
        console.log('Result of getCurrentCard():', currentQueueItem);
        const sel = await plugin.editor.getSelection();
        const selType = sel?.type;

        // If no editor selection, we assume queue context
        if (!selType) {
          isTargetingQueueContext = true;
        } else if (currentQueueItem) { // We have a native card AND a selection
          if (selType === SelectionType.Rem && sel.remIds.includes(currentQueueItem.remId)) {
            isTargetingQueueContext = true;
          } else if (selType === SelectionType.Text && sel.remId === currentQueueItem.remId) {
            isTargetingQueueContext = true;
          }
        } else {
          // No current native card, maybe our Incremental Rem view
          const currentIncRemId = await plugin.storage.getSession<string>(currentIncRemKey);
          if (currentIncRemId) {
            if (selType === SelectionType.Rem && sel.remIds.includes(currentIncRemId)) {
              isTargetingQueueContext = true;
            } else if (selType === SelectionType.Text && sel.remId === currentIncRemId) {
              isTargetingQueueContext = true;
            }
          }
        }

        if (isTargetingQueueContext) {
          if (currentQueueItem) {
            remId = currentQueueItem.remId;
            console.log('Found native card. remId:', remId);
          } else {
            console.log('Not a native card. Checking session storage for incremental rem...');
            remId = await plugin.storage.getSession<string>(currentIncRemKey) || undefined;
            console.log('remId from session storage (currentIncRemKey):', remId);
          }
        } else {
          console.log('In flashcards view, but explicit selection detected. Using selection.');
          if (selType === SelectionType.Rem && sel && 'remIds' in sel) {
            remId = (sel as any).remIds[0];
          } else if (selType === SelectionType.Text && sel && 'remId' in sel) {
            remId = (sel as any).remId;
          }
        }
      } else {
        console.log('Not in flashcards view. Getting focused editor rem.');
        const focusedRem = await plugin.focus.getFocusedRem();
        remId = focusedRem?._id;
        console.log('Focused editor remId:', remId);
      }

      console.log('Final remId to be used:', remId);

      if (!remId) {
        console.log('Reschedule: No focused Rem or card in queue found. Aborting.');
        await plugin.app.toast('Could not find a Rem to reschedule.');
        return;
      }

      // Check if the Rem is an Incremental Rem
      const rem = await plugin.rem.findOne(remId);
      if (!rem) {
        console.log('Reschedule: PluginRem not found. Aborting.');
        await plugin.app.toast('Could not find the Rem.');
        return;
      }

      // Check if it has the Incremental powerup
      const hasIncrementalPowerup = await rem.hasPowerup(powerupCode);
      if (!hasIncrementalPowerup) {
        console.log('Reschedule: PluginRem is not tagged as Incremental. Aborting.');
        await plugin.app.toast('This command only works with Incremental Rems.');
        return;
      }

      // Verify it's actually an Incremental Rem with valid data
      const incRemInfo = await getIncrementalRemFromRem(plugin, rem);
      if (!incRemInfo) {
        console.log('Reschedule: Could not get Incremental Rem info. Aborting.');
        await plugin.app.toast('Could not retrieve Incremental Rem information.');
        return;
      }

      // Determine context (queue vs editor) for event type
      const isQueue = url.includes('/flashcards');
      const context = (isQueue && isTargetingQueueContext) ? 'queue' : 'editor';

      console.log(`Opening 'reschedule' popup for remId: ${remId}, context: ${context}`);
      await plugin.widget.openPopup('reschedule', {
        remId: remId,
        context: context,
      });
    },
  });

  plugin.app.registerCommand({
    id: 'batch-priority-change',
    name: 'Batch Priority Change',
    // keyboardShortcut: 'opt+shift+p', // Removed to avoid conflict/declutter
    action: async () => {
      const focusedRem = await plugin.focus.getFocusedRem();
      if (!focusedRem) {
        await plugin.app.toast('Please focus on a rem to perform batch priority changes');
        return;
      }

      // Store the focused rem ID in session for the popup to access
      await plugin.storage.setSession('batchPriorityFocusedRem', focusedRem._id);

      // Open the popup
      await plugin.widget.openPopup('batch_priority', {
        remId: focusedRem._id,
      });
    },
  });

  // Register command for batch card priority assignment
  plugin.app.registerCommand({
    id: 'batch-card-priority',
    name: 'Batch Assign Card Priority for tagged/referencing rems',
    keyboardShortcut: 'opt+shift+c',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();

      if (!focused) {
        await plugin.app.toast('Please focus on a rem first');
        return;
      }

      // Allow opening if this rem is used as a tag OR is referenced by other rems
      const [taggedRems, referencingRems] = await Promise.all([
        focused.taggedRem(),
        focused.remsReferencingThis(),
      ]);

      const hasTagged = taggedRems && taggedRems.length > 0;
      const hasReferencing = referencingRems && referencingRems.length > 0;

      if (!hasTagged && !hasReferencing) {
        await plugin.app.toast('No rems are tagged with or referencing this rem.');
        return;
      }

      // Store the anchor rem ID in session storage
      await plugin.storage.setSession('batchCardPriorityTagRem', focused._id);

      // Open the batch card priority widget
      await plugin.widget.openPopup('batch_card_priority');
    },
  });

  // Card Enablement Audit. The batch form of the debug widget's single-Rem
  // "Probe Card Enablement": it takes an anchor Rem and asks every Rem in its
  // orbit whether it actually produces flashcards, then fixes the two states a
  // flag can fix. Opens on ANY focused Rem — unlike the card-priority batch
  // above, "nothing is tagged with this" is not a reason to refuse, since the
  // panel's descendants scope does not need a tag at all.
  plugin.app.registerCommand({
    id: 'card-enablement-audit',
    name: 'Audit Card Enablement (tagged / referencing / descendants)',
    description:
      'Find Rems that generate no flashcards — direction set to none, cards switched off — and fix them in bulk.',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      if (!focused) {
        await plugin.app.toast('Please focus on a rem first');
        return;
      }
      await plugin.storage.setSession(cardEnablementAnchorKey, focused._id);
      await plugin.widget.openPopup('card_enablement_audit');
    },
  });

  // Diagnostic: print the RAW stored value of every powerup property on the
  // focused rem and its descendants. Needed because every priority the plugin
  // displays has already passed through getIncrementalRemFromRem's `priority = 10`
  // read fallback, so a displayed 10 cannot be told apart from an unreadable slot.
  // This reads the property rems directly instead. Read-only.
  plugin.app.registerCommand({
    id: 'dump-raw-powerup-slots',
    name: 'Debug: Dump Raw Powerup Slots (console)',
    description:
      'Reads the raw stored value of every powerup property on the focused Rem and its descendants, bypassing getPowerupProperty, and flags values that are stored but unreadable.',
    action: async () => {
      const rem = await plugin.focus.getFocusedRem();
      if (!rem) {
        await plugin.app.toast('Focus a Rem first.');
        return;
      }
      await plugin.app.toast('Dumping raw powerup slots — see the console.');
      try {
        const report = await dumpRawPowerupSlots(plugin, rem);
        await plugin.app.toast(
          `Raw dump: ${report.scannedRems} rem(s), ${report.properties.length} propert(ies), ` +
          `${report.unreachable.length} unreadable. See console.`
        );
      } catch (e) {
        console.error('[RawSlotDump] Error:', e);
        await plugin.app.toast('Raw slot dump failed — check console.');
      }
    },
  });

  plugin.app.registerCommand({
    id: 'pdf-control-panel',
    name: 'PDF Control Panel',
    quickCode: 'pdf',
    action: async () => {
      const rem = await plugin.focus.getFocusedRem();
      if (!rem) {
        return;
      }

      // 1. Resolve the active PDF for this rem.
      //    Strict mode surfaces the multi-#preferthispdf conflict so the user
      //    is alerted; an explicit active-PDF pin (when present) bypasses the
      //    conflict by definition.
      const pdfRem = await getActivePdfForIncRem(plugin, rem, { strict: true });

      // 2. If nothing resolved, distinguish "no PDFs at all" from "ambiguous preference".
      if (!pdfRem) {
        const pdfs = await getAllPDFsInRem(plugin, rem);
        if (pdfs.length === 0) {
          await plugin.app.toast('No PDF found in the focused Rem or its sources.');
        } else {
          await plugin.app.toast(
            'Multiple PDFs have the #preferthispdf tag — cannot determine which to open. Add the tag to exactly one PDF source.'
          );
        }
        return;
      }

      // 3. Ensure the focused Rem is an incremental Rem, initializing it if necessary.
      if (!(await rem.hasPowerup(powerupCode))) {
        if (!(await confirmNoDuplicateSource(plugin, [rem])).length) return;
        await initIncrementalRem(plugin, rem);
      }

      // 4. Prepare the context for the popup widget, similar to how the Reader does it.
      //    This context tells the popup which incremental Rem and which PDF to work with.
      //    We also include the full list of PDFs on this IncRem so the panel can
      //    render its PDF selector immediately (no re-derivation flash).
      const allPdfs = await getAllPDFsInRem(plugin, rem);
      const context = {
        incrementalRemId: rem._id,
        pdfRemId: pdfRem._id,
        totalPages: undefined, // Not available in the editor context
        currentPage: undefined, // Not available in the editor context
        allPdfRemIds: allPdfs.map((p) => p.rem._id),
      };

      // 5. Store the context in session storage so the popup can access it.
      await plugin.storage.setSession('pageRangeContext', context);

      // 6. Open the popup widget.
      await plugin.widget.openPopup(pageRangeWidgetId, {
        remId: rem._id, // Pass remId for consistency, though the widget relies on session context.
      });
    },
  });

  plugin.app.registerCommand({
    id: 'incremental-everything',
    keyboardShortcut: 'opt+x',
    name: 'Make Incremental (Extract)',
    quickCode: 'ext',
    action: async () => {
      createExtract(plugin);
    },
  });

  // Toggle "• " at the start of each selected line within a single rem. Handy
  // for restoring bullets that PDF highlights flatten into soft-wrapped text.
  // opt+8 types the bullet glyph and opt+shift+8 the degree symbol (°) on macOS,
  // ctrl+opt+shift+8 is used to apply blue highlight to inline text in Remnote,
  // so we use Shift+F8.
  plugin.app.registerCommand({
    id: 'bulletize-inline-selection',
    name: 'Bulletize Inline Selected Text',
    keyboardShortcut: 'shift+F8',
    quickCode: 'bul',
    action: async () => {
      await bulletizeSelection(plugin);
    },
  });

  // List tools — operate on the whole FOCUSED rem (no text selection needed),
  // unlike bulletize which works line-by-line on a selection. See lib/listify.ts.
  //
  // Two-step, reviewable flow for turning a flattened PDF-highlight list into a
  // proper outline: (1) inlinize inserts "\n• " before each detected enumerator
  // so you can eyeball the split (run again to toggle blank-line spacing without
  // bullets); (2) break-to-children turns each item line into a child rem after
  // snapshotting the original for restore.
  plugin.app.registerCommand({
    id: 'inlinize-detected-list',
    name: 'Inlinize Detected List',
    keyboardShortcut: 'ctrl+shift+F8',
    quickCode: 'inl',
    action: async () => {
      await inlinizeListSelection(plugin);
    },
  });

  plugin.app.registerCommand({
    id: 'break-inline-list-to-children',
    name: 'Break Inline List Into Children',
    quickCode: 'brl',
    action: async () => {
      await breakInlineListToChildren(plugin);
    },
  });

  plugin.app.registerCommand({
    id: 'restore-list-rem',
    name: 'Restore List Rem (undo break)',
    quickCode: 'rlr',
    action: async () => {
      await restoreListRem(plugin);
    },
  });


  // The band badge colours are baked into a stylesheet at registration time from
  // a snapshot of the priority distribution, so a badge coloured from the
  // absolute fallback scale is indistinguishable from a correctly ranked one.
  // This turns on the full band → percentile → colour dump for that diagnosis.
  // Per device, and it survives a reload, so the mapping can be inspected on the
  // next activation — which is when the interesting (cold-cache) run happens.
  plugin.app.registerCommand({
    id: 'toggle-priority-band-logging',
    name: 'Toggle Priority Band Colour Logging',
    description:
      'Verbose console logging of the band → percentile → colour mapping used by the priority badges.',
    action: async () => {
      const next = !(await plugin.storage.getLocal<boolean>(priorityBandVerboseLogsKey));
      await plugin.storage.setLocal(priorityBandVerboseLogsKey, next);
      // Re-register immediately so switching it on prints the current mapping
      // rather than making the user wait for the next reload.
      if (next) await plugin.storage.setSession(priorityBandColorsReloadKey, Date.now());
      await plugin.app.toast(
        `Priority band colour logging ${next ? 'ON — see the console' : 'OFF'}.`
      );
    },
  });

  plugin.app.registerCommand({
    id: 'debug-incremental-everything',
    name: 'Debug Incremental RemNote',
    action: async () => {
      const rem = await plugin.focus.getFocusedRem();
      if (!rem) {
        return;
      }
      // NOTE: We intentionally open the debug popup for ANY focused rem, even
      // ones without the Incremental/CardPriority/Dismissed powerups. The
      // "Search / Linkage Diagnostics" section is useful on plain concept rems
      // (e.g. to investigate why a rem is invisible in reference search). The
      // powerup-specific sections inside the widget hide themselves when the
      // corresponding powerup is absent.
      await plugin.widget.openPopup('debug', {
        remId: rem._id,
      });
    },
  });

  // Find Rem — a re-ranking picker that surfaces rems the built-in search can't
  // (all-common-token names like "Navegação Interior"). Enter inserts a
  // reference; Shift+Enter / Shift+click opens the rem in a new pane (the only
  // practical way to reach these "invisible" rems). Floating so the editor
  // stays visible. (Command id kept stable for back-compat.)
  plugin.app.registerCommand({
    id: 'find-insert-reference',
    name: 'Find Rem (insert reference / open in pane)',
    keyboardShortcut: 'opt+shift+f',
    quickCode: 'fir',
    action: async () => {
      // Seed the picker's search box with any selected text (the user can edit
      // it in the widget). openFloatingWidget has no contextData param, so we
      // hand it off via session storage.
      let initialQuery = '';
      try {
        const sel = await plugin.editor.getSelectedText();
        if (sel?.richText?.length) {
          initialQuery = (await plugin.richText.toString(sel.richText)).trim();
        }
      } catch { /* no selection */ }
      await plugin.storage.setSession('reference-finder-initial-query', initialQuery);

      // Capture the rem the picker was triggered from (focus is still in the
      // editor here) so the widget can exclude it from results — referencing a
      // rem to itself is never useful and it often ranked first.
      let sourceRemId = '';
      try {
        const focused = await plugin.focus.getFocusedRem();
        if (focused?._id) sourceRemId = focused._id;
      } catch { /* no focused rem */ }
      await plugin.storage.setSession('reference-finder-source-rem', sourceRemId);

      // Open the picker with its LEFT edge at the caret. getCaretPosition can
      // momentarily return undefined right after a shortcut fires (focus
      // settling), and returns a valid rect for a collapsed caret too — so retry
      // a few times. If the caret sits near the right edge the widget would spill
      // off-screen; the widget itself measures the viewport and flips to the left
      // (the plugin sandbox here can't read the host window width — innerWidth is
      // 0 and cross-origin reads throw — so the correction has to live widget-side
      // via plugin.widget.getDimensions).
      let position: { top?: number; left?: number } = { top: 90, left: 320 };
      const readCaret = async (attempts: number, delayMs: number): Promise<DOMRect | undefined> => {
        let c: DOMRect | undefined;
        for (let i = 0; i < attempts; i++) {
          try { c = await plugin.editor.getCaretPosition(); } catch { c = undefined; }
          // A zero-rect (0,0,0,0) means the caret isn't reported yet (focus still
          // settling) — keep retrying rather than accepting it and falling back.
          if (c && (c.left !== 0 || c.top !== 0)) return c;
          await new Promise((r) => setTimeout(r, delayMs));
        }
        return undefined;
      };
      let caret = await readCaret(8, 40);

      // Empty rems (e.g. a Rem you just created with Enter) have NO caret rect —
      // a collapsed selection in an empty element has no bounding box, so
      // getCaretPosition returns undefined no matter how long we wait. Probe it:
      // drop a zero-width space to give the caret something to measure against,
      // read the position, then remove it (always cleaned up in `finally`).
      if (!caret) {
        let probed = false;
        try {
          await plugin.editor.insertPlainText('\u200B');
          probed = true;
          caret = await readCaret(5, 30);
        } catch (e) {
          console.warn('[reference-finder] caret probe failed:', e);
        } finally {
          if (probed) {
            try { await plugin.editor.deleteCharacters(1, -1); }
            catch (e) { console.warn('[reference-finder] caret probe cleanup failed:', e); }
          }
        }
      }
      // Hand the caret rect to the widget so it can also flip ABOVE the caret
      // when there isn't room below (DOMRect getters aren't JSON-serializable, so
      // copy the fields onto a plain object).
      let caretRect: { top: number; bottom: number; left: number; right: number } | null = null;
      if (caret) {
        position = { top: Math.round(caret.bottom) + 6, left: Math.round(caret.left) };
        caretRect = { top: caret.top, bottom: caret.bottom, left: caret.left, right: caret.right };
      }
      await plugin.storage.setSession('reference-finder-caret', caretRect);
      await plugin.window.openFloatingWidget('reference_finder', position);
    },
  });

  // Update the cancel command to use synced storage
  plugin.app.registerCommand({
    id: 'cancel-no-inc-rem-timer',
    name: 'Cancel No Inc Rem Timer',
    action: async () => {
      const timerEnd = await plugin.storage.getSynced<number>(noIncRemTimerKey);
      if (timerEnd && timerEnd > Date.now()) {
        await plugin.storage.setSynced(noIncRemTimerKey, null);
        await plugin.app.toast('Incremental rem timer cancelled. Normal queue behavior resumed.');
        // Force queue refresh
        await plugin.storage.setSynced('queue-refresh-trigger', Date.now());
      } else {
        await plugin.app.toast('No active timer to cancel.');
      }
    },
  });

  // The Priority Queue popup — the persistent, per-scope review document.
  plugin.app.registerCommand({
    id: 'create-priority-review',
    name: 'Priority Queue',
    description:
      'Open the Priority Queue: a persistent review document topped up with your highest-priority due items and drained as you review them, with the Cooling list.',
    // Opt+Shift+L, with Learn (Cmd+L); Opt+Shift+R is RemNote's Restore Last Closed Tab.
    keyboardShortcut: 'opt+shift+l',
    quickCode: 'prq',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();

      await plugin.storage.setSession('reviewDocContext', {
        scopeRemId: focused?._id || null,
        scopeName: focused ? await safeRemTextToString(plugin, focused.text) : 'Full KB',
      });

      await plugin.widget.openPopup('priority_queue_popup');
    },
  });

  // Clean-up pass over the documents the command above creates.
  //
  // A Priority Review Document is a snapshot: its entries are Rem references
  // chosen from what was due when it was built, and nothing updates them
  // afterwards. Once an item has been reviewed its entry keeps feeding the
  // document's queue, so an older document goes on serving what you have
  // already done — which under RemNote's current gathering rules is what
  // crowds out the priorities the document existed to reach.
  plugin.app.registerCommand({
    id: 'clean-priority-review',
    name: 'Clean Priority Review Documents',
    description:
      'Finds the entries in your Priority Review Documents whose Rem no longer has anything due — reviewed flashcards and incremental Rems — and removes them after you confirm, per document.',
    quickCode: 'clean',
    action: async () => {
      await plugin.widget.openPopup('prd_cleanup_popup');
    },
  });

  // Straight to Practice on the full-KB Priority Queue, for the keyboard.
  plugin.app.registerCommand({
    id: 'practice-priority-queue-kb',
    name: 'Learn - Practice Priority Queue (Full Knowledge Base)',
    description: 'Opens the queue on the full-KB Priority Queue document — the same route as its Practice button.',
    quickCode: 'learn',
    // Cmd+L / Ctrl+L, next to RemNote's mod+shift+l (Global Queue). RemNote binds
    // no mod+l by default; the only listener is its CSS theme-preview lock.
    keyboardShortcut: 'mod+l',
    action: async () => {
      if (await isQueueOpen(plugin)) {
        await plugin.app.toast('A queue is already open.');
        return;
      }
      const info = await findPriorityQueueDoc(plugin, null);
      if (!info) {
        await plugin.app.toast('No Priority Queue yet — open the Priority Queue popup (quick code prq) and press Build.');
        return;
      }
      await practicePriorityQueue(plugin, info.doc);
    },
  });

  // Command to manually refresh the card priority cache ---
  //
  // forceCold is not optional in spirit. Startup reads the saved copy and only
  // re-reads what changed, but this command is what someone runs when they think
  // the cache is wrong — and the saved copy is derived from the same state they
  // are doubting. Serving it back would make the command a no-op in exactly the
  // case it exists for. Cold re-reads every priority slot from the database and
  // rewrites the saved copy from the result, repairing it in passing.
  plugin.app.registerCommand({
    id: 'refresh-card-priority-cache',
    name: 'Refresh Card Priority Cache',
    description:
      'Re-reads every card priority from the database, ignoring the saved copy, and rebuilds both the cache and the saved copy from it.',
    action: async () => {
      await plugin.app.toast('Rebuilding card priority cache from the database…');
      await loadCardPriorityCache(plugin, { forceCold: true });
    },
  });

  // Same reasoning for the IncRem cache, which startup also serves from a saved
  // copy (lib/incremental_rem/persistence.ts): the command re-reads every IncRem.
  plugin.app.registerCommand({
    id: 'refresh-increm-cache',
    name: 'Refresh IncRem Cache',
    description:
      'Re-reads every Incremental Rem from the database, ignoring the saved copy, and rebuilds both the cache and the saved copy from it.',
    action: async () => {
      await plugin.app.toast('Rebuilding the IncRem cache from the database…');
      const loaded = await loadIncrementalRemCache(plugin, { forceCold: true });
      await plugin.app.toast(`IncRem cache rebuilt: ${loaded.length} Incremental Rems.`);
    },
  });

  // Backfill / repair for the table-cell priority badges. The band tags are kept
  // current by the write paths (setCardPriority and the three IncRem priority
  // writes in tracker.ts), so this exists for two cases: the first run after
  // enabling the feature, and repairing drift from a priority written by a path
  // that predates the hooks.
  plugin.app.registerCommand({
    id: 'refresh-priority-bands',
    name: 'Refresh Priority Badges (Tables and PDF highlights)',
    description:
      'Recomputes the band tag that draws the priority badge inside table cells, for every IncRem and every rem with a card priority.',
    action: async () => {
      console.log('[PriorityBands] Refresh started');
      // Tag definitions may have changed since the cache was filled.
      clearBandEligibilityCache();
      await plugin.app.toast('Refreshing priority badges…');
      const t0 = performance.now();
      try {
        const [incPowerup, cardPowerup] = await Promise.all([
          plugin.powerup.getPowerupByCode(powerupCode),
          plugin.powerup.getPowerupByCode(CARD_PRIORITY_CODE),
        ]);
        const [incRems, cardRems] = await Promise.all([
          incPowerup?.taggedRem() ?? Promise.resolve([]),
          cardPowerup?.taggedRem() ?? Promise.resolve([]),
        ]);

        const remIds = Array.from(
          new Set([...incRems, ...cardRems].map((r) => r._id))
        );

        // Suppress GlobalRemChanged for the duration — this writes powerups across
        // potentially thousands of rems, exactly what the flag exists for.
        console.log(
          `[PriorityBands] Phase 1/2 — TABLE badges. Scanning ${remIds.length} prioritised rems ` +
          `(${incRems.length} IncRems, ${cardRems.length} with card priority). ` +
          `Also harvests their links, which phase 2 needs to find highlights.`
        );

        if (!remIds.length) {
          console.log('[PriorityBands] Refresh complete — nothing to do');
          await plugin.app.toast('Priority badges: nothing to refresh.');
          return;
        }

        await plugin.storage.setSession('plugin_operation_active', true);
        let stats = { changed: 0, eligible: 0 };
        // Highlights this plugin never extracted from cannot be enumerated (see
        // syncAllHighlightBands), so phase 1 harvests the links out of each
        // prioritised rem's text as it goes and phase 2 resolves them.
        const referencedIds = new Set<string>();
        try {
          stats = await syncPriorityBands(plugin as any, remIds, (done, total, sofar) => {
            console.log(
              `[PriorityBands] Phase 1 (table badges) ${done}/${total} scanned — ` +
              `${sofar.changed} updated, ${sofar.eligible} table-eligible`
            );
          }, referencedIds);
        } finally {
          await plugin.storage.setSession('plugin_operation_active', false);
        }

        console.log(
          `[PriorityBands] Phase 1 done — ${stats.changed} table badges updated ` +
          `(${stats.eligible} of ${remIds.length} rems were table-eligible)`
        );

        // Phase 2: HIGHLIGHT badges, in the REVERSE direction — each highlight
        // pulls from every rem linking to it. Deterministic where a push would be
        // last-writer-wins, and it is the only path that sees dismissed rems and
        // card-only links. Phase 1 does no highlight work at all.
        console.log('[PriorityBands] Phase 2/2 — HIGHLIGHT badges. Enumerating highlights…');
        await plugin.storage.setSession('plugin_operation_active', true);
        let highlightStats = { scanned: 0, changed: 0, noPriority: 0, alreadyCorrect: 0 };
        try {
          highlightStats = await syncAllHighlightBands(
            plugin as any,
            (done, total, sofar) => {
              console.log(
                `[PriorityBands] Phase 2 (highlight badges) ${done}/${total} — ${sofar} updated`
              );
            },
            referencedIds
          );
        } finally {
          await plugin.storage.setSession('plugin_operation_active', false);
        }
        console.log(
          `[PriorityBands] Phase 2 done — ${highlightStats.changed} highlight badges updated ` +
          `of ${highlightStats.scanned} examined ` +
          `(${highlightStats.alreadyCorrect} already correct, ` +
          `${highlightStats.noPriority} resolved to no priority)`
        );

        const secs = Math.round((performance.now() - t0) / 100) / 10;
        // Report the breakdown: "0 updated" is ambiguous on its own, since it can
        // mean everything was already correct OR nothing was eligible.
        const summary =
          `Priority badges refreshed in ${secs}s — tables: ${stats.changed} updated ` +
          `(${stats.eligible} eligible of ${remIds.length} rems); ` +
          `highlights: ${highlightStats.changed} updated of ${highlightStats.scanned}.`;
        console.log(`[PriorityBands] ✅ ${summary}`);
        // Priorities moved, so the band→percentile colour mapping may have too.
        // registerCSS is index-only; bumping this key makes the index widget's
        // plugin.track re-register the band stylesheets with fresh colours.
        await plugin.storage.setSession(priorityBandColorsReloadKey, Date.now());
        await plugin.app.toast(`✅ ${summary}`);
      } catch (err) {
        console.error('[PriorityBands] refresh failed', err);
        await plugin.app.toast('Refreshing priority badges failed — see console.');
      }
    },
  });

  // Command to bulk-import Incremental Rems with pre-computed rep histories
  // from a JSON payload (e.g. generated by scripts/convert_study_log.py)
  plugin.app.registerCommand({
    id: 'import-incremental-history',
    name: 'Import Incremental Rems with History',
    description:
      'Create Incremental Rems from a JSON file, including full repetition history, priority and Created date.',
    action: async () => {
      await plugin.widget.openPopup('import_increm_history');
    },
  });

  // Import the Global Default Scheduler's settings and the cards on other schedulers,
  // from a JSON file written by scripts/export_scheduler_cards.py
  plugin.app.registerCommand({
    id: 'import-scheduler-cards',
    name: 'Import RemNote Scheduler Data',
    description:
      "Fill the plugin's FSRS settings from your Global Default Scheduler, and label the cards on other schedulers so Card Analytics and FSRS Calibration can leave them out.",
    action: async () => {
      await plugin.widget.openPopup('import_scheduler_cards');
    },
  });

  // Command to jump to rem by ID using a popup widget
  plugin.app.registerCommand({
    id: 'jump-to-rem-by-id',
    name: 'Jump to Rem by ID',
    action: async () => {
      // Open the popup widget for input
      await plugin.widget.openPopup('jump_to_rem_input');
    },
  });
  plugin.app.registerCommand({
    id: 'review-increm-in-editor',
    name: 'Review in Editor (Execute Repetition)',
    keyboardShortcut: 'ctrl+shift+j',
    quickCode: 'er',
    action: async () => {
      console.log('--- Review Incremental Rem in Editor Command Triggered ---');

      const url = await plugin.window.getURL();
      const isQueue = url && url.includes('/flashcards');

      if (isQueue) {
        // Queue context: an explicit selection (previewer, sidebar, …) wins over
        // the queue item, exactly like Ctrl+D — see lib/queue_target.
        const target = await resolveQueueCommandTarget(plugin);
        const { remId, incRemTurnRemId } = target;

        if (!remId) {
          await plugin.app.toast('No card or Incremental Rem currently active in the queue.');
          return;
        }

        const rem = await plugin.rem.findOne(remId);
        if (!rem) return;

        const hasIncPowerup = await rem.hasPowerup(powerupCode);
        if (!hasIncPowerup) {
          await plugin.app.toast(
            target.isTargetingQueueContext
              ? 'Current card is not an Incremental Rem.'
              : 'The selected Rem is not an Incremental Rem.'
          );
          return;
        }

        if (target.isActiveIncRemTurn) {
          // The queue is reviewing this very Rem: the elapsed reading time
          // belongs to it, and the timer continues the same engagement.
          await handleReviewInEditorRem(plugin, rem, null);
          return;
        }

        // A Rem picked out of the previewer (or any other selection) is an
        // EDITOR target, and the previewer is an editor surface — so it gets
        // the editor flow: the Execute Repetition popup, where the review time
        // and interval are the user's to set, and nothing is written until they
        // confirm. `queueIncRemId` tells that popup a queue turn is live, so it
        // can deduct the recorded time from it (Confirm Review) or close it out
        // properly (Start Timer, which navigates away from the queue).
        if (!incRemTurnRemId) {
          // Flashcard turn: no Incremental review is in progress, so nothing may
          // inherit the stale clock of an IncRem injected earlier in the session.
          await plugin.storage.setSession(incremReviewStartTimeKey, null);
        }

        await plugin.widget.openPopup('editor_review', {
          remId: rem._id,
          queueIncRemId: incRemTurnRemId,
        });
      } else {
        // Editor context behavior
        // Get focused Rem
        const focusedRem = await plugin.focus.getFocusedRem();
        if (!focusedRem) {
          await plugin.app.toast('No Rem focused');
          return;
        }

        // Check if it's an Incremental Rem
        const hasIncPowerup = await focusedRem.hasPowerup(powerupCode);
        if (!hasIncPowerup) {
          await plugin.app.toast('This Rem is not tagged as an Incremental Rem');
          return;
        }

        // Is the Editor Review Timer already running for a DIFFERENT rem? Then
        // its clock is counting the time the user is about to record here, and
        // Start Timer would take the timer away from it — the editor twin of
        // the queue case above.
        const runningTimerRemId = await plugin.storage.getSession<string>(editorReviewTimerRemIdKey);
        const otherReviewRunning =
          !!runningTimerRemId && runningTimerRemId !== focusedRem._id ? runningTimerRemId : undefined;

        // Open the editor review popup
        await plugin.widget.openPopup('editor_review', {
          remId: focusedRem._id,
          editorTimerRemId: otherReviewRunning,
        });
      }
    },
  });

  // Set Read Point (Bookmark) for rem-type IncRems. Associates the focused rem
  // (a descendant of an Incremental outline) as the IncRem's current reading
  // position — the rem-type analogue of a PDF/HTML highlight bookmark.
  plugin.app.registerCommand({
    id: 'set-read-point',
    name: 'Set Read Point (Bookmark)',
    keyboardShortcut: 'ctrl+F7',
    quickCode: 'srp',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      if (!focused) {
        await plugin.app.toast('No Rem focused — place your cursor in the rem you want to bookmark.');
        return;
      }

      // Resolve the IncRem this read point belongs to. Prefer an active review
      // session (editor-review timer → queue) whose IncRem actually contains
      // the focused rem; otherwise fall back to the nearest ancestor IncRem.
      // The focused rem must be a strict descendant — you can't bookmark the
      // outline header against itself.
      const sessionIncRemId =
        (await plugin.storage.getSession<string>(editorReviewTimerRemIdKey)) ||
        (await plugin.storage.getSession<string>(currentIncRemKey)) ||
        null;

      let incRemId: string | null = null;
      if (
        sessionIncRemId &&
        sessionIncRemId !== focused._id &&
        (await isDescendantOf(plugin, focused, sessionIncRemId))
      ) {
        incRemId = sessionIncRemId;
      } else {
        incRemId = await findNearestAncestorIncRem(plugin, focused);
      }

      if (!incRemId) {
        await plugin.app.toast(
          'No ancestor Incremental Rem found. Read points apply to a rem inside an Incremental outline.'
        );
        return;
      }

      await setRemReadPoint(plugin, incRemId, focused._id);
      const text = await safeRemTextToString(plugin, focused.text);
      const short = text.length > 50 ? text.slice(0, 50) + '…' : text;
      await plugin.app.toast(`🔖 Read point set: "${short}"`);
    },
  });

  // View the read-point history for a rem-type IncRem. Reuses the bookmark
  // popup in "rem" mode (resolved from the focused rem or active session).
  plugin.app.registerCommand({
    id: 'view-read-points',
    name: 'View Read Points (History)',
    keyboardShortcut: 'ctrl+shift+F7',
    quickCode: 'vrp',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      const incRemId = await resolveReadPointIncRem(plugin, focused);
      if (!incRemId) {
        await plugin.app.toast(
          'No Incremental Rem found. Focus a rem inside an Incremental outline (or review one) first.'
        );
        return;
      }
      await plugin.widget.openPopup('pdf_bookmark_popup', { mode: 'rem', incRemId });
    },
  });

  // Tag every rem holding an image inside the focused rem / open document, so
  // RemNote's document Filter can isolate them — search alone cannot, because an
  // image carries no indexed text.
  plugin.app.registerCommand({
    id: 'tag-rems-with-images',
    name: 'Tag Rems With Images',
    description:
      'Marks every Rem containing an image inside the focused Rem (or the open document) with the HasImage tag, and clears the tag from Rems that no longer hold one.',
    quickCode: 'img',
    action: async () => {
      // Scope: the focused rem when the cursor is in one, otherwise whatever
      // document the focused pane has open — so the command works from the
      // document title, where there is no focused rem. Resolved here rather than
      // in the popup: by the time the widget mounts the editor has lost focus,
      // so getFocusedRem() would come back empty.
      let scope = await plugin.focus.getFocusedRem();
      if (!scope) {
        const paneId = await plugin.window.getFocusedPaneId();
        const openRemId = await plugin.window.getOpenPaneRemId(paneId);
        scope = openRemId ? (await plugin.rem.findOne(openRemId)) || undefined : undefined;
      }

      // A missing scope is not an error: the popup still offers the whole-KB
      // scan, and simply disables the scope button.
      const rawName = scope ? await safeRemTextToString(plugin, scope.text) : '';
      const scopeName = rawName.length > 80 ? rawName.slice(0, 80) + '…' : rawName;

      await plugin.widget.openPopup('image_scan_popup', {
        scopeRemId: scope?._id ?? null,
        scopeName,
      });
    },
  });

  // The cleanup half of the command above. Destroys nothing: the tag is derived
  // from the images themselves, so "Tag Rems With Images" rebuilds it exactly —
  // the same relationship "Remove All Priority Band Tags" has to "Refresh
  // Priority Badges (Tables)". It exists because a whole-KB scan can mark 20k+
  // rems and RemNote's own UI offers no way to take a tag off in bulk.
  plugin.app.registerCommand({
    id: 'remove-image-tags',
    name: `Remove ${hasImagePowerupName} Tags`,
    description: `Takes the ${hasImagePowerupName} tag off every Rem that carries it, in the focused Rem's subtree or across the whole knowledge base. Rebuild it any time with "Tag Rems With Images".`,
    quickCode: 'rmimg',
    action: async () => {
      // Same scope resolution as the scan, and for the same reason: by the time
      // the widget mounts the editor has lost focus.
      let scope = await plugin.focus.getFocusedRem();
      if (!scope) {
        const paneId = await plugin.window.getFocusedPaneId();
        const openRemId = await plugin.window.getOpenPaneRemId(paneId);
        scope = openRemId ? (await plugin.rem.findOne(openRemId)) || undefined : undefined;
      }

      const rawName = scope ? await safeRemTextToString(plugin, scope.text) : '';
      const scopeName = rawName.length > 80 ? rawName.slice(0, 80) + '…' : rawName;

      await plugin.widget.openPopup('image_scan_popup', {
        scopeRemId: scope?._id ?? null,
        scopeName,
        mode: 'remove',
      });
    },
  });

  // Cleanup for Anki imports. Anki's Extra field is HTML, so an importer that
  // maps it onto Extra Card Detail turns every paragraph break into its own
  // child Rem — and the empty ones surface in the queue as "Unnamed". They hold
  // no text, so RemNote's own search cannot find them; the powerup's membership
  // list is the only way to enumerate them.
  plugin.app.registerCommand({
    id: 'delete-empty-ecd-rems',
    name: 'Delete Empty Extra Card Detail Rems',
    description:
      'Finds Rems tagged Extra Card Detail that hold nothing at all — the blank bullets an Anki import leaves behind, which appear as "Unnamed" in the queue — and deletes them after you confirm the count.',
    quickCode: 'decd',
    action: async () => {
      // Same scope resolution as the image scan, and for the same reason: by the
      // time the widget mounts the editor has lost focus, so getFocusedRem()
      // would come back empty.
      let scope = await plugin.focus.getFocusedRem();
      if (!scope) {
        const paneId = await plugin.window.getFocusedPaneId();
        const openRemId = await plugin.window.getOpenPaneRemId(paneId);
        scope = openRemId ? (await plugin.rem.findOne(openRemId)) || undefined : undefined;
      }

      const rawName = scope ? await safeRemTextToString(plugin, scope.text) : '';
      const scopeName = rawName.length > 80 ? rawName.slice(0, 80) + '…' : rawName;

      await plugin.widget.openPopup('empty_ecd_popup', {
        scopeRemId: scope?._id ?? null,
        scopeName,
      });
    },
  });

  // The transcript of a whole YouTube video or a Video Extract
  // (lib/video_transcript.ts): the queue item, else the focused Rem, else the
  // Rem under an Editor Review (RemNote's video page has no focused Rem), else
  // a Rem open in a pane. A note under a video or an extract counts as that
  // video or extract.
  const addTranscriptCommand = async (source: TranscriptSource) => {
    const candidates: string[] = [];
    if ((await plugin.window.getURL()).includes('/flashcards')) {
      const queueTarget = (await resolveQueueCommandTarget(plugin)).remId;
      if (queueTarget) candidates.push(queueTarget);
    } else {
      const focused = await plugin.focus.getFocusedRem();
      if (focused) candidates.push(focused._id);
      const reviewed = await plugin.storage.getSession<string>(editorReviewTimerRemIdKey);
      if (reviewed) candidates.push(reviewed);
      candidates.push(...(await plugin.window.getOpenPaneRemIds()));
    }

    let target: TranscriptTarget | null = null;
    for (const id of candidates) {
      const rem = await plugin.rem.findOne(id);
      target = rem ? await transcriptTargetForRem(plugin, rem) : null;
      if (target) break;
    }
    if (!target) {
      await showMessageDialog(plugin, {
        title: 'No video here',
        message: 'Add Video Transcript works on a YouTube video or a Video Extract, or a note inside one.',
        detail: 'Focus the video or extract (or a note under it), or run the command on it in the queue.',
        tone: 'info',
      });
      return;
    }

    const what = target.range ? "the extract's transcript" : 'the transcript';
    await plugin.app.toast(
      source === 'audio'
        ? `🎙️ Transcribing the audio for ${what}${target.range ? '' : ' (can take minutes)'}…`
        : `📜 Fetching ${what}…`
    );
    try {
      const written = await addVideoTranscript(plugin, target, source);
      const blocks = written.remIds.length;
      let tidied = '';
      if (await shouldTidy(plugin, written)) {
        await plugin.app.toast(`✨ Tidying ${blocks} block${blocks > 1 ? 's' : ''} with Claude…`);
        try {
          await tidyTranscript(plugin, written);
          tidied = ', tidied';
        } catch (e) {
          console.warn('[VideoTranscript] Could not tidy:', e);
          tidied = ', not tidied';
        }
      }
      await plugin.app.toast(
        `✓ 📜 Added ${blocks} block${blocks > 1 ? 's' : ''} (${describeTranscript(written.transcript)}${tidied})`
      );
    } catch (e) {
      console.error('[VideoTranscript]', e);
      await showMessageDialog(plugin, {
        title: 'Transcript failed',
        message: e instanceof Error ? e.message : String(e),
        tone: 'error',
      });
    }
  };

  plugin.app.registerCommand({
    id: 'add-video-transcript',
    name: 'Add Video Transcript',
    description:
      "Add the transcript of a YouTube video, or of a Video Extract's range, from the video's captions " +
      '(from its audio when it has none and Whisper is set up)',
    quickCode: 'avt',
    action: () => addTranscriptCommand('auto'),
  });

  plugin.app.registerCommand({
    id: 'add-video-transcript-audio',
    name: 'Add Video Transcript from Audio',
    description:
      "Transcribe a YouTube video's audio, or a Video Extract's range of it, with Whisper on this computer, " +
      'even when the video has captions',
    quickCode: 'avta',
    action: () => addTranscriptCommand('audio'),
  });

  // Local videos (lib/local_video.ts): the helper's macOS dialog picks a folder
  // or a file, which it places in a video library.
  const localVideoFailure = (e: unknown) =>
    showMessageDialog(plugin, {
      title: 'Local video',
      message: e instanceof Error ? e.message : String(e),
      tone: 'error',
    });

  plugin.app.registerCommand({
    id: 'import-local-videos',
    name: 'Import Local Videos',
    description:
      'Pick a folder of videos on this computer and import it as a document of Incremental Rems, one per video',
    quickCode: 'ilv',
    action: async () => {
      try {
        const focused = await plugin.focus.getFocusedRem();
        await plugin.app.toast('📂 Choose the folder in the dialog…');
        const picked = await chooseLocalVideo(plugin, 'folder', 'Choose a folder of videos to import');
        if (!picked) return;
        await plugin.widget.openPopup('local_video_import', {
          ...picked,
          parentId: focused?._id,
          parentName: focused ? await safeRemTextToString(plugin, focused.text) : undefined,
        });
      } catch (e) {
        await localVideoFailure(e);
      }
    },
  });

  plugin.app.registerCommand({
    id: 'incremental-rems-by-website',
    name: 'Incremental Rems by Website',
    description: 'List your Incremental and Dismissed Rems by the website of their source, starting at the focused Rem\'s website',
    quickCode: 'irw',
    action: async () => {
      const domain = await websiteOfRem(plugin, await plugin.focus.getFocusedRem());
      await plugin.widget.openPopup(SOURCE_SITES_POPUP, { domain });
    },
  });

  plugin.app.registerCommand({
    id: 'link-local-video',
    name: 'Link Local Video',
    description: 'Pick a video file on this computer for the focused Rem, and make the Rem Incremental',
    quickCode: 'llv',
    action: async () => {
      const rem = await plugin.focus.getFocusedRem();
      if (!rem) {
        await plugin.app.toast('Focus the Rem the video belongs to first.');
        return;
      }
      try {
        if (!(await confirmNoDuplicateSource(plugin, [rem])).length) return;
        await plugin.app.toast('🎞️ Choose the video in the dialog…');
        const file = await chooseLocalVideo(plugin, 'file', 'Choose a video for this Rem');
        if (!file) return;
        await setLocalVideo(rem, file);
        const name = localVideoTitle(file.path);
        if (!rem.text?.length) await rem.setText([name]);
        const wasIncremental = await rem.hasPowerup(powerupCode);
        if (!wasIncremental) await initIncrementalRem(plugin, rem);
        await plugin.app.toast(`🎞️ Linked “${name}”${wasIncremental ? '' : ', and made it Incremental'}`);
      } catch (e) {
        await localVideoFailure(e);
      }
    },
  });

  // A video that explains a flashcard, on the card's own Rem: shown under the
  // answer after Show Answer (widgets/card_video.tsx) and under the Rem's title
  // in the editor. The Rem stays as it is: nothing is made Incremental.
  plugin.app.registerCommand({
    id: 'link-local-video-card-extra',
    name: 'Link Local Video as Card Extra',
    description: 'Pick a video file on this computer that explains the focused flashcard, shown with its answer',
    quickCode: 'llce',
    action: async () => {
      const rem = await plugin.focus.getFocusedRem();
      if (!rem) {
        await plugin.app.toast('Focus the flashcard the video explains first.');
        return;
      }
      try {
        await plugin.app.toast('🎞️ Choose the video in the dialog…');
        const file = await chooseLocalVideo(plugin, 'file', 'Choose the video that explains this card');
        if (!file) return;
        await setCardVideo(rem, file);
        const name = localVideoTitle(file.path);
        const hasCards = (await rem.getCards()).length > 0;
        await plugin.app.toast(
          hasCards
            ? `🎞️ “${name}” will show with this card's answer`
            : `🎞️ Linked “${name}”: it will show with the answer once this Rem has a flashcard`
        );
      } catch (e) {
        await localVideoFailure(e);
      }
    },
  });

  // Pre-computation command
  await plugin.app.registerCommand({
    id: 'update-card-priorities',
    name: 'Update all inherited Card Priorities',
    description: 'Update all inherited Card Priorities (and pre-compute and tag all card not yet prioritized)',
    quickCode: 'ucp',
    action: async () => {
      // This command exists to materialise inherited/default tags KB-wide, which
      // setCardPriority refuses while the opt-in is off. Without this check it
      // would run its whole scan and report success having written nothing.
      if (!(await getIESetting(plugin, enableFlashcardPrioritisationId))) {
        await plugin.app.toast(
          'Enable Flashcard Prioritisation first — inherited priorities are not tagged while it is off.'
        );
        return;
      }
      await updateAllCardPriorities(plugin);
    },
  });

  // Cleanup command. Two scopes, because the two intentions behind "remove the
  // CardPriority tags" are very different: undoing the plugin's own automatic
  // tagging (reversible, what someone who just turned the opt-in off wants) and
  // wiping every priority including the ones set by hand (irreversible).
  await plugin.app.registerCommand({
    id: 'cleanup-card-priority',
    name: 'Remove CardPriority Tags…',
    description:
      'Remove CardPriority powerup tags from this knowledge base — either only the ' +
      'inherited/default ones the plugin created (reversible), or all of them including ' +
      'manual priorities (irreversible).',
    action: async () => {
      const kbName = (await plugin.kb.getCurrentKnowledgeBaseData())?.name || 'this knowledge base';

      // OK / Cancel as a two-way chooser, the same pattern the orphan-card flow
      // uses. The safe option is on OK so a reflexive Enter cannot start the
      // destructive one — Cancel only leads to further warnings.
      const derivedOnly = confirm(
        `🧹 Remove CardPriority Tags — "${kbName}"\n\n` +
          `Which tags should be removed?\n\n` +
          `➡️ OK = INHERITED & DEFAULT only (recommended)\n` +
          `      The tags the plugin created by itself. Manual priorities, Incremental Rem ` +
          `anchors and your shield history are kept. Fully reversible — rebuild them with ` +
          `"Update all inherited Card Priorities".\n\n` +
          `➡️ Cancel = go to the option to remove EVERYTHING\n` +
          `      Including priorities you set by hand. Cannot be undone. You will be warned again.`
      );

      if (derivedOnly) {
        await removeAllCardPriorityTags(plugin, { scope: 'derived' });
        return;
      }

      const goDestructive = confirm(
        `⚠️ Remove EVERYTHING? — "${kbName}"\n\n` +
          `You chose not to limit the cleanup to inherited/default tags.\n\n` +
          `OK = continue to the full removal (manual priorities included, irreversible)\n` +
          `Cancel = abort, nothing is removed`
      );

      if (!goDestructive) {
        await plugin.app.toast('CardPriority cleanup cancelled');
        return;
      }

      await removeAllCardPriorityTags(plugin, { scope: 'all' });
    },
  });

  // The hidden-slot migration, offered automatically on startup while the KB
  // still has visible Priority rows (lib/card_priority/hidden_slot_migration.ts)
  // and available here for a re-run — a partial run leaves the failed rems with
  // their visible row intact, and running it again picks up exactly those.
  await plugin.app.registerCommand({
    id: 'migrate-card-priority-hidden-slot',
    name: 'Migrate Card Priorities to Hidden Slot…',
    description:
      'Move every card priority out of the visible Priority slot into a hidden one, so ' +
      'flashcards inside tables render their own content instead of a "Priority — 31" row. ' +
      'Backs up every priority first.',
    action: async () => {
      const kbName = (await plugin.kb.getCurrentKnowledgeBaseData())?.name || 'this knowledge base';

      // Verified complete: the deprecated slot is no longer registered, so there
      // is nothing to scan and nothing to move. Running the migration here would
      // fail to resolve the slot definition and abort — say so instead.
      if (await isVisiblePrioritySlotRetired(plugin)) {
        alert(
          `✅ Already migrated — "${kbName}"\n\nEvery card priority lives in the hidden slot and ` +
            `the old visible "Priority" slot has been retired, so there is nothing left to move.\n\n` +
            `To go back, run "Undo Card Priority Hidden-Slot Migration…".`
        );
        return;
      }

      const alreadyDone = await isHiddenSlotMigrated(plugin);

      // NO row scan before the run, sampled or full.
      //
      // A sampled scan must never decide this. `taggedRem()` order is the order the
      // migration walks, so an interrupted run leaves a migrated head and an
      // untouched tail — and a probe that found nothing would refuse the very
      // re-run needed to finish, which is exactly what happened after a restart
      // killed a run part-way through a 45k-rem library. A full scan would be
      // correct but costs the same walk the migration itself does, so it would
      // double the work to answer a question the run answers anyway.
      //
      // The run is idempotent: an already-migrated rem takes the "hidden slot wins"
      // branch and writes nothing. So the command always offers, and the report
      // states what was actually found.
      const scanLine = alreadyDone
        ? 'Re-running to pick up any rems a previous run left behind.'
        : `${await countCardPriorityTaggedRems(plugin)} rem(s) carry the CardPriority tag.`;

      const go = confirm(
        `🔧 Migrate Card Priorities to Hidden Slot — "${kbName}"\n\n` +
          `${scanLine}\n\n` +
          `Every priority is backed up first — to local storage AND a JSON file you keep — then ` +
          `the values move to a hidden slot and the visible rows are deleted.\n\n` +
          `Priorities can no longer be typed directly into the outline afterwards; use the ` +
          `Priority popup, Quick Priority or the batch tools. Reversible with "Undo Card ` +
          `Priority Hidden-Slot Migration".\n\n` +
          `OK = run it now    •    Cancel = abort`
      );
      if (!go) {
        await plugin.app.toast('Migration cancelled');
        return;
      }

      await plugin.app.toast('Backing up card priorities…');
      const result = await runCardPriorityHiddenSlotMigration(
        plugin,
        migrationProgressReporter(plugin)
      );
      if (result.aborted) {
        alert(`⚠️ Migration aborted\n\n${result.aborted}\n\nNothing on your rems was changed.`);
        return;
      }
      const r = result.report!;
      alert(
        `✅ Card priorities migrated — "${kbName}"\n\n${r.verdict}\n\n` +
          `Backup: ${result.backupNote}\n\n` +
          (isCleanSweep(r)
            ? `The old "Priority" slot is now retired: after the reload it is no longer ` +
              `registered, so even the empty row goes away.\n\n`
            : `Re-run this command to retry the rem(s) left behind. The old slot stays ` +
              `registered until none are left.\n\n`) +
          `Reload RemNote to see your tables render their real content.`
      );
    },
  });

  await plugin.app.registerCommand({
    id: 'undo-card-priority-hidden-slot',
    name: 'Undo Card Priority Hidden-Slot Migration…',
    description:
      'Restore card priorities from the backup taken by the hidden-slot migration, putting the ' +
      'visible Priority rows back.',
    action: async () => {
      const retired = await isVisiblePrioritySlotRetired(plugin);
      const go = confirm(
        `↩️ Undo the hidden-slot migration?\n\n` +
          `This restores every priority from the backup, which puts the visible "Priority" rows ` +
          `back on your rems — including inside table cells, where RemNote will again render ` +
          `them in place of the cell's own content.\n\n` +
          (retired
            ? `It takes TWO steps, because the old slot is currently retired and cannot be ` +
              `written: this run only un-retires it, then you reload and run the command again ` +
              `to restore the values. Nothing is lost in between — the priorities stay in the ` +
              `hidden slot until the restore actually runs.\n\n`
            : '') +
          `OK = ${retired ? 'start (step 1 of 2)' : 'restore'}    •    Cancel = keep things as they are`
      );
      if (!go) {
        await plugin.app.toast('Undo cancelled');
        return;
      }
      const { restored, note } = await undoCardPriorityHiddenSlotMigration(
        plugin,
        migrationProgressReporter(plugin)
      );
      alert(
        restored
          ? `↩️ Restore finished\n\n${note}\n\nRELOAD RemNote now. The visible "Priority" slot ` +
            `is registered again on the next start, and until then the restored values in it ` +
            `cannot be read — priorities will fall back to inherited or default.`
          : `⚠️ Nothing restored\n\n${note}`
      );
    },
  });

  // Band cleanup — mirrors the CardPriority cleanup above. Unlike that one this
  // destroys nothing: bands are derived from the priority slots, so "Refresh
  // Priority Badges (Tables)" rebuilds them exactly.
  await plugin.app.registerCommand({
    id: 'cleanup-priority-bands',
    name: 'Remove All Priority Band Tags',
    description:
      'Remove the PriorityBand0-9 tags that draw priority badges in table cells. No priority data is lost; rebuild with "Refresh Priority Badges (Tables)".',
    action: async () => {
      await removeAllPriorityBands(plugin as any);
    },
  });

  // Sanitize rogue tags command
  await plugin.app.registerCommand({
    id: 'sanitize-rogue-card-priority-tags',
    name: 'Sanitize Rogue CardPriority Tags',
    description:
      'Detects and removes the CardPriority powerup from properties and non-flashcards across your KB',
    action: async () => {
      await sanitizeAllRogueCardPriorityTags(plugin);
    },
  });

  // Test console function availability (useful for debugging)
  await plugin.app.registerCommand({
    id: 'test-console-function',
    name: 'Test Console Function',
    description: 'Check if jumpToRemById() is available in console',
    action: async () => {
      // Check if function exists on window
      const isOnWindow = typeof (window as any).jumpToRemById === 'function';

      // Log detailed debugging info
      console.log('=== CONSOLE FUNCTION DEBUG ===');
      console.log('typeof (window as any).jumpToRemById:', typeof (window as any).jumpToRemById);
      console.log('typeof window.jumpToRemById:', typeof (window as any).jumpToRemById);
      console.log('Function defined on window:', isOnWindow);
      console.log('window object:', window);
      console.log('Top window === current window:', window === window.top);

      // Try to log the function itself
      if (isOnWindow) {
        console.log('Function reference:', (window as any).jumpToRemById);
      }

      // Check if we're in an iframe
      const inIframe = window !== window.top;
      if (inIframe) {
        console.warn('⚠️ Plugin is running in an iframe!');
        console.log('To use the function in console, you need to:');
        console.log('1. Open DevTools (F12)');
        console.log('2. Look for the context dropdown (usually says "top")');
        console.log('3. Select the RemNote iframe context');
        console.log("OR use: window.jumpToRemById('rem-id')");
      }

      console.log('==============================');

      if (isOnWindow) {
        await plugin.app.toast('✅ Function is defined. Check console for details.');
        console.log('✅ jumpToRemById() is available!');
        console.log("If you get 'not defined' error, try:");
        console.log("  window.jumpToRemById('your-rem-id-here')");
      } else {
        await plugin.app.toast('❌ jumpToRemById() is NOT available');
        console.error('❌ jumpToRemById() is NOT available');
        console.log('This might indicate the plugin needs to be rebuilt');
      }
    },
  });

  plugin.app.registerCommand({
    id: 'open-inc-rem-main-view',
    name: 'Open Incremental Rems Main View',
    keyboardShortcut: 'opt+shift+i',
    quickCode: 'inc',
    action: async () => {
      await plugin.widget.openPopup('inc_rem_main_view');
    },
  });

  plugin.app.registerCommand({
    id: 'toggle-ignore-tag',
    name: 'Toggle Ignore Tag',
    description: 'Tag/untag the focused Rem (or a multi-rem selection) with #ignore — marks already-read snippets that were left for archive/consultation only.',
    keyboardShortcut: 'ctrl+shift+i',
    quickCode: 'ign',
    action: async () => {
      // Resolve target rems: a multi-rem outline selection (Omnibar-resilient,
      // via getEffectiveSelection) takes precedence; otherwise the single
      // focused rem. Mirrors the multi-rem pattern used by Text Case Converter.
      const selection = await getEffectiveSelection(plugin);
      let rems: PluginRem[] = [];
      if (selection?.type === SelectionType.Rem && selection.remIds?.length) {
        rems = (await plugin.rem.findMany(selection.remIds)) || [];
      } else {
        const focused = await plugin.focus.getFocusedRem();
        if (focused) rems = [focused];
      }

      if (rems.length === 0) {
        await plugin.app.toast('No focused or selected Rem.');
        return;
      }

      // Resolve/create the #ignore tag once for the whole batch.
      let ignoreTagRem = await plugin.rem.findByName(['ignore'], null);
      if (!ignoreTagRem) {
        ignoreTagRem = await plugin.rem.createRem();
        if (!ignoreTagRem) {
          await plugin.app.toast('Could not create #ignore tag.');
          return;
        }
        await ignoreTagRem.setText(['ignore']);
      }
      const tagId = ignoreTagRem._id;

      // Single-rem: plain toggle (unchanged behavior).
      if (rems.length === 1) {
        const rem = rems[0];
        const alreadyTagged = (await rem.getTagRems()).some((t) => t._id === tagId);
        if (alreadyTagged) {
          await rem.removeTag(tagId);
          await plugin.app.toast('Removed #ignore.');
        } else {
          await rem.addTag(tagId);
          await plugin.app.toast('Tagged with #ignore.');
        }
        return;
      }

      // Multi-rem: decide one action for the whole batch. If every selected rem
      // is already tagged, remove from all; otherwise add to those that lack it
      // (so a mixed selection becomes uniformly tagged) — mirrors the Bulletize
      // toggle semantics.
      const taggedFlags = await Promise.all(
        rems.map(async (r) => (await r.getTagRems()).some((t) => t._id === tagId))
      );
      const allTagged = taggedFlags.every(Boolean);

      if (allTagged) {
        for (const r of rems) await r.removeTag(tagId);
        await plugin.app.toast(`Removed #ignore from ${rems.length} rems.`);
      } else {
        let added = 0;
        for (let i = 0; i < rems.length; i++) {
          if (!taggedFlags[i]) {
            await rems[i].addTag(tagId);
            added++;
          }
        }
        await plugin.app.toast(`Tagged ${added} rem${added === 1 ? '' : 's'} with #ignore.`);
      }
    },
  });

  plugin.app.registerCommand({
    id: 'toggle-text-to-speech',
    name: 'Toggle Text to Speech',
    description:
      "Add or remove RemNote's Text to Speech powerup on the card on screen in the queue, or on the selected/focused Rems in the editor (native /tts works only in the editor and has no shortcut).",
    keyboardShortcut: 'opt+shift+t',
    action: async () => {
      await toggleTextToSpeech(plugin);
    },
  });

  plugin.app.registerCommand({
    id: 'test-mobile-detection',
    name: '🧪 Test Mobile & Platform Detection',
    action: async () => {
      // Get all the detection info
      const os = await getOperatingSystem(plugin);
      const platform = await getPlatform(plugin);
      const isMobile = await isMobileDevice(plugin);
      const isWeb = await isWebPlatform(plugin);
      const shouldLight = await shouldUseLightMode(plugin);
      const effective = await getEffectivePerformanceMode(plugin);

      // Get settings
      const setting = await getPerformanceMode(plugin);
      const autoSwitchMobile = await getIESetting(plugin, alwaysUseLightModeOnMobileId);
      const autoSwitchWeb = await getIESetting(plugin, alwaysUseLightModeOnWebId);

      // Get friendly names
      const friendlyOS = getFriendlyOSName(os);
      const friendlyPlatform = getFriendlyPlatformName(platform);

      // Log detailed info to console
      console.log('╔═══════════════════════════════════════════════╗');
      console.log('║   Mobile & Platform Detection Test Results   ║');
      console.log('╠═══════════════════════════════════════════════╣');
      console.log('║   ENVIRONMENT DETECTION:                        ║');
      console.log(`║   Operating System: ${friendlyOS.padEnd(26)} ║`);
      console.log(`║   Platform: ${friendlyPlatform.padEnd(32)} ║`);
      console.log(`║   Is Mobile Device: ${(isMobile ? 'Yes' : 'No').padEnd(26)} ║`);
      console.log(`║   Is Web Browser: ${(isWeb ? 'Yes' : 'No').padEnd(28)} ║`);
      console.log('║                                               ║');
      console.log('║ SETTINGS:                                     ║');
      console.log(`║   Performance Mode Setting: ${setting.padEnd(18)} ║`);
      console.log(
        `║   Auto Light on Mobile: ${(autoSwitchMobile !== false ? 'Enabled' : 'Disabled').padEnd(
          22
        )} ║`
      );
      console.log(
        `║   Auto Light on Web: ${(autoSwitchWeb !== false ? 'Enabled' : 'Disabled').padEnd(
          25
        )} ║`
      );
      console.log('║                                               ║');
      console.log('║ RESULT:                                       ║');
      console.log(`║   Should Use Light Mode: ${(shouldLight ? 'YES' : 'NO').padEnd(21)} ║`);
      console.log(`║   Effective Mode: ${effective.padEnd(26)} ║`);
      console.log('╚═══════════════════════════════════════════════╝');
      // The mode is decided once per run (lib/mobileUtils resolveLightMode).
      const lightAfterReload = await computeShouldUseLightMode(plugin);
      if (lightAfterReload !== shouldLight) {
        console.log(`After a reload: ${lightAfterReload ? 'light' : 'full'} mode.`);
      }

      // Super Light Mode (lib/super_light.ts): this run's, and what a reload would give.
      const superLightNow = await getSuperLightStatus(plugin);
      const superLightNext = await computeSuperLightStatus(plugin);
      const shortSide = Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0);
      console.log(
        `Super Light Mode: ${describeSuperLightStatus(superLightNow)} ` +
          `(phone: ${superLightNow.phone ? 'yes' : 'no'}, screen short side ${shortSide}px, ` +
          `device choice: ${await getSuperLightDeviceOverride(plugin)})` +
          (superLightNext.active !== superLightNow.active
            ? ` After a reload: ${describeSuperLightStatus(superLightNext)}`
            : '')
      );

      // Show concise toast
      await plugin.app.toast(
        `${isWeb ? '🌐' : isMobile ? '📱' : '💻'} ${friendlyPlatform} on ${friendlyOS} → ` +
          `${superLightNow.active ? 'SUPER LIGHT' : effective.toUpperCase()} MODE` +
          ` (${superLightNow.phone ? 'phone' : 'not a phone'}, short side ${shortSide}px)`
      );

      // Optionally, trigger the full startup detection to see the startup toast
      console.log('\nRe-running startup detection...');
      await handleMobileDetectionOnStartup(plugin);
    },
  });

  // NEW: A robust command to open the priority popup that survives widget closure
  plugin.app.registerCommand({
    id: 'force-open-priority',
    name: 'Force Open Priority Popup',
    action: async () => {
      // Small safety delay to ensure previous UI operations (like closing parent selector) have settled
      await new Promise(resolve => setTimeout(resolve, 50));

      // Try reading remId from a custom session key if invoked programmatically
      let remId = await plugin.storage.getSession<string>('forceOpenPriorityTargetRemId');

      // Fallback: look for focused rem or queue card if no session key provided
      if (!remId) {
        const url = await plugin.window.getURL();
        if (url.includes('/flashcards')) {
          const card = await getQueueVisibleCard(plugin);
          if (card) {
            remId = card.remId;
          } else {
            remId = (await plugin.storage.getSession<string>(currentIncRemKey)) || undefined;
          }
        } else {
          const focusedRem = await plugin.focus.getFocusedRem();
          remId = focusedRem?._id;
        }
      }

      if (remId) {
        // Clear stale session storage to prevent race condition with widget context
        await plugin.storage.setSession('priorityPopupTargetRemId', undefined);
        await plugin.storage.setSession('forceOpenPriorityTargetRemId', undefined); // Clear the argument
        await plugin.widget.openPopup('priority_interval', {
          remId: remId,
        });
      } else {
        await plugin.app.toast('No Rem found to open priority popup for.');
      }
    },
  });

  // NEW: Quick Priority Shortcuts
  // Module-level counter to confirm how many times RemNote actually fires the command.
  // Open DevTools → Console and filter by '[QuickPriority]' to count invocations.
  let _quickPriorityCallCount = 0;

  plugin.app.registerCommand({
    id: 'quick-increase-priority',
    name: 'Quick Increase Priority Number (Less Important)',
    description: 'Increases the priority number by the step size (default 10), making it LESS important.',
    keyboardShortcut: 'ctrl+opt+up',
    action: async () => {
      console.log(`[QuickPriority] #${++_quickPriorityCallCount} increase fired at ${Date.now()}`);
      await handleQuickPriorityChange(plugin, 'increase');
    },
  });

  plugin.app.registerCommand({
    id: 'quick-decrease-priority',
    name: 'Quick Decrease Priority Number (More Important)',
    description: 'Decreases the priority number by the step size (default 10), making it MORE important.',
    keyboardShortcut: 'ctrl+opt+down',
    action: async () => {
      console.log(`[QuickPriority] #${++_quickPriorityCallCount} decrease fired at ${Date.now()}`);
      await handleQuickPriorityChange(plugin, 'decrease');
    },
  });

  // Open Repetition History command
  plugin.app.registerCommand({
    id: 'open-repetition-history',
    name: 'Open Repetition History',
    keyboardShortcut: 'ctrl+shift+h',
    quickCode: 'his',
    action: async () => {
      let remId: string | undefined;
      let cardId: string | undefined;
      const url = await plugin.window.getURL();
      const isQueue = url.includes('/flashcards');

      // Check if we are in the queue AND explicitly targeting the card
      if (isQueue) {
        const card = await plugin.queue.getCurrentCard();
        const sel = await plugin.editor.getSelection();
        const selType = sel?.type;

        // Use Selection-Aware targeting identical to setting priority
        let isTargetingQueueContext = false;

        if (!selType) {
          isTargetingQueueContext = true;
        } else if (card) {
          if (selType === SelectionType.Rem && sel && 'remIds' in sel && sel.remIds.includes(card.remId)) {
            isTargetingQueueContext = true;
          } else if (selType === SelectionType.Text && sel && 'remId' in sel && sel.remId === card.remId) {
            isTargetingQueueContext = true;
          }
        } else {
          const currentIncRemId = await plugin.storage.getSession<string>(currentIncRemKey);
          if (currentIncRemId) {
            if (selType === SelectionType.Rem && sel && 'remIds' in sel && sel.remIds.includes(currentIncRemId)) {
              isTargetingQueueContext = true;
            } else if (selType === SelectionType.Text && sel && 'remId' in sel && sel.remId === currentIncRemId) {
              isTargetingQueueContext = true;
            }
          }
        }

        if (isTargetingQueueContext) {
          if (card) {
            remId = card.remId;
            cardId = card._id;
          } else {
            remId = await plugin.storage.getSession<string>(currentIncRemKey) || undefined;
          }
        } else {
          // Explicitly focused on another editor element (like in Preview)
          if (selType === SelectionType.Rem && sel && 'remIds' in sel) {
            remId = (sel as any).remIds[0];
          } else if (selType === SelectionType.Text && sel && 'remId' in sel) {
            remId = (sel as any).remId;
          }
        }
      } else {
        // If not in the queue, get the focused Rem from the editor
        const focusedRem = await plugin.focus.getFocusedRem();
        remId = focusedRem?._id;
      }

      if (!remId) {
        await plugin.app.toast('Could not find a Rem.');
        return;
      }

      const rem = await plugin.rem.findOne(remId);
      if (!rem) {
        await plugin.app.toast('Could not find the Rem.');
        return;
      }

      const [hasIncrementalPowerup, hasDismissedPowerup, cards] = await Promise.all([
        rem.hasPowerup(powerupCode),
        rem.hasPowerup(dismissedPowerupCode),
        rem.getCards(),
      ]);
      const hasCards = (cards?.length ?? 0) > 0;

      // Routing, in the order the two histories matter to the user:
      //
      //   1. An ACTIVE Incremental Rem always opens its own history, cards or
      //      not. When it also has cards, that popup carries a "🃏 Cards
      //      History" button across — one popup at a time, but both reachable.
      //   2. Any rem with cards opens the flashcard history — the popup shows
      //      every card of the rem, and `cardId` (set only when the queue was
      //      showing one) just says which section to open first. Reaching here
      //      in the editor is new: this used to be a queue-only route, so the
      //      shortcut on an ordinary flashcard in the outline said "no
      //      repetition history" and showed nothing. A dismissed rem with cards
      //      lands here too — the card in front of you is what the shortcut is
      //      about, and that popup links back to the preserved history.
      //   3. A dismissed rem with no cards keeps its preserved history.
      //   4. Otherwise fall through to the aggregated view over descendants.
      //
      // Both single-rem popups cross-link, so a rem that qualifies for two of
      // these routes is never a dead end whichever one it takes.
      if (hasIncrementalPowerup) {
        await plugin.widget.openPopup('repetition_history', {
          remId: remId,
        });
        return;
      }

      if (hasCards) {
        await plugin.widget.openPopup('flashcard_repetition_history', {
          remId: remId,
          cardId: cardId,
        });
        return;
      }

      if (hasDismissedPowerup) {
        await plugin.widget.openPopup('repetition_history', {
          remId: remId,
        });
        return;
      }

      // If not directly incremental, check if it has any incremental descendants
      // We'll use a quick check on getDescendants. This might be heavy for huge trees, 
      // but necessary to know if we should show the aggregated view.
      // Optimization: We could check just one? `getDescendants` returns all.
      const descendants = await rem.getDescendants();
      const hasRelevantDescendant = await Promise.race([
        (async () => {
          for (const d of descendants) {
            if (await d.hasPowerup(powerupCode)) return true;
            if (await d.hasPowerup(dismissedPowerupCode)) return true;
          }
          return false;
        })()
      ]);

      if (hasRelevantDescendant) {
        // If it has relevant descendants, default to aggregated view
        await plugin.widget.openPopup('aggregated_repetition_history', {
          remId: remId,
        });
        return;
      }

      await plugin.app.toast('This Rem has no repetition history (no flashcards, not Incremental/Dismissed, and no such descendants).');
    },
  });

  // Open Study Dashboard Command
  plugin.app.registerCommand({
    id: 'open-study-dashboard',
    name: 'Open Study Dashboard',
    description:
      'Open the Study Dashboard: filterable summary of Incremental/Dismissed/Flashcard activity, with hierarchy.',
    quickCode: 'sdb',
    action: async () => {
      // Resolve a context rem (focused rem in editor, current card in queue).
      let remId: string | undefined;
      const url = await plugin.window.getURL();
      const isQueue = url.includes('/flashcards');
      if (isQueue) {
        const card = await plugin.queue.getCurrentCard();
        if (card?.remId) remId = card.remId;
        if (!remId) {
          const cur = await plugin.storage.getSession<string>(currentIncRemKey);
          if (cur) remId = cur;
        }
      } else {
        const focused = await plugin.focus.getFocusedRem();
        if (focused?._id) remId = focused._id;
      }
      await plugin.widget.openPopup('study_dashboard', remId ? { remId } : undefined);
    },
  });

  // Open Sorting Criteria Widget Command
  plugin.app.registerCommand({
    id: 'open-sorting-criteria',
    name: 'Open Sorting Criteria',
    description: 'Open the Sorting Criteria widget to adjust randomness and cards per rem.',
    quickCode: 'sort',
    action: async () => {
      await plugin.widget.openPopup('sorting_criteria');
    },
  });

  // Open Priority Shield Graph Command
  plugin.app.registerCommand({
    id: 'open-priority-shield',
    name: 'Open Priority Shield Graph',
    description: 'Open the Priority Shield Graph history.',
    quickCode: 'shi',
    action: async () => {
      let subQueueId: string | null = null;
      const url = await plugin.window.getURL();

      // Check if we are in the queue to get context
      if (url.includes('/flashcards')) {
        subQueueId = (await plugin.storage.getSession<string | null>(currentSubQueueIdKey)) ?? null;
      } else {
        // In editor, use focused rem
        const focusedRem = await plugin.focus.getFocusedRem();
        subQueueId = focusedRem?._id || null;
      }

      await plugin.widget.openPopup('priority_shield_graph', {
        subQueueId,
      });
    },
  });

  // Open Weighted Shield Popup Command
  plugin.app.registerCommand({
    id: 'open-weighted-shield',
    name: 'Open Weighted Shield Popup',
    description: 'Open the Weighted Shield breakdown popup.',
    quickCode: 'wsh',
    action: async () => {
      let subQueueId: string | null = null;
      const url = await plugin.window.getURL();
      const inQueue = url.includes('/flashcards');

      // Check if we are in the queue to get context
      if (inQueue) {
        subQueueId = (await plugin.storage.getSession<string | null>(currentSubQueueIdKey)) ?? null;
      } else {
        // In editor, use focused rem
        const focusedRem = await plugin.focus.getFocusedRem();
        subQueueId = focusedRem?._id || null;
      }

      // Pull the prioritized universes from the session cache and compute breakdowns
      // for the Priority Shield (IncRems + Cards) and for Cards. Respect the queue's seen-in-session lists
      // when present so this matches what the in-queue tooltip shows.
      const [allIncRems, allCardInfos, seenRemIds, seenCardIds, cachedScopeIds] = await Promise.all([
        plugin.storage.getSession<IncrementalRemType[]>(allIncrementalRemKey).then((v) => v ?? []),
        plugin.storage.getSession<CardPriorityInfo[]>(allCardPriorityInfoKey).then((v) => v ?? []),
        plugin.storage.getSession<string[]>(seenRemInSessionKey).then((v) => v ?? []),
        plugin.storage.getSession<string[]>(seenCardInSessionKey).then((v) => v ?? []),
        plugin.storage.getSession<string[] | null>(priorityCalcScopeRemIdsKey),
      ]);

      const seenRemSet = new Set(seenRemIds);
      const seenCardSet = new Set(seenCardIds);
      const incRemDuePredicate = (r: IncrementalRemType) =>
        Date.now() >= r.nextRepDate && !seenRemSet.has(r.remId);

      // Prefer the queue's precomputed scope (built once at QueueEnter) over a fresh
      // buildDocumentScope traversal — the latter is the slow part. Fall back to a
      // live build only when invoked outside the queue (focused-rem case).
      let docScope: Set<string> | null = null;
      if (subQueueId) {
        if (inQueue && cachedScopeIds && cachedScopeIds.length > 0) {
          docScope = new Set(cachedScopeIds);
        } else {
          docScope = await buildDocumentScope(plugin as any, subQueueId);
        }
      }

      const groups: { title: string; itemLabel: string; kb: any; doc: any; odds?: any }[] = [];

      const scope = docScope;
      // Per-CARD bucketing: one item per card, so the deciles, due counts and
      // the headline value are over cards (matching the Card Priority × Memory
      // Analytics tab) instead of over Rems-with-cards.
      const nowMs = Date.now();
      const perCardDuePredicate = (item: {
        remId: string;
        nextRepetitionTime?: number | null;
        paused?: boolean;
      }) =>
        isPerCardDue(item, nowMs) && !seenCardSet.has(item.remId);
      const allCardItems = expandCardInfosToCards(allCardInfos);
      const docCardItems = scope
        ? expandCardInfosToCards(allCardInfos.filter((c) => scope.has(c.remId)))
        : [];
      const docIncRems = scope ? allIncRems.filter((r) => scope.has(r.remId)) : [];

      // The Priority Shield's joint universe: IncRems and cards, one element each.
      const joint = (incRems: IncrementalRemType[], cards: typeof allCardItems) => [
        ...incRems.map((r) => ({ priority: r.priority, remId: r.remId, due: incRemDuePredicate(r) })),
        ...cards.map((c) => ({ priority: c.priority, remId: c.remId, due: perCardDuePredicate(c) })),
      ];
      const jointKb = joint(allIncRems, allCardItems);
      const jointDoc = scope ? joint(docIncRems, docCardItems) : [];
      const jointDue = (x: { due: boolean }) => x.due;

      if (jointKb.length > 0) {
        groups.push({
          title: 'Priority (IncRems + Cards)',
          itemLabel: 'Priority',
          kb: computeWeightedShieldBreakdown(jointKb, jointDue),
          doc: jointDoc.length > 0 ? computeWeightedShieldBreakdown(jointDoc, jointDue) : null,
          // The queue draws IncRems on their own, so the odds panel gets the
          // IncRem universe rather than the joint one.
          odds: allIncRems.length > 0
            ? {
                kind: 'incRem',
                kb: computeWeightedShieldBreakdown(allIncRems, incRemDuePredicate).sortedItems,
                doc: docIncRems.length > 0
                  ? computeWeightedShieldBreakdown(docIncRems, incRemDuePredicate).sortedItems
                  : undefined,
              }
            : undefined,
        });
      }

      if (allCardItems.length > 0) {
        groups.push({
          title: 'Cards',
          itemLabel: 'Cards',
          kb: computeWeightedShieldBreakdown(allCardItems, perCardDuePredicate),
          doc: docCardItems.length > 0
            ? computeWeightedShieldBreakdown(docCardItems, perCardDuePredicate)
            : null,
        });
      }

      // Use the wide variant only when there's something to put side-by-side
      // (both Priority and Cards). Otherwise the standard narrow popup
      // is enough and avoids a half-empty wide canvas.
      const popupId = groups.length >= 2 ? 'weighted_shield_popup_wide' : 'weighted_shield_popup';
      await plugin.widget.openPopup(popupId, {
        groups,
      });
    },
  });

  // Search & Browse: an Anki-Browser-like table over the AI helper's Search Engine
  // (components/SearchBrowseView.tsx, plans/implemented/SEARCH_ENGINE_PLAN.md phase 4).
  plugin.app.registerCommand({
    id: 'search-and-browse',
    name: 'Search & Browse',
    quickCode: 'sb',
    action: async () => {
      // A browser already open (perhaps collapsed to its bar) is asked to expand;
      // only when it doesn't answer is a new one opened.
      const openId = await plugin.storage.getSession<string>(searchBrowseFloatIdKey);
      if (openId) {
        const at = Date.now();
        await plugin.storage.setSession(searchBrowseRequestKey, { action: 'expand', at });
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 50));
          if ((await plugin.storage.getSession<number>(searchBrowseAckKey)) === at) return;
        }
      }
      const id = await plugin.window.openFloatingWidget(searchBrowseWidgetId, { top: 0, left: 0 }, undefined, false);
      await plugin.storage.setSession(searchBrowseFloatIdKey, id);
    },
  });

  // Dismiss Incremental Rem command (Ctrl+D)
  // In Queue: replicates the Dismiss button (card priority inheritance, review time, transfer to dismissed, remove powerup)
  // In Editor: dismisses the focused Incremental Rem (transfer history to dismissed, remove powerup)
  plugin.app.registerCommand({
    id: dismissIncRemCommandId,
    name: 'Dismiss Incremental Rem',
    keyboardShortcut: 'ctrl+d',
    quickCode: 'dis',
    action: async () => {
      const url = await plugin.window.getURL();
      const isQueue = url && url.includes('/flashcards');

      let rem;

      if (isQueue) {
        // Queue context: an explicit selection (previewer, sidebar, …) wins over
        // the queue item — see lib/queue_target.
        const target = await resolveQueueCommandTarget(plugin);
        const { remId } = target;

        if (!remId) {
          await plugin.app.toast('No Incremental Rem currently active in the queue or selected.');
          return;
        }

        rem = await plugin.rem.findOne(remId);
        if (!rem) {
          await plugin.app.toast('Could not find the Rem.');
          return;
        }

        const hasIncPowerup = await rem.hasPowerup(powerupCode);
        if (!hasIncPowerup) {
          await plugin.app.toast('This command only works with Incremental Rems, not regular flashcards.');
          return;
        }

        // Was the queue actually reviewing THIS rem as an IncRem when Ctrl+D was
        // pressed? Only then did a review happen that deserves a 'rep' entry.
        // Dismissing a rem opened in the previewer (or selected anywhere else)
        // during a flashcard turn is a pure lifecycle change, exactly like the
        // editor branch below.
        //
        // `incremReviewStartTimeKey` is stamped when the queue injects an IncRem
        // and is never cleared afterwards, so on any other turn it still points
        // at an earlier item; reading it there would fabricate a rep whose
        // duration was the time since some unrelated IncRem was shown.
        const isActiveIncRemTurn = target.isActiveIncRemTurn;
        const reviewTimeSeconds = isActiveIncRemTurn ? (await captureQueueReviewSeconds(plugin)) ?? 0 : 0;

        // Same as the Dismiss button: card priority, the move to Dismissed and
        // the powerup removal run in the tracker (lib/incremental_rem/review_jobs.ts).
        await enqueueReviewJob(plugin, {
          id: newReviewJobId(rem._id),
          kind: 'dismiss',
          remId: rem._id,
          rep: isActiveIncRemTurn ? { reviewTimeSeconds } : undefined,
          cardPriorityInheritance: true,
          confirmedAt: Date.now(),
        });

        // Only a real IncRem turn is advanced: on a flashcard turn the card on
        // screen is a different item that is still due, so dropping it would
        // silently eat a scheduled review.
        if (isActiveIncRemTurn) {
          // Like "Next", dismissing the queue card means we've left the rem —
          // restore the dashboard. Flag BEFORE advancing (consumed by the
          // persistent QueueLoadCard listener once the next card loads).
          await requestQueueDashboardRefocus(plugin, 'dismiss-command');
          await plugin.queue.removeCurrentCardFromQueue(true);
        } else {
          // No queue advance here, so nothing on screen changes — confirm which
          // rem was dismissed.
          const name = await safeRemTextToString(plugin, rem.text);
          const short = name.length > 40 ? name.slice(0, 40) + '…' : name;
          void plugin.app.toast(
            short ? `Incremental Rem dismissed: "${short}"` : 'Incremental Rem dismissed.'
          );
        }

      } else {
        // Editor context: dismiss focused Incremental Rem(s)
        // Supports both single-focus and multi-select (the latter via the
        // Omnibar-resilient selection helper).
        const selection = await getEffectiveSelection(plugin);
        const remsToDissmiss: PluginRem[] = [];

        if (selection?.type === SelectionType.Rem) {
          // Multi-select: gather all selected rems
          const selectedRems = (await plugin.rem.findMany(selection.remIds)) || [];
          for (const r of selectedRems) {
            if (await r.hasPowerup(powerupCode)) {
              remsToDissmiss.push(r);
            }
          }
        } else {
          // Single focus fallback
          const focusedRem = await plugin.focus.getFocusedRem();
          if (!focusedRem) {
            await plugin.app.toast('No Rem focused.');
            return;
          }
          const hasIncPowerup = await focusedRem.hasPowerup(powerupCode);
          if (!hasIncPowerup) {
            await plugin.app.toast('This Rem is not an Incremental Rem.');
            return;
          }
          remsToDissmiss.push(focusedRem);
        }

        if (remsToDissmiss.length === 0) {
          await plugin.app.toast('No Incremental Rems found in the selection.');
          return;
        }

        // No review is ending here, so no rep entry: the history moves to
        // Dismissed as it is. One job per rem, drained by the tracker with a
        // single cache write for the whole selection.
        const confirmedAt = Date.now();
        await enqueueReviewJobs(
          plugin,
          remsToDissmiss.map((r) => ({
            id: newReviewJobId(r._id),
            kind: 'dismiss' as const,
            remId: r._id,
            // Same anchor as every other Dismiss: the Incremental powerup takes
            // the priority with it, so the cardPriority tag must keep it.
            cardPriorityInheritance: true,
            confirmedAt,
          }))
        );

        const count = remsToDissmiss.length;
        void plugin.app.toast(
          count === 1
            ? 'Incremental Rem dismissed.'
            : `${count} Incremental Rems dismissed.`
        );
      }
    },
  });

  // Next item in the queue command (Cmd+Right on Mac, Ctrl+Right elsewhere)
  // Only works in the queue with an Incremental Rem active.
  // Replicates the Next button logic: PDF page history + handleNextRepetitionClick.
  plugin.app.registerCommand({
    id: nextInQueueCommandId,
    name: 'Next Item in Queue',
    keyboardShortcut: 'mod+right',
    quickCode: 'next',
    action: async () => {
      const url = await plugin.window.getURL();

      if (!url || !url.includes('/flashcards')) {
        await plugin.app.toast('This command only works in the queue.');
        return;
      }

      // Get current incremental rem
      const currentQueueItem = await plugin.queue.getCurrentCard();
      let remId = currentQueueItem?.remId;

      if (!remId) {
        remId = (await plugin.storage.getSession<string>(currentIncRemKey)) || undefined;
      }

      if (!remId) {
        await plugin.app.toast('No Incremental Rem currently active in the queue.');
        return;
      }

      const rem = await plugin.rem.findOne(remId);
      if (!rem) {
        await plugin.app.toast('Could not find the Rem.');
        return;
      }

      const hasIncPowerup = await rem.hasPowerup(powerupCode);
      if (!hasIncPowerup) {
        await plugin.app.toast('This command only works with Incremental Rems, not regular flashcards.');
        return;
      }

      // Same as the Next button: the writes (reading time, schedule, history)
      // run in the tracker and the queue advances at once.
      const remType = await plugin.storage.getSession<string | null>(currentIncrementalRemTypeKey);
      await queueNextRepetition(plugin, rem._id, { syncPdfPage: remType === 'pdf' });
    },
  });

  // ─── Copy Rem ID ─────────────────────────────────────────────────────────
  // For pointing an AI agent (MCP) or a debug tool at a Rem. Selected Rems are
  // copied at once (one ID per line). Otherwise the candidates are the queue
  // card or the focused Rem, its sources, and the PDF or web page open in the
  // focused pane (lib/copy_rem_id.ts: the focused Rem can be stale there); one
  // candidate is copied at once, several open a picker.
  plugin.app.registerCommand({
    id: 'copy-rem-id',
    name: 'Copy Rem ID',
    description:
      'Copies the ID of the focused Rem (or of each selected Rem, one per line) to the clipboard. On a Rem with sources, or with a PDF or web page open, lets you pick which one.',
    keyboardShortcut: 'ctrl+opt+i',
    quickCode: 'id',
    action: async () => {
      const { selection: sel, source } = await getEffectiveSelectionWithSource(plugin);
      if (sel?.type === SelectionType.Rem && sel.remIds?.length > 1) {
        await copyTextToClipboard(plugin, sel.remIds.join('\n'), `${sel.remIds.length} Rem IDs`);
        return;
      }

      const inQueue = (await plugin.window.getURL()).includes('/flashcards');
      let primaryId: string | undefined;
      let paneRemId: string | undefined;
      if (inQueue) {
        primaryId = (await plugin.queue.getCurrentCard())?.remId;
      } else {
        if (sel?.type === SelectionType.Rem && sel.remIds?.length === 1) primaryId = sel.remIds[0];
        else if (sel?.type === SelectionType.Text && sel.remId && source === 'live') primaryId = sel.remId;
        else primaryId = (await plugin.focus.getFocusedRem())?._id;
        paneRemId = (await plugin.window.getOpenPaneRemId(await plugin.window.getFocusedPaneId())) ?? undefined;
      }

      const { choices, preferred } = await collectRemIdChoices(
        plugin,
        primaryId,
        inQueue ? 'card' : 'focused',
        paneRemId
      );
      if (choices.length === 0) {
        await plugin.app.toast('No Rem focused or selected.');
      } else if (choices.length === 1) {
        await copyTextToClipboard(plugin, choices[0].remId, 'Rem ID');
      } else {
        await plugin.widget.openPopup(copyRemIdPopupWidgetId, { choices, preferred });
      }
    },
  });

  // ─── Copy / Paste Rem Sources ────────────────────────────────────────────
  // Designed for the PDF-split workflow: give multiple IncRems the same PDF
  // source so the page-range widget can assign each rem a different page range.
  //
  //   1. Focus the "template" rem (the one whose sources you want to replicate).
  //   2. Run "Copy Rem Sources" → source IDs are saved to session storage.
  //   3. Select one or more target rems.
  //   4. Run "Paste Rem Sources" → every selected rem receives all copied sources
  //      (already-present sources are silently skipped to keep it idempotent).

  const COPIED_SOURCES_KEY = 'copiedRemSourceIds';

  plugin.app.registerCommand({
    id: 'copy-rem-sources',
    name: 'Copy Rem Sources',
    description: 'Copies the sources of the focused Rem to the clipboard (session storage) for pasting onto other Rems.',
    keyboardShortcut: 'ctrl+shift+F1',
    quickCode: 'copy',
    action: async () => {
      const rem = await plugin.focus.getFocusedRem();
      if (!rem) {
        await plugin.app.toast('No Rem focused.');
        return;
      }

      const sources = await rem.getSources();
      if (!sources || sources.length === 0) {
        await plugin.app.toast('This Rem has no sources to copy.');
        return;
      }

      const sourceIds = sources.map(s => s._id);
      await plugin.storage.setSession(COPIED_SOURCES_KEY, sourceIds);

      // Register the focused rem in the known_pdf_rems_ index for each PDF source,
      // so the template rem itself is discoverable by the PDF Control Panel.
      for (const source of sources) {
        const isPdf = await source.hasPowerup(BuiltInPowerupCodes.UploadedFile);
        if (isPdf) {
          await registerRemsAsPdfKnown(plugin, source._id, [rem._id]);
        }
      }

      await plugin.app.toast(
        sources.length === 1
          ? '📋 1 source copied. Select target Rems and run "Paste Rem Sources".'
          : `📋 ${sources.length} sources copied. Select target Rems and run "Paste Rem Sources".`
      );
    },
  });

  plugin.app.registerCommand({
    id: 'paste-rem-sources',
    name: 'Paste Rem Sources',
    description: 'Adds the previously copied sources to all selected Rems (or the focused Rem). Skips sources already present.',
    keyboardShortcut: 'opt+shift+v',
    quickCode: 'paste',
    action: async () => {
      const copiedIds = await plugin.storage.getSession<string[]>(COPIED_SOURCES_KEY);
      if (!copiedIds || copiedIds.length === 0) {
        await plugin.app.toast('No sources copied yet. Run "Copy Rem Sources" first.');
        return;
      }

      // Resolve the copied source RemObjects once (shared across all targets)
      const copiedSources = (await plugin.rem.findMany(copiedIds)) || [];
      if (copiedSources.length === 0) {
        await plugin.app.toast('Could not resolve the copied sources. They may have been deleted.');
        return;
      }

      // Determine target rems: multi-select → all selected; otherwise → focused rem.
      // Uses the Omnibar-resilient selection helper so Cmd+/ invocations work too.
      const selection = await getEffectiveSelection(plugin);
      let targetRems: PluginRem[] = [];

      if (selection?.type === SelectionType.Rem && selection.remIds.length > 0) {
        targetRems = (await plugin.rem.findMany(selection.remIds)) || [];
      } else {
        const focused = await plugin.focus.getFocusedRem();
        if (!focused) {
          await plugin.app.toast('No Rem focused or selected.');
          return;
        }
        targetRems = [focused];
      }

      if (targetRems.length === 0) {
        await plugin.app.toast('Could not resolve target Rems.');
        return;
      }

      let totalAdded = 0;
      let totalSkipped = 0;

      for (const target of targetRems) {
        const existingSources = await target.getSources();
        const existingIds = new Set(existingSources.map(s => s._id));

        for (const source of copiedSources) {
          if (existingIds.has(source._id)) {
            totalSkipped++;
            continue;
          }
          await target.addSource(source);
          totalAdded++;

          // If the added source is a PDF, register this target rem in the
          // known_pdf_rems_ synced index so it appears in the PDF Control Panel
          // without needing a full incremental-rem-cache scan first.
          const isPdf = await source.hasPowerup(BuiltInPowerupCodes.UploadedFile);
          if (isPdf) {
            await registerRemsAsPdfKnown(plugin, source._id, [target._id]);
          }
        }
        await registerRemPagesIfTracked(plugin, target);
      }

      const remLabel = targetRems.length === 1 ? '1 Rem' : `${targetRems.length} Rems`;
      if (totalAdded === 0) {
        await plugin.app.toast(`✅ All sources already present on ${remLabel}.`);
      } else {
        const skippedNote = totalSkipped > 0 ? ` (${totalSkipped} already present, skipped)` : '';
        await plugin.app.toast(`✅ Added ${totalAdded} source(s) to ${remLabel}${skippedNote}.`);
      }
    },
  });

  plugin.app.registerCommand({
    id: 'text-case-converter',
    name: 'Text Case Converter',
    keyboardShortcut: 'shift+F3',
    quickCode: 'case',
    action: async () => {
      const richTextToPlain = (rt: any[] | undefined): string =>
        (rt || [])
          .map((e: any) => (typeof e === 'string' ? e : e?.text ?? ''))
          .join('');

      // Acronyms the user declared in Settings → Other; they join the built-in
      // list so Title Case can restore "gt" to "GT" after a lowercase pass.
      const extraAcronyms = parseAcronymList(await getIESetting(plugin, titleCaseAcronymsId));

      const applyNextCase = (richText: any[], fullText: string, next: 'lower' | 'title' | 'upper') =>
        next === 'title'
          ? transformTitleCase(richText, fullText, extraAcronyms)
          : transformCase(
              richText,
              next === 'upper' ? (s) => s.toUpperCase() : (s) => s.toLowerCase()
            );

      const selection = await getEffectiveSelection(plugin);

      // Multi-rem path: when one or more whole rems are selected in the outline,
      // transform each rem's text (and back text, for concept/descriptor rems).
      if (selection?.type === SelectionType.Rem && selection.remIds?.length) {
        const rems = (await plugin.rem.findMany(selection.remIds)) || [];
        if (rems.length === 0) {
          await plugin.app.toast('No rems found in selection.');
          return;
        }

        // Detect the current case from all text concatenated, so the cycle
        // (lower → title → upper → lower) advances consistently for the batch.
        const combined = rems
          .map((r) => `${richTextToPlain(r.text as any[])}\n${richTextToPlain(r.backText as any[])}`)
          .join('\n');
        const next = nextCase(detectCase(combined, extraAcronyms));

        for (const rem of rems) {
          const frontRT = (rem.text || []) as any[];
          if (frontRT.length > 0) {
            const frontFull = richTextToPlain(frontRT);
            await rem.setText(applyNextCase(frontRT, frontFull, next));
          }
          const backRT = (rem.backText || []) as any[];
          if (backRT.length > 0) {
            const backFull = richTextToPlain(backRT);
            await rem.setBackText(applyNextCase(backRT, backFull, next));
          }
        }
        return;
      }

      // Single-rem path: transform just the selected text range.
      const textSelection = await plugin.editor.getSelectedText();
      if (!textSelection?.richText?.length) {
        await plugin.app.toast('No text selected.');
        return;
      }

      const fullText = richTextToPlain(textSelection.richText);
      const next = nextCase(detectCase(fullText, extraAcronyms));
      const transformed = applyNextCase(textSelection.richText, fullText, next);

      await plugin.editor.delete();
      await plugin.editor.insertRichText(transformed);
      await plugin.editor.selectText({
        start: textSelection.range.start,
        end: textSelection.range.start + fullText.length,
      });
    },
  });

  // ─── Restructure Outline by Headings ──────────────────────────────────────
  //
  // Re-nests a flat or mis-pasted document so that paragraphs and lower-level
  // headings sit under their preceding higher-level heading.
  //   - Selection contains multiple rems → walk those rems + descendants.
  //   - Selection is a single rem (or just a focused rem with no range)
  //     → walk that rem's descendants; the rem itself stays as container root.
  // Opens a side-by-side preview popup before applying anything; the actual
  // reparenting + undo snapshot live in lib/outline_restructure.ts.
  plugin.app.registerCommand({
    id: 'restructure_outline_by_headings',
    name: 'Restructure Outline by Headings',
    quickCode: 'roh',
    action: async () => {
      // Resolves live editor selection if present, else the cached selection
      // from the EditorSelectionChanged tracker (lib/editor_selection.ts) —
      // necessary for Cmd+/ Omnibar invocations which blur the editor.
      const selection = await getEffectiveSelection(plugin);
      const focusedRem = selection ? undefined : await plugin.focus.getFocusedRem();

      let remIds: string[] | undefined;
      let textRemId: string | undefined;
      const resolvedFocusedRemId: string | undefined = focusedRem?._id;

      if (
        selection?.type === SelectionType.Rem &&
        selection.remIds?.length
      ) {
        remIds = selection.remIds;
      } else if (
        selection?.type === SelectionType.Text &&
        selection.remId
      ) {
        textRemId = selection.remId;
      }

      let scopeRootId: string | undefined;
      let inputRemIds: string[] = [];

      if (remIds && remIds.length > 0) {
        if (remIds.length === 1) {
          // Single rem selected in the outline → that rem is the container,
          // its children are the entry points for the walk.
          const root = await plugin.rem.findOne(remIds[0]);
          if (!root) {
            await plugin.app.toast('Selected rem not found.');
            return;
          }
          scopeRootId = root._id;
          const children = (await root.getChildrenRem()) || [];
          // Drop powerup-property bookkeeping rems (e.g. the auto "Size" child
          // on Header headings); they aren't content and must not be moved.
          const filtered: typeof children = [];
          for (const c of children) {
            if (!(await isMetaRem(c))) filtered.push(c);
          }
          inputRemIds = filtered.map((c) => c._id);
        } else {
          // Multi-rem selection → scope root is the common parent (we use the
          // first selected rem's parent as a proxy; users typically select
          // siblings). The selected rems themselves are the entry points.
          const first = await plugin.rem.findOne(remIds[0]);
          if (!first) {
            await plugin.app.toast('Selection invalid.');
            return;
          }
          scopeRootId = (first as any).parent as string;
          inputRemIds = remIds;
        }
      } else {
        // Text selection or no selection → fall back to focused rem as the
        // container root, walk its children.
        const rootId = textRemId ?? resolvedFocusedRemId;
        if (!rootId) {
          await plugin.app.toast('No rem selected or focused.');
          return;
        }
        const root = await plugin.rem.findOne(rootId);
        if (!root) {
          await plugin.app.toast('Rem not found.');
          return;
        }
        scopeRootId = root._id;
        const children = (await root.getChildrenRem()) || [];
        const filtered: typeof children = [];
        for (const c of children) {
          if (!(await isMetaRem(c))) filtered.push(c);
        }
        inputRemIds = filtered.map((c) => c._id);
      }

      if (!scopeRootId || inputRemIds.length === 0) {
        await plugin.app.toast(
          'Nothing to restructure (no descendants in scope).'
        );
        return;
      }

      await plugin.widget.openPopup('outline_restructure_preview', {
        scopeRootId,
        inputRemIds,
      });
    },
  });

  // Reverts the most recent Restructure Outline by Headings operation in this
  // session. Same action as the Undo button on the sidebar widget.
  plugin.app.registerCommand({
    id: 'revert_last_outline_restructure',
    name: 'Revert Last Outline Restructure',
    quickCode: 'rolr',
    action: async () => {
      const snapshot = await plugin.storage.getSession<OutlineSnapshot>(
        OUTLINE_SNAPSHOT_KEY
      );
      if (!snapshot) {
        await plugin.app.toast('No recent outline restructure to revert.');
        return;
      }
      try {
        await revertSnapshot(plugin, snapshot);
        await plugin.storage.setSession(OUTLINE_SNAPSHOT_KEY, undefined);
        await plugin.app.toast('Outline restructure reverted.');
      } catch (e) {
        console.error('[outline-restructure] revert failed:', e);
        await plugin.app.toast(`Revert failed: ${(e as any)?.message ?? e}`);
      }
    },
  });

  // ─── Heading Levels: shared selection resolution ──────────────────────────
  //
  // Returns the rem ids the heading commands should act on. Whole-rem selection
  // → those rems; text selection → the single rem; otherwise the focused rem.
  // Uses getEffectiveSelection so Cmd+/ Omnibar invocations keep their selection
  // (see lib/editor_selection.ts).
  const resolveHeadingTargets = async (): Promise<string[]> => {
    const selection = await getEffectiveSelection(plugin);
    if (selection?.type === SelectionType.Rem && selection.remIds?.length) {
      return selection.remIds;
    }
    if (selection?.type === SelectionType.Text && selection.remId) {
      return [selection.remId];
    }
    const focused = await plugin.focus.getFocusedRem();
    return focused?._id ? [focused._id] : [];
  };

  // ─── Apply Heading Levels by Hierarchy (Table of Contents) ────────────────
  //
  // Maps the selected outline's tree depth onto a heading-level range (e.g.
  // H1–H3): the topmost selected rems get the start level and each level deeper
  // adds one, clamped at the end level; rems deeper than the range are left
  // unchanged. Opens a Before | After preview (with Top/Deepest level pickers)
  // before applying; the change is undoable from the sidebar banner.
  plugin.app.registerCommand({
    id: 'apply-toc-headings',
    name: 'Apply Heading Levels by Hierarchy (Table of Contents)',
    quickCode: 'htoc',
    action: async () => {
      const remIds = await resolveHeadingTargets();
      if (remIds.length === 0) {
        await plugin.app.toast('No rem selected or focused.');
        return;
      }
      // scopeRootId is used only for the undo banner's label. The parent of the
      // first target (the container) reads best; fall back to the rem itself.
      const first = await plugin.rem.findOne(remIds[0]);
      const parent = await first?.getParentRem();
      const scopeRootId = parent?._id ?? remIds[0];

      await plugin.widget.openPopup('heading_assign_preview', {
        mode: 'toc',
        scopeRootId,
        inputRemIds: remIds,
      });
    },
  });

  // ─── Demote / Promote Heading Level (one step) ────────────────────────────
  //
  // Shift the SELECTED rems' existing headings by one level (descendants are not
  // touched). Demote = deeper / bigger H number (H2→H3); Promote = shallower /
  // smaller (H2→H1). Both open the same preview and are undoable.
  const openShiftPreview = async (delta: number) => {
    const remIds = await resolveHeadingTargets();
    if (remIds.length === 0) {
      await plugin.app.toast('No rem selected or focused.');
      return;
    }
    await plugin.widget.openPopup('heading_assign_preview', {
      mode: 'shift',
      remIds,
      delta,
    });
  };

  plugin.app.registerCommand({
    id: 'demote-heading-level',
    name: 'Demote Heading Level (one level deeper)',
    quickCode: 'hdmt',
    action: async () => openShiftPreview(1),
  });

  plugin.app.registerCommand({
    id: 'promote-heading-level',
    name: 'Promote Heading Level (one level shallower)',
    quickCode: 'hpmt',
    action: async () => openShiftPreview(-1),
  });

  // Reverts the most recent heading-level change (ToC or shift) in this session.
  // Same action as the Undo button on the sidebar banner.
  plugin.app.registerCommand({
    id: 'revert-last-heading-assign',
    name: 'Revert Last Heading Level Change',
    quickCode: 'rlh',
    action: async () => {
      const snapshot = await plugin.storage.getSession<HeadingSnapshot>(
        HEADING_SNAPSHOT_KEY
      );
      if (!snapshot) {
        await plugin.app.toast('No recent heading-level change to revert.');
        return;
      }
      try {
        await revertHeadingSnapshot(plugin, snapshot);
        await plugin.storage.setSession(HEADING_SNAPSHOT_KEY, undefined);
        await plugin.app.toast('Heading levels reverted.');
      } catch (e) {
        console.error('[heading-assign] revert failed:', e);
        await plugin.app.toast(`Revert failed: ${(e as any)?.message ?? e}`);
      }
    },
  });

  // ─── Set Next Heading Level ───────────────────────────────────────────────
  //
  // Styles the selected rem(s) as one heading level deeper than their parent.
  //   - Parent is a heading Hn → set the rem to H(n+1) (clamped at H6).
  //   - Parent is NOT a heading but the grandparent is Hn → confirm, then set
  //     the parent to H(n+1) and the rem to H(n+2). (E.g. grandparent H2 →
  //     parent H3, selected rem H4.)
  //   - Neither parent nor grandparent is a heading → nothing to do.
  // Supports multi-rem outline selections (and Cmd+/ Omnibar invocation) via
  // getEffectiveSelection, mirroring "Restructure Outline by Headings".
  plugin.app.registerCommand({
    id: 'set-next-heading-level',
    name: 'Set Next Heading Level',
    quickCode: 'hn',
    action: async () => {
      const selection = await getEffectiveSelection(plugin);
      const focusedRem = selection ? undefined : await plugin.focus.getFocusedRem();

      // Resolve the set of target rems from the selection (whole-rem or text)
      // or, failing that, the focused rem.
      let targetIds: string[] = [];
      if (selection?.type === SelectionType.Rem && selection.remIds?.length) {
        targetIds = selection.remIds;
      } else if (selection?.type === SelectionType.Text && selection.remId) {
        targetIds = [selection.remId];
      } else if (focusedRem?._id) {
        targetIds = [focusedRem._id];
      }

      if (targetIds.length === 0) {
        await plugin.app.toast('No rem selected or focused.');
        return;
      }

      const clamp = (n: number): HeadingLevel => Math.min(n, 6) as HeadingLevel;

      type DirectAction = { rem: PluginRem; level: HeadingLevel };
      type FallbackAction = {
        rem: PluginRem;
        parent: PluginRem;
        parentLevel: HeadingLevel;
        remLevel: HeadingLevel;
      };

      const direct: DirectAction[] = [];
      const fallback: FallbackAction[] = [];
      let skipped = 0;

      for (const id of targetIds) {
        const rem = await plugin.rem.findOne(id);
        if (!rem) {
          skipped++;
          continue;
        }
        const parent = await rem.getParentRem();
        if (!parent) {
          // Top-level rem — no ancestor heading to derive a level from.
          skipped++;
          continue;
        }
        const parentLevel = await getHeadingLevel(parent);
        if (parentLevel) {
          direct.push({ rem, level: clamp(parentLevel + 1) });
          continue;
        }
        // Parent isn't a heading — look one level up at the grandparent.
        const grandparent = await parent.getParentRem();
        const grandparentLevel = grandparent ? await getHeadingLevel(grandparent) : null;
        if (grandparentLevel) {
          fallback.push({
            rem,
            parent,
            parentLevel: clamp(grandparentLevel + 1),
            remLevel: clamp(grandparentLevel + 2),
          });
        } else {
          skipped++;
        }
      }

      if (direct.length === 0 && fallback.length === 0) {
        await plugin.app.toast(
          'No heading found on the parent or grandparent of the selected rem(s).'
        );
        return;
      }

      // Apply the straightforward cases first (parent is already a heading).
      for (const { rem, level } of direct) {
        await applyHeadingLevel(rem, level);
      }

      // Grandparent-fallback cases mutate the parent too, so ask first. A single
      // confirmation covers the whole batch; dedupe parents that several
      // selected siblings share so each parent is styled only once.
      let fallbackApplied = 0;
      if (fallback.length > 0) {
        const sample = fallback[0];
        const confirmed = window.confirm(
          `The parent of ${fallback.length === 1 ? 'the selected rem' : `${fallback.length} selected rem(s)`} ` +
          `is not a heading, but the grandparent is.\n\n` +
          `Click "OK" to apply headings to BOTH the parent and the selected rem ` +
          `(e.g. parent → H${sample.parentLevel}, selected rem → H${sample.remLevel}), ` +
          `or "Cancel" to leave them unchanged.`
        );
        if (confirmed) {
          const styledParents = new Set<string>();
          for (const { rem, parent, parentLevel, remLevel } of fallback) {
            if (!styledParents.has(parent._id)) {
              await applyHeadingLevel(parent, parentLevel);
              styledParents.add(parent._id);
            }
            await applyHeadingLevel(rem, remLevel);
            fallbackApplied++;
          }
        }
      }

      const styledCount = direct.length + fallbackApplied;
      if (styledCount === 0) {
        // Only fallback cases existed and the user cancelled.
        return;
      }
      const parts = [`Set heading on ${styledCount} rem(s).`];
      if (skipped > 0) parts.push(`${skipped} skipped (no ancestor heading).`);
      await plugin.app.toast(parts.join(' '));
    },
  });

  const masteryDrillEnabled = await getIESetting(plugin, enableMasteryDrillId);
  if (masteryDrillEnabled) {
    // Follows "Where the Drill Runs"; the two below force either one.
    plugin.app.registerCommand({
      id: 'open_mastery_drill',
      name: 'Mastery Drill: deliberately practice poorly rated cards',
      quickCode: 'dri',
      action: async () => {
        await openMasteryDrill(plugin);
      },
    });

    plugin.app.registerCommand({
      id: 'open_mastery_drill_popup',
      name: 'Mastery Drill (popup)',
      description: 'Start the Mastery Drill in its popup with an embedded queue, whatever the setting says.',
      action: async () => {
        await openMasteryDrill(plugin, 'popup');
      },
    });

    plugin.app.registerCommand({
      id: 'open_mastery_drill_native',
      name: 'Mastery Drill (regular queue)',
      description:
        "Start the Mastery Drill in RemNote's own queue, with every plugin widget, whatever the setting says.",
      action: async () => {
        await openMasteryDrill(plugin, 'native');
      },
    });

    plugin.app.registerCommand({
      id: 'debug_audit_mastery_drill',
      name: 'Debug: Audit Mastery Drill Inconsistencies',
      action: async () => {
        type DrillItem = string | { cardId: string; kbId?: string; addedAt?: number };
        const allDrillIds = ((await plugin.storage.getSynced('finalDrillIds')) as DrillItem[]) || [];

        const currentKb = await plugin.kb.getCurrentKnowledgeBaseData();
        const isPrimary = await plugin.kb.isPrimaryKnowledgeBase();
        const currentKbId = currentKb?._id;

        const finalDrillIds = allDrillIds.filter(item =>
          typeof item === 'string' ? isPrimary : item.kbId === currentKbId
        );
        const skippedOtherKb = allDrillIds.length - finalDrillIds.length;

        if (finalDrillIds.length === 0) {
          await plugin.app.toast(
            skippedOtherKb > 0
              ? `No drill items for this KB (${skippedOtherKb} belong to other KBs).`
              : 'Mastery Drill queue is empty.'
          );
          return;
        }

        const scoreName = (score: number): string => {
          const map: Record<number, string> = {
            0: 'AGAIN',
            0.01: 'TOO_EARLY',
            0.5: 'HARD',
            1: 'GOOD',
            1.5: 'EASY',
            2: 'VIEWED_AS_LEECH',
            3: 'RESET',
            4: 'MANUAL_DATE',
            5: 'MANUAL_EASE',
          };
          return map[score] ?? `UNKNOWN(${score})`;
        };

        const inconsistencies: string[] = [];
        let inconsistencyCount = 0;

        for (const item of finalDrillIds) {
          const cardId = typeof item === 'string' ? item : item.cardId;
          const addedAt = typeof item === 'object' && item.addedAt
            ? new Date(item.addedAt).toISOString()
            : 'unknown';

          const card = await plugin.card.findOne(cardId);
          if (!card) {
            inconsistencies.push(`[MISSING_CARD] cardId=${cardId} addedAt=${addedAt}`);
            inconsistencyCount++;
            continue;
          }

          const history = card.repetitionHistory ?? [];
          const meaningful = history.filter(r => r.score !== QueueInteractionScore.TOO_EARLY);

          if (meaningful.length === 0) {
            inconsistencies.push(
              `[NO_HISTORY] cardId=${cardId} remId=${card.remId} — ${history.length === 0 ? 'no reps at all' : 'only TOO_EARLY reps'} (addedAt=${addedAt})`
            );
            inconsistencyCount++;
            continue;
          }

          const last = meaningful[meaningful.length - 1];
          const isExpected =
            last.score === QueueInteractionScore.AGAIN ||
            last.score === QueueInteractionScore.HARD;

          if (!isExpected) {
            const cramFlag = last.isCram ? ' [CRAM]' : '';
            const everHard = meaningful.some(r => r.score === QueueInteractionScore.HARD);
            const everAgain = meaningful.some(r => r.score === QueueInteractionScore.AGAIN);
            const poorRatings = [everAgain ? 'AGAIN' : null, everHard ? 'HARD' : null].filter(Boolean).join('/');
            const everPoorFlag = poorRatings ? ` everPoor=${poorRatings}` : ' everPoor=NEVER';
            inconsistencies.push(
              `[UNEXPECTED_SCORE] cardId=${cardId} remId=${card.remId} — last=${scoreName(last.score)}${cramFlag} ratedAt=${new Date(last.date).toISOString()} addedAt=${addedAt}${everPoorFlag}`
            );
            inconsistencyCount++;
            history.forEach((rep, i) => {
              const cram = rep.isCram ? ' [CRAM]' : '';
              const scheduled = rep.scheduled ? ` scheduled=${new Date(rep.scheduled).toISOString()}` : '';
              inconsistencies.push(
                `      [${i + 1}/${history.length}] ${new Date(rep.date).toISOString()} ${scoreName(rep.score)}${cram}${scheduled}`
              );
            });
          }
        }

        const scopeLabel = `KB=${isPrimary ? 'primary' : currentKbId} (${skippedOtherKb} items skipped from other KBs)`;
        if (inconsistencyCount === 0) {
          console.log(`[MasteryDrillAudit] ${scopeLabel} — all ${finalDrillIds.length} cards OK (last rating is AGAIN or HARD).`);
          await plugin.app.toast(`All ${finalDrillIds.length} drill cards OK.`);
        } else {
          console.log(`[MasteryDrillAudit] ${scopeLabel} — ${inconsistencyCount} inconsistencies out of ${finalDrillIds.length} cards:`);
          for (const msg of inconsistencies) {
            console.log('  ' + msg);
          }
          await plugin.app.toast(`Found ${inconsistencyCount} inconsistent drill cards — check console.`);
        }
      },
    });

    plugin.app.registerCommand({
      id: 'cleanup_mastery_drill',
      name: 'Mastery Drill: Remove cards whose last rating was Good or Easy',
      action: async () => {
        type DrillItem = string | { cardId: string; kbId?: string; addedAt?: number };
        const allDrillIds = ((await plugin.storage.getSynced('finalDrillIds')) as DrillItem[]) || [];

        const currentKb = await plugin.kb.getCurrentKnowledgeBaseData();
        const isPrimary = await plugin.kb.isPrimaryKnowledgeBase();
        const currentKbId = currentKb?._id;
        const getCardId = (item: DrillItem) => typeof item === 'string' ? item : item.cardId;
        const isInCurrentKb = (item: DrillItem) =>
          typeof item === 'string' ? isPrimary : item.kbId === currentKbId;

        const toRemoveIds = new Set<string>();
        let missingCount = 0;
        let noHistoryCount = 0;

        for (const item of allDrillIds) {
          if (!isInCurrentKb(item)) continue;
          const cardId = getCardId(item);
          const card = await plugin.card.findOne(cardId);
          if (!card) {
            toRemoveIds.add(cardId);
            missingCount++;
            continue;
          }
          const history = card.repetitionHistory ?? [];
          const meaningful = history.filter(r => r.score !== QueueInteractionScore.TOO_EARLY);
          if (meaningful.length === 0) {
            toRemoveIds.add(cardId);
            noHistoryCount++;
            continue;
          }
          const last = meaningful[meaningful.length - 1];
          const isExpected =
            last.score === QueueInteractionScore.AGAIN ||
            last.score === QueueInteractionScore.HARD;
          if (!isExpected) {
            toRemoveIds.add(cardId);
          }
        }

        if (toRemoveIds.size === 0) {
          await plugin.app.toast('No cards to remove — the drill is already clean for this KB.');
          return;
        }

        const kept = allDrillIds.filter(item => {
          if (!isInCurrentKb(item)) return true;
          return !toRemoveIds.has(getCardId(item));
        });
        await plugin.storage.setSynced('finalDrillIds', kept);

        const unexpectedCount = toRemoveIds.size - missingCount - noHistoryCount;
        console.log(
          `[MasteryDrillCleanup] Removed ${toRemoveIds.size} cards from current KB ` +
          `(missing=${missingCount}, noHistory=${noHistoryCount}, lastRatingWasGoodOrEasy=${unexpectedCount}). ` +
          `${kept.length} items remain in finalDrillIds (across all KBs).`
        );
        await plugin.app.toast(`Removed ${toRemoveIds.size} cards from drill.`);
      },
    });
  }

  plugin.app.registerCommand({
    id: 'debug_clear_flashcard_history',
    name: 'Debug: Clear Flashcard History (Fix Sync Error)',
    action: async () => {
      // Clears this KB's shard and the pre-shard global key, which may still hold
      // entries this KB could not claim during migration.
      const kbId = (await plugin.kb.getCurrentKnowledgeBaseData())?._id;
      await clearHistoryShard(plugin, flashcardHistorySpec, kbId);
      await plugin.storage.setSynced(flashcardHistorySpec.legacyKey, []);
      await plugin.app.toast('Flashcard History cleared for this knowledge base!');
    },
  });

  plugin.app.registerCommand({
    id: 'ie_open_settings',
    name: 'Incremental RemNote: Settings',
    description: 'Open the Incremental RemNote settings popup',
    quickCode: 'is',
    action: async () => {
      await plugin.widget.openPopup('ie_settings');
    },
  });

  // The hub's ✕ only lasts the session, so this is for getting it back sooner
  // than the next start.
  plugin.app.registerCommand({
    id: showPluginHubCommandId,
    name: 'Show Incremental RemNote Panel',
    description: 'Bring back the Incremental RemNote panel in the sidebar after closing it',
    action: async () => {
      await plugin.storage.setSession(pluginHubHiddenKey, false);
      await plugin.app.toast('Plugin panel restored.');
    },
  });

  // Diagnostic for "what does this Rem actually carry?".
  //
  // Written to settle whether Extra Card Detail was the right marker for the
  // empty-ECD cleanup, and kept because the question recurs: built-in powerup
  // membership is NOT enumerable in RemNote (see lib/synced_key_audit.ts and
  // lib/priority_bands.ts), so `taggedRem()` on a built-in reports a fraction of
  // its real membership — three Rems on a knowledge base holding thousands.
  // Asking a Rem directly is the only reliable answer, and this prints it.
  //
  // Focus the FLASHCARD (the parent), not the blank row — the blanks are hard to
  // click, and this walks the children for you.
  plugin.app.registerCommand({
    id: 'debug-probe-ecd',
    name: 'Debug: Probe Extra Card Detail',
    description:
      'Dumps what the focused Rem and each of its children actually carry — every built-in powerup that reports true, plus tags, type and text. Results go to the developer console.',
    quickCode: 'dpecd',
    action: async () => {
      const focused = await plugin.focus.getFocusedRem();
      if (!focused) {
        await plugin.app.toast('Focus a Rem first (the flashcard, not the blank row).');
        return;
      }

      // Ask every built-in code rather than only ExtraCardDetail: if these Rems
      // are marked by something else entirely, that is what needs to be seen.
      const codes = Object.entries(BuiltInPowerupCodes) as [string, string][];

      const probe = async (rem: PluginRem, label: string) => {
        const powerups: string[] = [];
        for (const [name, code] of codes) {
          try {
            if (await rem.hasPowerup(code)) powerups.push(`${name}(${code})`);
          } catch {
            /* a code this build does not know — not interesting */
          }
        }
        let tags: string[] = [];
        try {
          tags = (await rem.getTagRems()).map((t) => t._id);
        } catch (e) {
          tags = [`<getTagRems threw: ${e}>`];
        }
        console.log(`[ProbeECD] ${label}`, {
          id: rem._id,
          text: rem.text,
          textIsEmpty: !rem.text || rem.text.length === 0,
          backText: rem.backText,
          // getChildrenRem, not the lazy `children` field, which is empty for
          // Rems whose document has not been loaded (priority_review_document/children.ts).
          childCount: ((await rem.getChildrenRem().catch(() => [])) || []).length,
          type: rem.type,
          powerupsReportingTrue: powerups,
          tagRemIds: tags,
        });
      };

      console.log('[ProbeECD] ==================== START ====================');
      await probe(focused, 'FOCUSED');
      const children = await focused.getChildrenRem();
      for (let i = 0; i < children.length; i++) {
        await probe(children[i], `CHILD ${i}`);
      }
      console.log('[ProbeECD] ===================== END =====================');

      await plugin.app.toast(
        `Probed ${children.length + 1} Rems — open the developer console to read the result.`
      );
    },
  });

  // Imported images keep the size they arrived with, which the queue's image
  // canvas can show as a zoomed crop, and a size chosen in the editor is not
  // always the one wanted in the queue. Each press moves the images of the target
  // Rem and three levels below it one step along Fit, Large, Medium, Small and
  // back to Original; lib/image_size_session.ts asks first when that would change
  // sizes the user chose, or more images than the Ask Above setting.
  plugin.app.registerCommand({
    id: 'cycle-image-size',
    name: 'Cycle Image Size (Fit / Large / Medium / Small / Original)',
    description:
      'Sizes the images of the focused Rem (or the current card) and three levels below it. Press again to move to the next size; Original puts back the sizes they had. Asks first before changing images you have sized.',
    keyboardShortcut: 'opt+shift+g',
    quickCode: 'cis',
    action: () => pressCycleImageSize(plugin),
  });

}
