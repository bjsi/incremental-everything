// First: times every RemNote call and keeps recent log lines for stall reports.
import { startStallMonitor } from '../lib/stall_diagnostics';
import { declareIndexPlugin, ReactRNPlugin } from '@remnote/plugin-sdk';
import { registerStartupShieldCoolingScan } from '../lib/priority_review_document/shield_cooling_scan';
import '../style.css';
import '../App.css';
import { allCardPriorityInfoKey } from '../lib/consts';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { handleMobileDetectionOnStartup, resolveLightMode } from '../lib/mobileUtils';
import { refreshSourceUrlIndexIfDue } from '../lib/duplicate_source';
import { startCompanionListener } from '../lib/companion';
import { loadCardPriorityCache } from '../lib/card_priority/cache';
import { writeCardPriorityCache } from '../lib/card_priority/persistence';
import { checkFlashcardPrioritisationOptOut } from '../lib/card_priority/opt_out';
import { checkCardPriorityHiddenSlotMigration } from '../lib/card_priority/hidden_slot_migration';
import { isVisiblePrioritySlotRetired } from '../lib/card_priority/slot_access';
import { registerEventListeners } from '../register/events';
import { refreshTagSubtreeCSS } from '../lib/tag_subtree_css';
import { registerPluginPowerups } from '../register/powerups';
import { registerPluginSettings } from '../register/settings';
import { registerWidgets } from '../register/widgets';
import { registerMenus } from '../register/menus';
import { registerCommands } from '../register/commands';
import { registerMediaBridgeCommands } from '../register/media_bridge_commands';
import { registerCorpusCommands } from '../register/corpus_commands';
import { registerCorpusFigurePinCSS, ensureFigureImagesRems, registerFigureImagesLine } from '../lib/corpus/figure_links';
import { registerCallbacks, resetSessionItemCounter } from '../register/callbacks';
import { registerPrefetchTrackers } from '../lib/queue_prefetch';
import {
  registerCoreQueueDisplayPowerups,
  registerHideInQueueLegacyPowerups,
} from '../register/queue_display_powerups';
import {
  registerCoreQueueDisplayCommands,
  registerHideInQueueLegacyCommands,
} from '../register/queue_display_commands';
import { registerMcScissors } from '../lib/mc_scissors';
import { registerTrueFalseClusterTracker, registerTrueFalseCommands, registerTrueFalsePowerups } from '../register/true_false';
import { autoRefreshPriorityQueueId, enableHideInQueueIntegrationId, enableFlashcardPrioritisationId, pdfHighlightBordersReloadKey, priorityBandColorsReloadKey, priorityColorScaleKey, cardInfoBarHeightKey, clusterExtraDetailNeededKey, clusterExtraDetailOverrideKey, editorReviewTimerHeightsKey } from '../lib/consts';
import { registerCardInfoBarDockCss } from '../lib/card_info_bar_dock';
import { clusterExtraDetailOnDemand, registerClusterExtraDetailCss } from '../lib/cluster_extra_detail';
import { registerEditorReviewTimerHeadersCss } from '../lib/editor_review_timer_sticky';
import { refreshKbPriorityQueueAtStartup } from '../lib/priority_review_document/queue_doc';
import { bandVerboseLogsEnabled } from '../lib/priority_bands';
import { registerIncrementalRemTracker } from '../register/tracker';
import { registerNoticeHost } from '../lib/notice';
import { registerAudioPlaylist } from '../lib/audio_playlist';
import { registerExtractEditorHost } from '../lib/extract_editor';
import { registerLogosBridge } from '../lib/bridge/logos_bridge';
import { registerMediaBridge } from '../lib/bridge/media_bridge';
import { registerExternalPriorityBridge } from '../lib/bridge/external_priority_bridge';
import { registerExternalCardVideoBridge } from '../lib/bridge/external_card_video_bridge';
import { registerExternalMediaBridge } from '../lib/bridge/external_media_bridge';
import { registerExternalSessionBridge } from '../lib/bridge/external_session_bridge';
import { registerWindowSourcesPresence } from '../lib/window_sources';
import { registerOpenInWindowListener } from '../lib/open_in_window';
import { registerSendToWindowWatcher } from '../lib/send_to_window';
import { registerFollowQueueSources, startFollowingQueueSources } from '../lib/follow_queue_sources';
import { registerVideoReviewBar } from '../lib/video_review_bar';
import { registerImageSizeSession } from '../lib/image_size_session';
import { registerEditorReviewRecovery } from '../lib/editor_review_recovery';
import { cleanupOrphanedReviewGraphs } from '../lib/priority_review_document/cleanup';
import { migrateAuthoritativeAggregatesToShards } from '../lib/authoritative_aggregates';
import { registerJumpToRemHelper } from '../register/window';
import { refreshPriorityColorScale, restorePriorityColorScale } from '../lib/priority_color_scale';
import { registerPluginHidingCSS, registerPdfHighlightCSS, registerClozeExtractCSS, registerTagBadgeCSS, registerAiNoteCSS, registerIgnoreTagCSS, registerHighlightBandBadgeCSS, registerTableBandBadgeCSS, registerHasImageCSS, registerPinReferenceCSS } from '../lib/ui_helpers';
import { getIESetting } from '../lib/settings';
import { StartupTaskBoard, waitForSessionFlag } from '../lib/startup_status';
import { migrateIESettingsIfNeeded, settingIdsNeedingRegistration } from '../lib/settings_migration';
import { resolveSuperLightMode } from '../lib/super_light';
import { clearPersistedIncRemStore } from '../lib/incremental_rem/persistence';

async function onActivate(plugin: ReactRNPlugin) {
  //Debug
  console.log('🚀 INCREMENTAL EVERYTHING onActivate CALLED');
  console.log('Plugin type:', typeof plugin);
  console.log('Plugin methods:', Object.keys(plugin));
  console.log('Plugin.app methods:', Object.keys(plugin.app));
  console.log('Plugin.storage methods:', Object.keys(plugin.storage));

  // Decided first: Super Light Mode (lib/super_light.ts) settles what gets
  // registered below. `superLight` false leaves this function exactly as it was.
  const superLight = (await resolveSuperLightMode(plugin)).active;

  // A timer and a bridge probe every few seconds, for stall reports nobody reads on a phone.
  if (!superLight) startStallMonitor(plugin);
  (window as any).__plugin = plugin;
  registerJumpToRemHelper(plugin);

  // Records the background startup work as it settles, for the hub's ▶ pulse.
  const startup = new StartupTaskBoard(plugin);


  // Read BEFORE the powerups are registered: on a knowledge base whose card
  // priorities have been verified out of the deprecated visible `priority` slot,
  // that slot is not registered at all — which is the only thing that removes the
  // leftover "Priority — Empty" row, since the row comes from the slot definition
  // and survives its values being deleted. Same shape as the settings
  // registration, which is likewise handed only what this KB still needs.
  // Defaults to registering if the record cannot be read.
  await registerPluginPowerups(plugin, {
    retireVisiblePrioritySlot: await isVisiblePrioritySlotRetired(plugin),
  });
  // Core queue display powerups (Remove Parent / Remove Grandparent) are
  // always registered — the Cloze and Extract creators apply Remove Parent to
  // newly-created rems. These powerup codes don't exist in the standalone
  // Hide in Queue plugin, so they cannot collide with it.
  await registerCoreQueueDisplayPowerups(plugin);
  // True/False cards: the TFT / TFF powerups and the CSS keyed on them.
  await registerTrueFalsePowerups(plugin);
  registerTrueFalseClusterTracker(plugin);
  await registerMcScissors(plugin);
  // Settings appear in RemNote's own panel only while this KB still has to read
  // them across — the migration reads through getSetting, which throws for an
  // unregistered id. For an up-to-date KB this list is empty, so the plugin's
  // section of that panel is empty too and the IE Settings popup owns every
  // setting.
  await registerPluginSettings(plugin, {
    ids: await settingIdsNeedingRegistration(plugin),
  });

  // Seed the plugin-owned settings store from the registrations that were just
  // installed. Must run after registerPluginSettings and before any widget can
  // read a setting, so it is awaited rather than fired and forgotten — it is a
  // few dozen reads of already-loaded values. No-ops once completed.
  await migrateIESettingsIfNeeded(plugin);

  // Light or Full, decided once for this run and published for the other frames
  // (lib/mobileUtils). After the settings are readable, before any listener asks.
  const useLightMode = await resolveLightMode(plugin);

  // Hide-in-Queue legacy powerups (Hide in Queue, Remove from Queue, etc.) and
  // their commands are gated by a setting. They share powerup codes with the
  // standalone Hide in Queue plugin — registering both at once causes RemNote
  // to throw "Duplicated powerup" and aborts plugin loading. The user must
  // uninstall the standalone plugin first, then enable this setting.
  const enableHideInQueueIntegration =
    await getIESetting(plugin, enableHideInQueueIntegrationId);
  if (enableHideInQueueIntegration) {
    await registerHideInQueueLegacyPowerups(plugin);
  }

  registerEventListeners(plugin, resetSessionItemCounter, { superLight });

  registerIncrementalRemTracker(plugin, { superLight });
  registerNoticeHost(plugin);
  let incRemSettled: Promise<void>;
  if (superLight) {
    // No IncRem cache in Super Light Mode. The copy an earlier run stored on this
    // device (~8 MB) is of no use any more; a later run out of the mode reads cold.
    incRemSettled = Promise.resolve();
    startup.settle('incRemCache', 'skipped');
    void clearPersistedIncRemStore(plugin).catch((err) =>
      console.warn('[SuperLight] could not clear the stored IncRem copy:', err)
    );
  } else {
    // A full load was measured at 29s; the deadline only has to catch a load that died.
    incRemSettled = startup.track(
      'incRemCache',
      waitForSessionFlag(plugin, 'inc_rem_cache_fully_loaded', { timeoutMs: 15 * 60 * 1000 })
    );
  }

  if (!superLight) {
    // Fire-and-forget: clear synced graph-data entries whose Priority Review
    // Document graph Rem was deleted. Errors are logged inside the helper and
    // must not block activation.
    void cleanupOrphanedReviewGraphs(plugin);

    // Fire-and-forget: split the authoritative-aggregates key into one shard per
    // knowledge base, compacting the legacy array shape on the way through. Needs
    // no card/rem enumeration, so it works while those APIs are unavailable. Costs
    // one read per session once the legacy key is drained.
    void migrateAuthoritativeAggregatesToShards(plugin);
  }

  // In Super Light Mode no GetNextCard callback is registered, so no Incremental
  // Rem enters the queue; only the pending-scroll listener remains.
  registerCallbacks(plugin, { superLight });
  if (!superLight) {
    // Keeps the GetNextCard prefetch's no-IncRem-timer gate live. Must run in the
    // index widget: plugin.track subscriptions belong to the realm that owns the
    // callback, and this is the same realm registerCallbacks runs in.
    registerPrefetchTrackers(plugin);
    // Long-polls the local Logos helper while the Logos Bridge setting is on.
    registerLogosBridge(plugin);
    // Long-polls the local media-bridge helper while its setting is on, and stores
    // in RemNote the images outside tools wrote as links to it (lib/bridge/media_bridge.ts).
    registerMediaBridge(plugin);
    // Answers card-priority and card-video requests from other plugins
    // (docs/Priority-Bridge-for-Other-Plugins.md). Card videos first: the
    // priority bridge announces `ready`, on which clients resend both.
    registerExternalCardVideoBridge(plugin);
    registerExternalMediaBridge(plugin);
    registerExternalSessionBridge(plugin);
    registerExternalPriorityBridge(plugin);
    // Publishes this window's open PDFs/articles so a command run in another
    // RemNote window can find them.
    registerWindowSourcesPresence(plugin);
    // Opens a source another window asks this one to show.
    void registerOpenInWindowListener(plugin, startFollowingQueueSources);
    // Closes a document's pane here once the window it was sent to has it open.
    registerSendToWindowWatcher(plugin);
    // Shows the sources of the queue's cards in the window that asks to follow it.
    void registerFollowQueueSources(plugin);
  }
  await registerWidgets(plugin, { superLight });
  // The review timer's floating bar over RemNote's video page.
  registerVideoReviewBar(plugin);
  // Audio Playlist: its commands, and keeping its floating player open while wanted.
  registerAudioPlaylist(plugin);
  // The Extract Editor over a queue card closes when that card goes: IncRem cards only.
  if (!superLight) registerExtractEditorHost(plugin);
  // Runs Cycle Image Size's presses, and what its popup and floating widget ask for.
  registerImageSizeSession(plugin);
  // Copies a running Editor Review Timer to disk; offers back what a crash lost.
  registerEditorReviewRecovery(plugin);

  // Register CSS rules
  // PDF highlight CSS is (re)registered reactively: the "peek" toggle (command +
  // highlight-toolbar button) can't call registerCSS from its iframe, so it bumps
  // pdfHighlightBordersReloadKey (session) instead. This track subscribes to that
  // key and re-registers here in the index widget. It also runs once on activation
  // (key undefined) to do the initial registration. registerPdfHighlightCSS reads
  // the persisted local flag itself to decide whether to draw the marker borders.
  // The priority colour map saved by the last run, so badges and bands colour on
  // the unified scale before this run's caches are warm (lib/priority_color_scale).
  // Super Light Mode shows absolute priorities only: with no map published, every
  // badge and band falls back to the absolute scale, and no "top x%" is shown.
  if (superLight) await plugin.storage.setSession(priorityColorScaleKey, null);
  else await restorePriorityColorScale(plugin);

  plugin.track(async (rp) => {
    await rp.storage.getSession(pdfHighlightBordersReloadKey); // reactive trigger
    // Also re-runs when the priority colour map changes: the PDF marker tint is
    // emitted inside this stylesheet.
    await rp.storage.getSession(priorityColorScaleKey);
    await registerPdfHighlightCSS(plugin);
  });

  // card_info_bar docks above the Beautiful queue's answer buttons, in a band the
  // size of the bar. The widget reports its height here because it can't call
  // registerCSS from its own iframe. Also runs at activation with the default height.
  plugin.track(async (rp) => {
    const barHeight = await rp.storage.getSession<number>(cardInfoBarHeightKey);
    await registerCardInfoBarDockCss(plugin, barHeight);
  });

  // cluster_extra_detail draws the tested Card Cluster member's Extra Card Details and
  // asks for RemNote's own block (the loaded member's) to be hidden meanwhile. In Super
  // Light Mode the widget is registered only while the bar under the card says this
  // card needs it, and that alone hides RemNote's block (lib/cluster_extra_detail.ts).
  const clusterDetailOnDemand = superLight ? clusterExtraDetailOnDemand(plugin) : null;
  plugin.track(async (rp) => {
    const override = await rp.storage.getSession<boolean>(clusterExtraDetailOverrideKey);
    const needed = clusterDetailOnDemand
      ? !!(await rp.storage.getSession<boolean>(clusterExtraDetailNeededKey))
      : false;
    await registerClusterExtraDetailCss(plugin, !!override || needed);
    await clusterDetailOnDemand?.(needed);
  });

  // The pinned Editor Review Timer sits where RemNote draws its sticky headers, so
  // they are moved below it by the height the timer reports (lib/editor_review_timer_sticky).
  plugin.track(async (rp) => {
    const heights = await rp.storage.getSession<Record<string, number>>(editorReviewTimerHeightsKey);
    await registerEditorReviewTimerHeadersCss(plugin, heights);
  });

  // Band badge colours come from the RELATIVE position of each band in the
  // priority distribution, which is only known once the caches are warm — well
  // after activation. This re-registers both badge stylesheets whenever that
  // mapping should be recomputed (cache load below, or a badge refresh).
  //
  // Super Light Mode has no caches to rank against: the stylesheets are registered
  // once, on the absolute scale.
  if (superLight) {
    await registerTableBandBadgeCSS(plugin);
    await registerHighlightBandBadgeCSS(plugin);
    startup.settle('priorityBands', 'skipped');
  }
  if (!superLight) plugin.track(async (rp) => {
    const reloadStamp = await rp.storage.getSession(priorityBandColorsReloadKey); // reactive trigger
    // Through `plugin`, not `rp`: cache warmth is recorded here, not subscribed
    // to — each cache load bumps the reload key itself once it is warm.
    const cachesWarm =
      startup.get('cardCache') !== 'running' &&
      !!(await plugin.storage.getSession<boolean>('inc_rem_cache_fully_loaded'));
    // Instrumentation (verbose-gated): `undefined` here means this is the
    // ACTIVATION-time run, i.e. the colours are being baked before either
    // priority cache is warm. Any later run carries the stamp of whatever
    // bumped the key.
    if (await bandVerboseLogsEnabled(plugin)) {
      console.log(
        `[PriorityBands] re-registering band stylesheets — trigger=${
          reloadStamp === undefined ? 'ACTIVATION (caches likely cold)' : `reload key ${reloadStamp}`
        }`
      );
    }
    // Rebuild the colour map first: every badge, bar and band colours from it.
    await refreshPriorityColorScale(plugin);
    await registerTableBandBadgeCSS(plugin);
    await registerHighlightBandBadgeCSS(plugin);
    if (cachesWarm) startup.settle('priorityBands', 'done');
  });

  await registerPluginHidingCSS(plugin);
  await registerClozeExtractCSS(plugin);
  await registerTagBadgeCSS(plugin);
  await registerAiNoteCSS(plugin);
  await registerIgnoreTagCSS(plugin);
  // Descendants of #cloze-extract / #ignore Rems; kept current by the listeners
  // in lib/tag_subtree_css. Not awaited: it walks the open panes, reading every
  // descendant of each, which Super Light Mode does not do.
  if (!superLight) void refreshTagSubtreeCSS(plugin);
  await registerHasImageCSS(plugin);
  await registerPinReferenceCSS(plugin);
  await registerCorpusFigurePinCSS(plugin);
  await registerFigureImagesLine(plugin);
  if (!superLight) void ensureFigureImagesRems(plugin);

  await registerCommands(plugin);
  // Upscale image / Read aloud: registered only while the Local Media Bridge setting is on.
  registerMediaBridgeCommands(plugin);
  registerCorpusCommands(plugin);

  // Remove Parent / Remove Grandparent commands are always available — they
  // wrap powerups that are always registered and don't conflict with anything.
  await registerCoreQueueDisplayCommands(plugin);
  await registerTrueFalseCommands(plugin);

  // Hide-in-Queue legacy commands gated on the same setting as the legacy
  // powerups above (must be in lockstep — registering commands without their
  // backing powerups would surface no-op commands to the user).
  if (enableHideInQueueIntegration) {
    await registerHideInQueueLegacyCommands(plugin);
  }

  await registerMenus(plugin);

  // Answers the Chrome companion extension when it runs in this frame; idle otherwise.
  if (!superLight) startCompanionListener(plugin);

  // Mobile and Web Browser Light Mode Features
  await handleMobileDetectionOnStartup(plugin);

  // The card-priority cache, and the KB-wide pretagging pass inside it, are the
  // heaviest thing the plugin does: phase 2 applies the CardPriority powerup to
  // every untagged rem that owns a flashcard. Both the opt-in and light mode must
  // allow it — the opt-in because nothing consumes the cache when prioritisation
  // is off, light mode because the build itself is what light mode exists to avoid.
  const mayBuildCardPriorityCache =
    !useLightMode && (await getIESetting(plugin, enableFlashcardPrioritisationId));

  let cardCacheSettled: Promise<void>;
  let pretaggingSettled: Promise<void>;
  let coolingScanSettled: Promise<void>;
  if (mayBuildCardPriorityCache) {
    // Run the full, expensive cache build, then recompute the band colours: the
    // percentile mapping is meaningless until this cache exists.
    const cardCacheLoad = loadCardPriorityCache(plugin);
    // Tracked BEFORE the bump below is chained, so the task is already settled
    // when the band tracker re-runs and asks whether the caches are warm.
    cardCacheSettled = startup.track('cardCache', cardCacheLoad);
    cardCacheLoad.then(
      () => plugin.storage.setSession(priorityBandColorsReloadKey, Date.now()),
      (err) => console.error('CACHE: card priority cache build failed', err)
    );
    // Pre-tagging is the build's phase 2, which runs on after the build resolves.
    pretaggingSettled = startup.track('pretagging', cardCacheLoad.then((load) => load.deferred));
    // Once the cache has finished loading, judge cooling for the shield, so the
    // first queue of this RemNote run already excludes cooling Rems.
    coolingScanSettled = startup.track('coolingScan', registerStartupShieldCoolingScan(plugin));

  } else {
    cardCacheSettled = pretaggingSettled = coolingScanSettled = Promise.resolve();
    startup.settle('cardCache', 'skipped');
    startup.settle('pretagging', 'skipped');
    startup.settle('coolingScan', 'skipped');
    // Empty cache. Readers treat "absent" as "no card priorities known", which is
    // the correct answer in both cases; the cascade falls back to per-rem
    // rem.getCards() rather than assuming nothing has cards.
    console.log(
      `CACHE: Skipping card priority cache build (${useLightMode ? 'light mode' : 'flashcard prioritisation off'}).`
    );
    // Session only, deliberately. An empty cache here means "not built in this
    // context" (light mode, or the opt-in off), not "there are no priorities" —
    // persisting it would wipe a good copy on every mobile session and make the
    // next full-mode launch pay a cold build for it.
    await writeCardPriorityCache(plugin, []);
  }

  // The queue-exit auto-refresh, also run once at startup for the full-KB
  // Priority Queue (document queues wait for their own sessions). After the caches: in Full Mode a refresh takes its card facts
  // from the card cache, and would otherwise pay for a card.getAll(). After the
  // cooling scan too: both publish cooling, and the scan — which alone records the
  // Rems held back by a cooling ancestor for the shield — skips itself once any
  // cooling has been published. Not in Light Mode, for the same reason as at exit.
  if (useLightMode || !(await getIESetting(plugin, autoRefreshPriorityQueueId))) {
    startup.settle('priorityQueueRefresh', 'skipped');
  } else {
    startup.track(
      'priorityQueueRefresh',
      Promise.all([cardCacheSettled, pretaggingSettled, coolingScanSettled, incRemSettled]).then(() =>
        refreshKbPriorityQueueAtStartup(plugin)
      )
    );
  }

  // Turning the flashcard-prioritisation opt-in OFF leaves every tag it wrote in
  // place. Deferred and deliberately not awaited: it ends in a modal and a KB-wide
  // scan, neither of which belongs on the activation path. It is a no-op unless
  // the setting actually changed since the last launch of this KB.
  // Not in Super Light Mode: the device that has the setting changed deals with it.
  if (!superLight) {
    setTimeout(() => {
      checkFlashcardPrioritisationOptOut(plugin).catch((err) =>
        console.warn('Flashcard prioritisation opt-out check failed', err)
      );
    }, 8000);
  }

  // Offers to move card priorities out of the VISIBLE Priority slot, whose
  // property child makes RemNote render "Priority — 31" in place of a table
  // cell's own content. Offered on every launch while the condition holds — it is
  // a live rendering bug in the user's tables, not a preference — with a "never
  // ask again" on the decline path. Deferred well past the opt-out prompt so two
  // modals can never land together, and a no-op in light mode.
  const hiddenSlotCheck = new Promise<void>((resolve) => setTimeout(resolve, 20000)).then(() =>
    checkCardPriorityHiddenSlotMigration(plugin)
  );
  hiddenSlotCheck.catch((err) => console.warn('Card priority hidden-slot migration check failed', err));
  startup.track('hiddenSlotCheck', hiddenSlotCheck);

  // Keeps the duplicate-source index current. Well after startup, since it is the
  // lowest-priority work here, and not in light mode, where the Synced index built
  // by a full-mode device is used as it stands.
  if (!useLightMode) {
    setTimeout(() => {
      refreshSourceUrlIndexIfDue(plugin).catch((err) =>
        console.warn('[DuplicateSource] Index scan failed', err)
      );
    }, 120000);
  }

  // The band stylesheets are normally re-registered warm by the caches' own
  // bumps. Two paths never get there: an IncRem cache with no IncRems (which
  // bumps nothing) finishing after the card cache, and a registration that
  // threw. Bump once more for those; if even that run does not settle it, say so.
  if (!superLight) void Promise.all([cardCacheSettled, incRemSettled]).then(async () => {
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    await sleep(5000);
    if (startup.get('priorityBands') !== 'running') return;
    await plugin.storage.setSession(priorityBandColorsReloadKey, Date.now());
    await sleep(15000);
    startup.settle('priorityBands', 'failed');
  });
}

async function onDeactivate(_: ReactRNPlugin) { }

declareIndexPlugin(onActivate, onDeactivate);
