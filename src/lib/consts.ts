//This file exists so that every ID the plugin shares with RemNote, or passes between its own widgets, is spelled in exactly one place.

// powerup
export const powerupCode = 'incremental';
export const prioritySlotCode = 'priority';
export const nextRepDateSlotCode = 'nextRepDate';
export const repHistorySlotCode = 'repHist';
// Per-rem scheduler override: 'curve', 'mult' or 'mult:<factor>'. Absent = follow the
// settings. Parsed and written only through lib/scheduler_choice.ts.
export const schedulerSlotCode = 'scheduler';
export const originalIncrementalDateSlotCode = 'originalIncDate';

// PDF reading state (page, page range, page history, active PDF) as serialized
// JSON, replacing four per-(Rem, PDF) synced-key families. Registered on BOTH
// the Incremental and Dismissed powerups under the same code and shape:
// dismissing a Rem removes the Incremental powerup, so the state is copied
// across as an opaque string rather than being lost. See lib/pdf_state.ts.
export const pdfStateSlotCode = 'pdfState';

// Dismissed Powerup
export const dismissedPowerupCode = 'dismissed';
export const dismissedHistorySlotCode = 'dismissedHistory';
export const dismissedDateSlotCode = 'dismissedDate';

// Duplicate-source warning (lib/duplicate_source)
export const sourceUrlIndexKey = 'source_url_index'; // synced: page key -> Incremental or Dismissed Rems with that source
export const sourceUrlIndexScannedAtKey = 'source_url_index_scanned_at'; // synced: when a device last rebuilt it
export const duplicateSourceDecisionKey = 'duplicate_source_decision'; // session: the popup's answer to the caller

// Marks a "tombstone" rem whose content was removed by the
// 'Preserve history & remove' command but whose review history was preserved on
// its Dismissed powerup. Used purely as a CSS hook (data-rem-tags~="preservedhistory")
// to hide the tombstone in the editor and queue.
export const preservedHistoryPowerupCode = 'preservedHistory';

// Marks a rem that carries at least one image in its text or back text. Applied
// and removed by the 'Tag Rems With Images' command, which exists because
// RemNote's own search indexes text only: an image contributes no searchable
// token, so there is no native way to isolate the images in a document. The tag
// gives RemNote's document Filter something to match on.
//
// A powerup rather than a plain tag rem for two reasons: RemNote's Filter lists
// powerups alongside ordinary tags, and an applied powerup pill carries a stable
// `data-test` attribute, so the chip can be hidden without hiding the user's own
// tags on the same rem (see registerHasImageCSS).
export const hasImagePowerupCode = 'hasImage';
// RemNote derives the data-rem-tags slug from the NAME, lowercased with spaces
// stripped — so this name and the `hasimage` slug in the CSS must stay in step.
export const hasImagePowerupName = 'HasImage';

// Marks a Rem whose text is ONLY an image — no caption, no prose — AND which is
// a PDF/HTML highlight, i.e. an *area* highlight: one where RemNote stored the
// clipped image instead of the selected text.
//
// A separate powerup rather than a CSS combination of HasImage + pdf-highlight,
// because that combination is wrong for the common case of adding a figure to an
// ordinary TEXT highlight — such a rem holds an image and is a highlight, yet is
// not an area highlight. "Image and nothing else" is a property of the rem's
// rich text, which no CSS selector can inspect, so it has to be decided during
// the scan and written down as a tag.
export const pdfAreaHighlightPowerupCode = 'pdfAreaHighlight';
// Slug consumed by the CSS: lowercased, spaces stripped (see hasImagePowerupName).
export const pdfAreaHighlightPowerupName = 'PdfAreaHighlight';

// settings
export const initialIntervalId = 'initial-interval';
export const multiplierId = 'multiplier';
export const betaSchedulerEnabledId = 'beta-scheduler-enabled';
export const betaFirstReviewIntervalId = 'beta-first-review-interval';
export const betaMaxIntervalId = 'beta-max-interval';
// Same-day reviews (Editor Review, Companion, a second look) neither move the date
// nor count twice for scheduling. See sameDayRepeatIndexes in scheduler_core.ts.
export const ignoreSameDayReviewsId = 'ignore-same-day-reviews';
// Per-type default scheduler. 'default' defers to the Default Scheduler setting
// (betaSchedulerEnabledId); 'multiplier' / 'curve' prevail over it for that kind of
// Incremental Rem. A scheduler pinned on the rem itself (schedulerSlotCode) beats both.
export const schedulerForDocumentsId = 'scheduler-type-documents';
export const schedulerForVideosId = 'scheduler-type-videos';
export const schedulerForHighlightsId = 'scheduler-type-highlights';
export const schedulerForRemsId = 'scheduler-type-rems';
// Per-type Initial Interval. Text, not a number, so it can be left EMPTY to mean
// "use the general Initial Interval" — 0 is a real value (due today).
export const initialIntervalForDocumentsId = 'initial-interval-type-documents';
export const initialIntervalForVideosId = 'initial-interval-type-videos';
export const initialIntervalForHighlightsId = 'initial-interval-type-highlights';
export const initialIntervalForRemsId = 'initial-interval-type-rems';
export const collapseQueueTopBar = 'collapse-queue-top-bar';
// The Statistics plugin's button in the queue: shown, hidden on phones, or hidden.
// On a narrow touch screen that plugin puts it at QueueBelowTopBar, a whole row of
// the card box (register/settings.ts, STATISTICS_QUEUE_BUTTON_CSS).
export const statisticsQueueButtonId = 'statistics-queue-button';
export type StatisticsQueueButton = 'show' | 'hide-phone' | 'hide';
export const defaultPriorityId = 'default-priority';
export const defaultCardPriorityId = 'defaultCardPriority';
export const isolatedQueueModeId = 'isolated-queue-view-mode';
export type IsolatedQueueMode = 'highlights' | 'rems' | 'both' | 'none';
export const defaultVideoPlayerId = 'default-video-player';
export type DefaultVideoPlayer = 'plugin' | 'remnote';
export const tidyAutoCaptionsId = 'tidy-auto-captions';
export const titleVideoExtractsId = 'title-video-extracts';
export const priorityStepSizeId = 'priority-step-size';
export const enableHideInQueueIntegrationId = 'enable-hide-in-queue-integration';

// Setting ids that used to be written as bare string literals at their call
// sites. Named here so lib/settings.ts can be the single source of truth for
// every setting's id, type and default.
export const priorityEditorDisplayModeId = 'priorityEditorDisplayMode';
export type PriorityEditorDisplayMode = 'all' | 'incRemOnly' | 'disable';
// The four below are the *setting* ids. register/settings.ts has same-named
// local consts holding the registerCSS ids for the stylesheets they toggle
// ('hide-card-priority-tag' etc.) — hence the SettingId suffix here.
export const hideCardPriorityTagSettingId = 'hideCardPriorityTag';
export const showLeftBorderForIncRemsSettingId = 'showLeftBorderForIncRems';
export const showDismissedIndicatorSettingId = 'showDismissedIndicator';
export const hideDismissedTagSettingId = 'hideDismissedTag';
// Gates the coloured rings drawn around reference PINS in the editor, and — when
// off — also suppresses the priority-band marker that the highlight stylesheet
// leaks onto those same pin containers. Off by default: the rings only carry
// meaning once "Tag Rems With Images" has been run, and an unasked-for marker on
// every pin is exactly the clutter this setting exists to opt into.
export const showPinRingIndicatorsSettingId = 'showPinRingIndicators';
// Dashed orange outline on an audio player whose file is only linked, not stored
// in RemNote (see lib/localize_media.ts). Off by default.
export const showLinkedAudioIndicatorSettingId = 'showLinkedAudioIndicator';
// Sets --in-extra-card-detail: 1 on every Extra Card Detail Rem and the Rems under
// it in the editor, for the user's Custom CSS (lib/tag_subtree_css). Off by default:
// it styles nothing itself and costs a lookup per parent Rem on each navigation.
export const markExtraCardDetailSubtreesSettingId = 'markExtraCardDetailSubtrees';
export const performanceModeId = 'performanceMode';
export const flashcardResponseTimeLimitId = 'flashcard_response_time_limit';
/** Custom acronyms the Text Case Converter keeps uppercase in Title Case. */
export const titleCaseAcronymsId = 'title-case-acronyms';
/** Colour of the PDF highlights the plugin creates for source pins (lib/source_pins). */
export const sourceHighlightColorId = 'source-highlight-color';
/** Find Interference: the Claude model that reads the passages ('opus' | 'sonnet'). */
export const findInterferenceModelId = 'find-interference-model';
export type HighlightColorName = 'Red' | 'Orange' | 'Yellow' | 'Green' | 'Blue' | 'Purple';
/** Create IncRem also pins the passage in a PDF's other view (page ↔ Text Reader) — lib/pdf_source_pins pinOtherViewOfHighlight. */
export const pinOtherReaderViewOnCreateIncRemId = 'pin-other-reader-view-on-create-increm';
/** Cycle Image Size asks first when a press would resize more images than this — lib/image_size_session. */
export const imageSizeConfirmAboveId = 'image-size-confirm-above';
export const enableMasteryDrillId = 'enable-mastery-drill';
/** Pre-inversion id, kept only so the migration can convert stored values. */
export const legacySkipMasteryDrillId = 'skip_mastery_drill';
export const oldItemThresholdId = 'old_item_threshold';
export const masteryDrillMinDelayMinutesId = 'mastery_drill_min_delay_minutes';
/** Hard-rated drill cards cool for this share of the interval the rating gave them… */
export const masteryDrillHardIntervalPercentId = 'mastery_drill_hard_interval_percent';
/** …capped here, in days. The Minimum Delay stays the floor. */
export const masteryDrillHardMaxDaysId = 'mastery_drill_hard_max_days';
/** Cards whose priority number is above this are not sent to the drill. 100 = every card. */
export const masteryDrillMaxPriorityId = 'mastery_drill_max_priority';
export const disableFinalDrillNotificationId = 'disable_final_drill_notification';
/** Where the drill runs: the popup's embedded queue, or RemNote's own queue. */
export const masteryDrillModeId = 'mastery_drill_mode';
export type MasteryDrillMode = 'popup' | 'native';
/** Native drill: how long each card stays hidden before it fades in (hides skipped siblings). */
export const masteryDrillRevealDelayId = 'mastery_drill_reveal_delay_ms';

// --- Queue Dashboard: speed colour coding ---
/** Fixed cpm thresholds, or thresholds derived from the user's own history. */
export const speedColorModeId = 'speed_color_mode';
export type SpeedColorMode = 'fixed' | 'calibrated';
/** Fixed mode: at or below this pace the speed reading is fully red. */
export const speedColorRedCpmId = 'speed_color_red_cpm';
/** Fixed mode: at or above this pace the speed reading is fully green. */
export const speedColorGreenCpmId = 'speed_color_green_cpm';
/** Calibrated mode: how far back the average seconds-per-card is measured. */
export const speedCalibrationPeriodId = 'speed_calibration_period';
export type SpeedCalibrationPeriod = 'ever' | 'year' | 'month' | 'week';
/** Calibrated mode: seconds either side of that average for red / green. */
export const speedCalibrationMarginSecondsId = 'speed_calibration_margin_seconds';
/** Device-local cache of the last calibration run (see lib/speed_color.ts). */
export const speedCalibrationCacheKey = 'speed_calibration_cache_v1';

// --- Queue Dashboard: forgetting curve ---
/** Whether the current card's forgetting curve is drawn at the top of the dashboard. */
export const showQueueDashboardCurveId = 'show_queue_dashboard_forgetting_curve';
/** Device-local: log or linear time axis on the forgetting curve. */
export const forgettingCurveScaleKey = 'forgetting_curve_scale';

// Opt-in gate for the heavy flashcard-prioritisation machinery (KB-wide
// pretagging, the inheritance cascade and the card-priority cache). Off by
// default: most users want extracts and scheduling, and should not pay for
// per-flashcard priorities they never asked for.
export const enableFlashcardPrioritisationId = 'enable-flashcard-prioritisation';
/**
 * Per-KB record of the last seen value of the gate above, so that turning it OFF
 * can offer the (reversible) inherited/default cleanup exactly once — see
 * lib/card_priority/opt_out.ts.
 *
 * Synced storage is shared across ALL of the user's knowledge bases, and the tags
 * this drives are per-KB, so the value is stored KB-partitioned as
 * `{ [kbId]: record }` — the same shape as the shield history.
 */
export const flashcardPrioritisationOptOutStateKey = 'flashcard-prioritisation-opt-out-state';
/**
 * Per-KB record of the CardPriority hidden-slot migration: whether this KB's
 * priority values have been moved out of the VISIBLE `priority` slot into the
 * hidden `priorityValue` one, and whether the user asked not to be offered it
 * again. See lib/card_priority/slot_access.ts and hidden_slot_migration.ts.
 *
 * SYNCED, and KB-partitioned as `{ [kbId]: record }` like the key above: the
 * migration changes the knowledge base itself, so every device must learn that
 * it has happened — a device still writing the visible slot would recreate the
 * property children the migration deleted.
 */
export const cardPriorityHiddenSlotStateKey = 'card-priority-hidden-slot-state';

// FSRS DSR settings
export const displayFsrsDsrId = 'display-fsrs-dsr';
export const fsrsWeightsId = 'fsrs-weights';
export const fsrsRequestedRetentionId = 'fsrs-requested-retention';
/** A second weight set, drawn faintly over the forgetting curves for comparison only. */
export const fsrsComparisonWeightsId = 'fsrs-comparison-weights';

// --- Plugin-owned settings store (see lib/settings_migration.ts) ---
/** Synced blob holding the values of every popup-tier setting. */
export const ieSettingsValuesKey = 'ie_settings_v1';
// Settings marked `perKnowledgeBase`, one key per KB: `<prefix>_<kbId>`.
export const ieKbSettingsKeyPrefix = 'ie_settings_kb_v1';
/** Seed version that last completed; gates the legacy registrations. */
export const ieSettingsMigratedKey = 'ie_settings_migrated';
/** Durable per-setting record of the last migration run. */
export const ieSettingsMigrationReportKey = 'ie_settings_migration_report';

// --- Onboarding hub (see lib/onboarding_tips.ts, widgets/plugin_hub.tsx) ---
/** Sidebar widget id for the "Incremental RemNote" hub panel. */
export const pluginHubWidgetId = 'plugin_hub';
/**
 * Synced, KB-partitioned record of the tips the user has answered "I Got It"
 * to: `{ [kbId]: { acknowledged: string[] } }`.
 */
export const onboardingTipsStateKey = 'onboarding-tips-state';
/**
 * Device-local mirror of the same record, in the same shape.
 *
 * Synced storage has lost this plugin's data before (the shield history went
 * blank when RemNote reworked its storage layer), and an acknowledgement that
 * evaporates is the one failure the user actually notices: the tip they retired
 * comes back. The mirror is written on every acknowledgement and unioned into
 * every read, so a synced value that returns empty — wiped, or simply not
 * hydrated yet when the sidebar mounts — cannot resurrect a retired tip, and
 * cannot be written back over the good record either.
 */
export const onboardingTipsLocalMirrorKey = 'onboarding-tips-state-local';
/**
 * Local `{ [kbId]: timestamp }` — when the tip panel goes quiet until, after
 * either answer to a tip. Partitioned by knowledge base like the
 * acknowledgements and the last-shown map: the piles are per knowledge base, so
 * answering in one must not silence the panel in another. A bare number here is
 * the pre-partition shape and is ignored.
 */
export const onboardingTipsSnoozeKey = 'onboarding-tips-snooze-until';
/**
 * Set once a tip has been answered in this session, in **session** storage.
 *
 * "One tip per session" was previously enforced only by the hub component not
 * re-drawing while it stayed mounted, which is not the same thing: the sidebar
 * slot remounts as the app is used, and each remount re-ran the draw. With most
 * of a category acknowledged the pool is small, so those re-draws land on the
 * same two or three tips and read as a tip you already answered coming back.
 *
 * Session `{ [kbId]: true }`; a bare boolean is the pre-partition shape.
 */
export const onboardingTipsAnsweredSessionKey = 'onboarding-tips-answered-session';
/**
 * The tip drawn in this session, so a remount re-shows THAT tip rather than
 * drawing another. Without it "one tip per session" only held once the tip was
 * answered — before that, every remount rolled again.
 *
 * Session `{ [kbId]: tipId }`; a bare string is the pre-partition shape.
 */
export const onboardingTipsDrawnSessionKey = 'onboarding-tips-drawn-session';
/**
 * Local, KB-partitioned record of when each tip was last put on screen:
 * `{ [kbId]: { [tipId]: epochMs } }`. Feeds the least-recently-shown draw.
 *
 * Local rather than synced on purpose. This is pacing, not a decision the user
 * made — it does not deserve sync traffic on every panel mount, and a tip seen
 * on the desktop this morning is not one the phone needs to skip tonight.
 */
export const onboardingTipsLastShownKey = 'onboarding-tips-last-shown';
/** Popup widget id for the "All Tips" list behind the tip card's third button. */
export const onboardingTipsWidgetId = 'onboarding_tips';
/**
 * The user closed the hub panel. **Session** storage on purpose: closing it is
 * "not now, I need the room", not a preference — it comes back on the next
 * start, the same way the Mastery Drill notification does. Cleared early by
 * {@link showPluginHubCommandId}.
 */
export const pluginHubHiddenKey = 'plugin-hub-hidden';
/**
 * The hub is collapsed to its icon row. **Local** storage on purpose, and the
 * opposite contract to {@link pluginHubHiddenKey}: this one is a preference,
 * and a per-device one. How much room the panel may take is a question about
 * this screen and this sidebar width, so a laptop dragged down to 150px should
 * not collapse the desktop too. Survives restarts; default (unset) is expanded.
 *
 * Read by the hub *and* by the Mastery Drill notification, which stands down
 * while collapsed because the hub's 🎯 icon carries the drill instead.
 */
export const pluginHubCollapsedKey = 'plugin-hub-collapsed';
/**
 * Session: which activation-time tasks (caches, pre-tagging, cooling scan,
 * hidden-slot check, band stylesheets) have settled. Written only by the index
 * widget; read by the hub to start its ▶ pulse. See lib/startup_status.ts.
 */
export const startupTasksStatusKey = 'startup-tasks-status';
/** Command that brings the hub back within the same session. */
export const showPluginHubCommandId = 'ie_show_plugin_hub';

// storage keys
export const allIncrementalRemKey = 'all-incremental-rem';
/**
 * Selection-only projection of {@link allIncrementalRemKey}: `remId`,
 * `nextRepDate` and `priority`, and nothing else.
 *
 * The full cache carries every Rem's complete repetition history — measured at
 * 7.99MB across 5,525 entries, 4,758 of them with history. Queue item selection
 * needs none of it, but used to pull the whole thing over the plugin bridge on
 * every single GetNextCard call. This projection is roughly a tenth of the size
 * and is written by the same writers, in the same places, so the two cannot
 * drift. Anything needing `history` must still read the full key.
 */
export const allIncrementalRemSlimKey = 'all-incremental-rem-slim';

/**
 * Whether the priority-calculation scope stored in `priorityCalcScopeRemIdsKey`
 * was derived from COMPLETE caches, per item type: `{ incRem, card }`.
 *
 * Why this has to be recorded at build time rather than checked at use time: for
 * a Priority Review Document scoped to the whole KB, that scope is not walked
 * from the rem tree — it is *materialised from the two session caches* as
 * "every card rem plus every incremental rem". If a cache is still loading when
 * QueueEnter runs (a full IncRem load was measured at 28s on a 5,525-rem KB),
 * the resulting id list is permanently missing that type, and no later cache
 * load repairs it.
 *
 * QueueExit's `isIncRemCacheLoaded || !skipIncRemHistorySave` guard cannot catch
 * this: by exit the cache HAS finished loading, so the guard passes and a
 * document shield gets written against the truncated scope. That is how a
 * session recorded an IncRem document shield over a universe of 239 instead of
 * 5,525 — a wrong number, silently, in permanent history.
 *
 * Scopes built by `buildComprehensiveScope` walk the rem tree and do not depend
 * on either cache, so they are always complete.
 */
export const priorityCalcScopeCompletenessKey = 'priority-calc-scope-completeness';
export const currentIncRemKey = 'current-inc-rem';
export const allCardPriorityInfoKey = 'all-card-priority-info-key';
export const cardAnalyticsCacheKey = 'card-analytics-cache-key';
// Local-storage keys for "last selected period" — survives across sessions /
// app restarts (device-specific). Stored shape: { period, customStart, customEnd }.
export const cardAnalyticsLastPeriodKey = 'card-analytics-last-period';

/** Session cache for the paused-deck scan (see lib/paused_decks.ts). Paused decks
 *  suppress their whole subtree without touching any card's nextRepetitionTime,
 *  so they have to be discovered once and reused. */
export const pausedDeckScanKey = 'paused-deck-scan';

/** Session cache for the Suppressed Cards tab's report (see
 *  lib/card_analytics_export.ts → buildSuppressionReport). */
export const suppressionReportKey = 'suppression-report';

/** SYNCED: Rem ids the user has reviewed in the Suppressed Cards tab and marked
 *  as checked, so the judgement survives a restart and reaches other devices.
 *  Ids only — the actionable set is a couple of hundred, far inside the
 *  per-key budget. */
export const verifiedSuppressedRemsKey = 'verified-suppressed-rems';

/** Session: the anchor Rem the Card Enablement Audit panel opened on. Set by
 *  the command / document-menu item before the popup mounts, exactly as the
 *  batch card-priority panel does with its own anchor. */
export const cardEnablementAnchorKey = 'card-enablement-anchor-rem';

/** Session: the last Card Enablement Audit apply's before-state, so the panel
 *  can offer an undo after a bulk write. Session rather than synced — an undo
 *  belongs to the run that is still on screen. */
export const cardEnablementSnapshotKey = 'card-enablement-last-snapshot';
export const fsrsCalibrationLastPeriodKey = 'fsrs-calibration-last-period';
export const studyDashboardLastPeriodKey = 'study-dashboard-last-period';
/**
 * Queue Selection Odds panel: last selected universe, as its `kind-scope` key
 * (e.g. `card-kb`). Device-local, like the period keys above — which universe
 * you compare in is a reading preference, not shared knowledge-base state.
 */
export const selectionOddsLastUniverseKey = 'selection-odds-last-universe';
// Priority Shield Graph: persists the "Show Weighted Shield" checkbox and the
// 1M/3M/6M/1Y/All period filter across sessions. Device-specific.
// Stored shape: { showWeightedShield: boolean, timePeriod: 'month'|'3m'|'6m'|'year'|'all' }.
export const priorityShieldGraphPrefsKey = 'priority-shield-graph-prefs';
export const incremReviewStartTimeKey = 'increm-review-start-time';
// Intentional reactive signal: bump this key (via setSession) to trigger an IncRem cache reload.
// The tracker reads it via `rp` (reactive), but calls loadIncrementalRemCache with the
// non-reactive `plugin` reference so that taggedRem() does NOT register broad subscriptions.
export const incRemCacheReloadKey = 'inc-rem-cache-reload-trigger';

// widgets
export const scrollToHighlightId = 'scroll-to-highlight';
export const pageRangeWidgetId = 'page-range';
export const parentSelectorWidgetId = 'parent_selector';

// "Pick in editor" (lib/parent_pick.ts): the parent selector hands its context
// to a floating card and closes, and the user confirms the destination from the
// editor. The context and the card's widget id live in session storage; the
// confirm command asks the card to place the Rem by bumping the request key.
export const parentPickWidgetId = 'parent_pick_floating';
export const parentPickContextKey = 'parent-pick-context';
export const parentPickActiveIdKey = 'parent-pick-active-id';
export const parentPickConfirmRequestKey = 'parent-pick-confirm-request';
export const parentPickConfirmCommandId = 'place-pending-rem-here';
export const parentPickCancelCommandId = 'cancel-parent-pick';

// "Move to another Rem" (lib/history_move_pick.ts): the Repetition History popup
// hands one review to a floating card and closes, and the user picks the Rem
// that gets its time in the editor, confirming with the same shortcut as the
// parent pick (parentPickConfirmCommandId), which asks whichever card is open.
export const historyMoveWidgetId = 'history_move_floating';
export const historyMoveContextKey = 'history-move-context';
export const historyMoveActiveIdKey = 'history-move-active-id';
export const historyMoveConfirmRequestKey = 'history-move-confirm-request';

// css
export const collapseTopBarId = 'collapse-top-bar';
export const collapseTopBarKey = 'collapseTopBarState';

export const queueCounterId = 'queue-counter';

export const hideIncEverythingId = 'hide-inc-everything';
export const shouldHideIncEverythingKey = 'shouldHideIncEverything';

// commands
export const dismissIncRemCommandId = 'dismiss-inc-rem';
export const nextInQueueCommandId = 'next-in-queue';
export const togglePdfHighlightBordersCommandId = 'toggle-pdf-highlight-borders';

// Local (per-device) flag controlling whether the pdfextract/incremental marker
// borders are drawn over PDF-viewer highlights. Default ON (undefined => true).
// The "peek" toggle (command + highlight-toolbar button) flips this and the CSS
// is re-registered to match. See registerPdfHighlightCSS in lib/ui_helpers.ts.
export const pdfHighlightBordersEnabledKey = 'pdf-highlight-borders-enabled';

// Local (per-device) flag for the parent selector's "Filter only headers"
// checkbox. When on, expanded branches show only rems carrying a heading
// (H1–H6); the initial IncRem root candidates are never filtered.
// Default OFF (undefined => false).
export const parentSelectorHeadingsOnlyKey = 'parent-selector-headings-only';

// Local (per-device) flag for the parent selector's "List headings first"
// checkbox. When on, heading children are hoisted above the rest of a branch,
// shallowest level first; when off, children keep their editor order.
// Default ON (undefined => true).
export const parentSelectorHeadingsFirstKey = 'parent-selector-headings-first';

// Session key bumped whenever the borders flag is toggled. registerCSS can only be
// called from the index widget, so the toggle (which may run in the highlight-toolbar
// iframe) can't re-register the CSS itself. Instead it bumps this key; a plugin.track
// in the index widget subscribes to it and re-registers. Session storage is the
// codebase's cross-iframe reactive channel (plugin.track only tracks getSession/getSynced).
export const pdfHighlightBordersReloadKey = 'pdf-highlight-borders-reload';

// --- Keys for our successful fixes ---
export const queueLayoutFixId = 'incremental-everything-queue-layout-fix';
export const queueHideElementsId = 'incremental-everything-queue-hide-elements';
// registerCSS id for docking card_info_bar above the Beautiful queue's answer
// buttons, and the session key the widget writes its height to. registerCSS is
// index-only, so a plugin.track in index.tsx re-registers on each new height.
export const cardInfoBarDockCssId = 'incremental-everything-card-info-bar-dock';
export const cardInfoBarHeightKey = 'card-info-bar-height';
// Same arrangement for cluster_extra_detail: the widget sets the key while it draws
// the tested cluster member's Extra Card Details, and index.tsx hides RemNote's own.
export const clusterExtraDetailCssId = 'incremental-everything-cluster-extra-detail';
export const clusterExtraDetailOverrideKey = 'cluster-extra-detail-override';
// Super Light Mode: card_info_bar_light sets it while the card on screen is not the
// cluster member RemNote loaded; index.tsx then registers cluster_extra_detail.
export const clusterExtraDetailNeededKey = 'cluster-extra-detail-needed';
// Same arrangement for the pinned Editor Review Timer: its instances write their
// heights (per document id) and index.tsx moves RemNote's sticky headers below it.
export const editorReviewTimerHeadersCssId = 'incremental-everything-editor-review-timer-headers';
export const editorReviewTimerHeightsKey = 'editor-review-timer-heights';
// Widget instance ids of the mounted timers, so only one pane shows the timer
// (lib/editor_review_timer_primary).
export const editorReviewTimerInstancesKey = 'editor-review-timer-instances';
export const collapseTopBarCssId = 'incremental-everything-collapse-top-bar'; // CSS registration ID
export const incrementalQueueActiveKey = 'incremental-queue-active';
// Session key: the Incremental Rem the queue widget has just mounted for, { remId, at }. New at every
// turn, unlike currentIncRemKey, which keeps its value through the flashcards in between
// (see lib/corpus/follow_queue_reader.ts).
export const queueIncRemShownKey = 'queue-inc-rem-shown';
export const activeHighlightIdKey = 'active-highlight-id-key';
export const currentIncrementalRemTypeKey = 'current-incremental-rem-type-key';
export const currentScopeRemIdsKey = 'current-scope-rem-ids-key';

// --- Keys for the Priority Protection ---
export const seenRemInSessionKey = 'seen-rem-in-session-key';
export const seenCardInSessionKey = 'seen-card-in-session-key';
export const displayPriorityShieldId = 'display-priority-shield';
// Spoiler protection: hold back an IncRem while a card it would give away is
// still due this session — one on the rem itself, or one on a direct child
// tagged `cloze-extract` (a cloze carved out of it with Alt+Z) — so the extract
// cannot hand over the answer before the card is graded. See lib/queue_prefetch.
export const deferSpoilerIncRemsId = 'defer-spoiler-increms';
export const displayQueueToolbarPriorityId = 'display-queue-toolbar-priority';
export const autoFocusQueueDashboardId = 'auto-focus-queue-dashboard';
// Multiple-choice scissors (lib/mc_scissors.ts): a ✂ beside each option of a
// native multiple-choice card that strikes the option through.
export const mcScissorsSettingId = 'mc-scissors';
export const mcScissorsWidgetId = 'mc_scissors';
/** Session: the open scissors' floating widget ids, in display-index order. */
export const mcScissorsIdsKey = 'mcScissorsWidgetIds';
/** Session: display indices of the struck options on the current card. */
export const mcScissorsStruckKey = 'mcScissorsStruck';
// Multiple-choice answer sheet (lib/mc_assertions.ts): a T/F box per numbered
// assertion (I., II., III.) of a "judge each sentence" question.
export const mcAssertionSheetSettingId = 'mc-assertion-sheet';
export const mcAssertionsWidgetId = 'mc_assertions';
/** Session: the numerals of the current card's assertions ("I", "II", …). */
export const mcAssertionLabelsKey = 'mcAssertionLabels';
/** Session: one mark per assertion, in order: '' (empty), 'T' or 'F'. */
export const mcAssertionMarksKey = 'mcAssertionMarks';
/** The sheet's first box centre sits this share of the column below its top… */
export const mcSheetTopEdge = 0.35;
/** …and its last box centre this share above its bottom; the rest are spaced evenly between. */
export const mcSheetBottomEdge = 0.1;
// Timestamp flag set by the IncRem "Next" paths just before they advance the
// queue (while their widget sandbox is still alive). A persistent QueueLoadCard
// listener consumes it to restore the Practiced Queues dashboard — the refocus
// can't run after removeCurrentCardFromQueue in the widget, which by then has
// been torn down. See refocus flow in lib/incremental_rem + register/events.
export const pendingQueueDashboardRefocusKey = 'pending-queue-dashboard-refocus-at';
// Session mount marker written by the practiced_queues widget. Read by
// lib/queue_dashboard as both a "did the tab come up?" acknowledgement and as
// the canary target for its wedged-channel watchdog.
export const practicedQueuesVisibleKey = 'practiced_queues_visible';
export const priorityShieldHistoryKey = 'priority-shield-history-key';
export const documentPriorityShieldHistoryKey = 'document-priority-shield-history-key';
export const currentSubQueueIdKey = 'current-sub-queue-id-key';
export const cardPriorityShieldHistoryKey = 'card-priority-shield-history-key';
export const documentCardPriorityShieldHistoryKey = 'document-card-priority-shield-history-key';
// Dated backups written by the "Remove CardPriority Tags…" cleanup (full scope) before it
// clears this KB's shield partition, plus an index listing them for restore.
export const cardShieldCleanupBackupPrefix = 'card-shield-cleanup-backup-';
export const cardShieldCleanupBackupIndexKey = 'card-shield-cleanup-backup-index';
// Characters kept in the `text` preview of the history jump-lists. The stored
// field is "front back" and the limit applies to that COMBINED string — it used
// to be per side, which let a single entry hold 2×limit + 1 characters.
// These lists are searched by substring and shown as one-line previews — they are
// caches for navigation, not a copy of the card, and they live in synced storage
// where a 900KB per-key ceiling applies (896KB in practice, counted in UTF-16
// bytes, i.e. HALF the character count our audit reports as UTF-8). Keep the
// writer and the widget backfill on the same constant so they cannot drift apart.
export const flashcardHistoryTextLimit = 400;
export const remHistoryTextLimit = 400;
// Entries kept per knowledge base. `text` dominates an entry, so these caps and
// the limits above are what actually bound the key; see history_shards.ts for
// the byte budget that backstops both.
export const flashcardHistoryMaxEntries = 500;
export const remHistoryMaxEntries = 500;

// Restore point of a rem's Incremental history, captured by the debug tools
// before a hand-edit. One synced key per backed-up rem — lives here (not in
// debug.tsx) so the synced-key audit can reconstruct the family.
export const debugHistoryBackupPrefix = 'debug_history_backup_';

// --- Keys for the Weighted Priority Shield ---
// NOTE: the weighted-shield value is stored INLINE on each main shield-history
// entry (the `weightedShield` field), and the graph reads it from there. The
// dedicated *-weighted-shield-history-key stores were never written or read, so
// they were removed as dead code.
export const displayWeightedShieldId = 'display-weighted-shield';

// Which shield the flashcard bar shows: the setting gives the default, a click on
// the shield switches it, and the session key keeps that switch until QueueEnter.
export const flashcardBarShieldId = 'flashcard-bar-shield';
export type FlashcardBarShield = 'card' | 'priority';
export const flashcardBarShieldModeKey = 'flashcard-bar-shield-mode';

// The priority colour map (lib/priority_color_scale.ts): percentile on the
// unified IncRems + cards scale for each priority 0–100. Session key for the
// widgets to read; the local copy gives the next startup colours before the
// caches are warm.
export const priorityColorScaleKey = 'priority-color-scale';
export const priorityColorScaleLocalKey = 'priority-color-scale-local';

// --- Keys for Open Editor in a new tab/window (PDFs) ---
export const remnoteEnvironmentId = 'remnote-environment';

export const noIncRemTimerKey = 'no-inc-rem-timer-end';
export const noIncRemTimerWidgetId = 'no-inc-rem-timer-widget';
export const incRemDisabledDeviceKey = 'inc-rem-disabled-device';
// Local key: the sources open in each RemNote window (see lib/window_sources.ts).
export const openSourcesByWindowKey = 'open-sources-by-window';
// Local key: a source waiting for another window to open it (see lib/open_in_window.ts).
export const openInWindowRequestKey = 'open-in-window-request';
// Session key: this window's id for those requests.
export const openInWindowOwnIdKey = 'open-in-window-own-id';
// Local keys: the window following the queue, and the sources it should show (see lib/follow_queue_sources.ts).
export const followQueueWindowKey = 'follow-queue-window';
export const followQueueTargetKey = 'follow-queue-target';
// Session keys for the following window's bar: its widget id, the sources on show, and a press of Stop.
export const followQueueBarIdKey = 'follow-queue-bar-id';
export const followQueueShownKey = 'follow-queue-shown';
export const followQueueStopKey = 'follow-queue-stop';
export const followQueueBarPositionKey = 'follow-queue-bar-position';
// Above the PDF reader's bottom toolbar, and left of its page number and zoom buttons.
export const followQueueBarDefaultPosition = { bottom: 66, right: 64 };

export const cardPriorityCacheRefreshKey = 'cardPriorityCacheRefreshKey';
// Changes on every write of allCardPriorityInfoKey (writeCardPriorityCache), so a
// frame can keep a copy of the cache and re-read it only when this moves
// (lib/card_priority/shared_read.ts).
export const cardPriorityCacheVersionKey = 'card-priority-cache-version';
// Rem IDs whose cards exist but whose parent rem could not be found during the
// last cache build (orphan-card candidates). Written by Phase 2 of
// loadCardPriorityCache, read by the 'Update all inherited Card Priorities'
// cleanup so it can skip re-scanning to find them.
export const orphanRemIdsKey = 'orphan-rem-ids-key';
// Setting id AND registerCSS id for the table-cell priority badges.
export const showPriorityBandsInTablesId = 'showPriorityBandsInTables';
// Bumped whenever the band→percentile mapping should be recomputed and the band
// stylesheets re-registered (caches warmed at startup, or a badge refresh). Same
// pattern as pdfHighlightBordersReloadKey: registerCSS is index-only, so a
// plugin.track in index.tsx watches this key and re-registers there.
export const priorityBandColorsReloadKey = 'priority-band-colors-reload';
// Per-device opt-in for the band-colour instrumentation: the full band →
// percentile → colour table each stylesheet is built from. Off by default — the
// dump is four tables per re-registration and would swamp the console — but the
// mapping is otherwise invisible, since a badge coloured from the ABSOLUTE
// fallback scale looks exactly like a correctly ranked one. Local, not session,
// so it survives a reload once switched on. Toggled by the
// `toggle-priority-band-logging` command.
export const priorityBandVerboseLogsKey = 'priority-band-verbose-logs';
// Pending priority save job: written by priority_light popup before closing,
// picked up and executed by tracker.ts in the persistent index widget.
export const pendingPrioritySaveKey = 'pendingPrioritySave';
// The card priority a popup just saved, for the queue's displays to show until the
// tracker's card-priority cache write catches up. One small setSession, so it
// survives popup teardown — see lib/card_priority/pending_priority.ts.
export const pendingCardPriorityKey = 'pendingCardPriority';
// Rem ids a priority popup should apply to when opened in batch mode (Opt+P /
// Ctrl+Opt+P over a multi-rem selection, e.g. several table rows). Written by the
// command, read by priority.tsx / priority_light.tsx. Distinct from
// batchPriorityIntervalRemIds, which is the post-extract IncRem-only flow.
export const batchPriorityTargetRemIdsKey = 'batchPriorityTargetRemIds';
// Pending card priority removal job: written by the Priority popup before closing,
// picked up and executed by tracker.ts. Allows instant popup close per fire-and-forget philosophy.
export const pendingCardPriorityRemovalKey = 'pendingCardPriorityRemoval';
// Batch priority+interval save job: written by priority_interval.tsx (popup) before closing,
// picked up by tracker.ts in the persistent index widget. Contains all remIds + the chosen
// priority and interval so the popup can close instantly and let the tracker do all DB writes.
export const pendingIntervalBatchSaveKey = 'pendingIntervalBatchSave';
// Deferred "create IncRem" tail job: written by createRemUnderParent (parent-selector
// popup) right before it opens the priority popup, picked up by tracker.ts in the
// persistent index widget. Contains everything the priority popup does NOT need
// (cache update, pdfextract tag, last-destination memory, bookmark, highlight cleanup)
// so the popup can appear immediately instead of waiting ~3s for these writes. Running
// in the index widget also means the writes survive popup teardown and can be wrapped
// in the plugin_operation_active / incRemBatchActive suppression flags.
export const pendingIncRemCreateTailKey = 'pendingIncRemCreateTail';
// IncRem review jobs (queue Next/Dismiss, Ctrl+D, Reschedule, Execute Repetition, Editor
// Review Timer): the surface appends one here and moves on at once; tracker.ts drains them in
// the persistent index widget. A queue, not a slot, so reviews in quick succession
// cannot overwrite each other. See lib/incremental_rem/review_jobs.ts.
export const pendingReviewJobQueueKey = 'pendingReviewJobQueue';
// Follow-up of 'Transfer Incremental Data to Parent Rem' (cache, bands, host indexes,
// cascade): the command commits both Rems and appends a job here; tracker.ts drains it.
// A queue so transfers in quick succession cannot overwrite each other. See
// lib/incremental_rem/transfer.ts.
export const pendingIncRemTransferTailKey = 'pendingIncRemTransferTail';
// Rem ids that were made Incremental moments ago and whose priority popup is about
// to open (extract-with-priority, Toggle Incremental, the PDF/HTML/video highlight
// "Create IncRem" flows). The popup reads this list once on mount, clears it, and
// echoes the matching ids back in its save job as `foldRemIds` — telling the tracker
// to fold the chosen priority/interval INTO the 'madeIncremental' marker rather than
// appending a separate 'rescheduledInEditor' entry. Cleared on mount so a later
// reschedule of the same rem (Opt+P, Ctrl+J) is still recorded as its own event.
export const creationFoldRemIdsKey = 'creationFoldRemIds';
// Delta queue for quick increase/decrease priority commands.
// Each keypress APPENDS a delta entry here; the tracker drains them all atomically.
// This prevents the last-write-wins race that plagued the single-slot pendingPrioritySaveKey approach.
export const pendingPriorityDeltaQueueKey = 'pendingPriorityDeltaQueue';
export const queueSessionCacheKey = 'queueSessionCache';
export const priorityCalcScopeRemIdsKey = 'priority-calc-scope-rem-ids-key';

// --- Keys for Mobile Light Mode Auto-Switch ---
// Mobile Detection
export const alwaysUseLightModeOnMobileId = 'always-use-light-mode-on-mobile';
export const lastDetectedOSKey = 'last-detected-os';
export const isMobileDeviceKey = 'is-mobile-device'; // Stores whether current device is mobile

// --- Super Light Mode (lib/super_light.ts) ---
// Synced setting: use Super Light Mode on phones.
export const superLightModeOnPhonesId = 'super-light-mode-on-phones';
// Local key, per device: 'auto' | 'always' | 'never'. Overrides the setting on this device.
export const superLightDeviceOverrideKey = 'super-light-device-override';
// Session key: what the index resolved at activation ({ active, reason, os, phone }).
export const superLightStatusKey = 'super-light-status';
/** Light or Full for this run, published by the index (lib/mobileUtils resolveLightMode). */
export const lightModeStatusKey = 'light-mode-status';

// Web Platform Detection
export const alwaysUseLightModeOnWebId = 'alwaysUseLightModeOnWeb';
export const isWebPlatformKey = 'isWebPlatform';
export const lastDetectedPlatformKey = 'lastDetectedPlatform';

//Editor Review Timer
export const editorReviewTimerRemIdKey = 'editor-review-timer-rem-id';
export const editorReviewTimerStartKey = 'editor-review-timer-start';
export const editorReviewTimerIntervalKey = 'editor-review-timer-interval';
export const editorReviewTimerPriorityKey = 'editor-review-timer-priority';
// The slot's priority when the review started. When the slot no longer holds it
// at End Review, the priority was changed elsewhere during the review and that
// newer value wins over the timer's copy.
export const editorReviewTimerPriorityBaseKey = 'editor-review-timer-priority-base';
export const editorReviewTimerRemNameKey = 'editor-review-timer-rem-name';
// The timer's clock is a PAIR: elapsed = accumulated + (now − start), with
// `paused-at` freezing the running segment. Anything adjusting the elapsed time
// must write both, or the widget and the recorder disagree.
export const editorReviewTimerAccumulatedMsKey = 'editor-review-timer-accumulated-ms';
export const editorReviewTimerPausedAtKey = 'editor-review-timer-paused-at';
export const editorReviewTimerOriginKey = 'editor-review-timer-origin';
export const editorReviewTimerDateOverrideKey = 'editor-review-timer-date-override';
export const recoverEditorReviewCommandId = 'recover-editor-review';

export const pdfHighlightColorId = 'pdf-highlight-color'; // Incremental PDF highlight color

export const currentDocumentIdKey = 'current-document-id';
export const popupDocumentIdKey = 'popup-document-id';

// Pending scroll-to-highlight request, picked up by the main-process listener
// in callbacks.ts after a widget triggers `openRemInNewPane`. The widget's
// iframe dies during the layout reorg, so the scroll must run in main-process.
export const pendingScrollRequestKey = 'pending-scroll-request';

// SYNCED: set once the plugin has pinned the "Priority Review Queue" tag Rem to
// the left sidebar, so the pin is offered exactly once per knowledge base. A
// user who unpins it afterwards keeps it unpinned — see
// priority_review_document/sidebar_pin.ts.
export const prqTagSidebarPinnedKey = 'prq-tag-sidebar-pinned';

// Priority Review Graph
export const priorityGraphPowerupCode = 'priority_review_graph';
// Hidden slot on the graph Rem holding that graph's data as serialized JSON.
// Replaces the per-graph synced key `priority_review_graph_data_<remId>`: the
// snapshot belongs to the graph Rem, so storing it there means it is deleted
// with the Priority Review Document instead of being orphaned in plugin storage
// (which has no deletion API — orphans were unreclaimable).
export const priorityGraphDataSlotCode = 'graphData';
export const GRAPH_DATA_KEY_PREFIX = 'priority_review_graph_data_';
// Synced index of every graph Rem ID we've written graph data for. Used to find
// orphaned `GRAPH_DATA_KEY_PREFIX + remId` entries on startup so they can be cleared.
export const REVIEW_GRAPH_INDEX_KEY = 'priority_review_graph_index';

// Priority Graph (document-scope, inline in inc_rem_counter)
export const PRIORITY_GRAPH_DATA_KEY_PREFIX = 'priority_graph_data_';

// Video Extract Powerup
export const videoExtractPowerupCode = 'videoExtract';
/**
 * Session: `{ remId, at }`, the Rem whose notes the queue's local video player
 * shows, refreshed while it's on screen. The editor player widget, which that
 * notes pane hosts too, stays empty for it.
 */
export const localVideoQueueNotesKey = 'local-video-queue-notes';
/**
 * Session: `{ remId, videoId, at }`, a nested Video Extract just opened for
 * review whose video page should open in a pane beside it. Done by the index
 * widget (lib/video_review_bar.ts): the widget that opened the review may not
 * outlive the navigation.
 */
export const pendingVideoPaneKey = 'pending-video-pane';
export const videoExtractUrlSlotCode = 'videoUrl';
export const videoExtractStartSlotCode = 'startTime';
export const videoExtractEndSlotCode = 'endTime';
// A video file on this computer, played from the helper (lib/local_video.ts):
// the library it is in and its path inside it.
export const localVideoPowerupCode = 'localVideo';
export const localVideoLibrarySlotCode = 'library';
export const localVideoPathSlotCode = 'path';
// A local video that explains a flashcard, on the card's own Rem: shown under
// its answer once revealed (widgets/card_video.tsx) and under the Rem's title
// in the editor. Not Incremental. Same slots as the Local Video powerup.
export const cardVideoPowerupCode = 'cardVideo';

// The floating review bar over RemNote's video page (lib/video_review_bar.ts).
export const videoReviewBarIdKey = 'video-review-bar-id';

// IncRem Notes Sidebar (right sidebar widget)
// Stable rem id published by ExtractViewer while a Rem-type IncRem is shown in
// the queue, so the notes sidebar can edit it without depending on
// currentIncrementalRemTypeKey — which the queue clears on every effect-cleanup
// and so races with the sidebar auto-open. Cleared by ExtractViewer on unmount
// and (defensively) by the QueueLoadCard listener in register/events.
export const incremNotesSidebarRemIdKey = 'increm-notes-sidebar-rem-id';
// Opened programmatically by the Reader 📝 button; reads currentIncRemKey directly.
export const incremNotesSidebarWidgetId = 'increm_notes_sidebar';
// Host document ID for highlight IncRems (PDF/HTML source Rem).
// Set by queue.tsx so the sidebar can discover related IncRems without
// re-resolving the action item type.
export const currentHostDocumentIdKey = 'current-host-document-id';

// Source Popup (floating variant) — opened by the `open-source-in-floating`
// command. openFloatingWidget has no contextData param, so the resolved target
// is handed off via session storage, and the live widget id is stashed so the
// QueueLoadCard listener can auto-close it on card advance.
export const sourceFloatingWidgetId = 'pdf_source_floating';
export const sourceFloatingTargetKey = 'source-floating-target';
export const sourceFloatingActiveIdKey = 'source-floating-active-id';
// Where the float was last dragged to (by its header), so the next open lands
// there. Kept in {top, right} form — the iframe can't read the host's width.
export const sourceFloatingPositionKey = 'source-floating-position';
export const sourceFloatingDefaultPosition = { top: 48, right: 24 };


// Convert literal \[..\] / \(..\) / **..** left by PDF text-layer extraction
// into real RemNote rich text (formulas, bold, italic).
export const convertExtractedMarkupCommandId = 'convert-extracted-markup';

// AI transcription of a PDF highlight via the local helper (lib/ai_ocr.ts).
export const aiTranscribeHighlightCommandId = 'ai-transcribe-highlight';
export const restoreHighlightBeforeAiCommandId = 'restore-highlight-before-ai';
// Pin the source passage of the focused Rem's text in the open PDF (lib/source_pins).
export const pinSourceQuoteCommandId = 'pin-source-quote';
export const pinSourceQuotesInTreeCommandId = 'pin-source-quotes-in-tree';
// Find Sources: the passages of the user's library that say what a note says, by meaning
// (lib/find_sources): the command queues a job, the tracker asks the corpus provider
// (find-passages) and posts a notice whose Review button opens the popup; the popup hands
// the accepted passages back to the tracker, which pins them.
export const findSourcesCommandId = 'find-sources';
export const checkStatementCommandId = 'check-statement';
export const askYourSourcesCommandId = 'ask-your-sources';
export const findInterferenceCommandId = 'find-interference';
export const openInCorpusReaderCommandId = 'open-in-corpus-reader';
export const followQueueInCorpusReaderCommandId = 'follow-queue-in-corpus-reader';
export const playPassageInCorpusReaderCommandId = 'play-passage-in-corpus-reader';
export const findFigureInCorpusCommandId = 'find-figure-in-corpus';
export const sendImageToCorpusCommandId = 'send-image-to-corpus';
/** Find Figure in Corpus / Send Image to Corpus: the popups (lib/corpus/figures.ts). */
export const FIND_FIGURE_POPUP = 'find_figure_popup';
export const SEND_IMAGE_POPUP = 'send_image_popup';
// Corpus Figure powerup: marks a "figure Rem", the Rem a figure of the corpus provider is
// pinned to from the notes that name it (lib/corpus/figure_links.ts). Its hidden slot holds
// the provider's lasting name for the figure. One word, so the data-rem-tags slug is certain.
export const corpusFigurePowerupCode = 'corpusFigure';
export const corpusFigurePowerupName = 'CorpusFigure';
export const corpusFigurePowerupSlug = 'corpusfigure';
export const corpusFigureRefSlotCode = 'figureRef';
// The "Figures" Rem of a book's notes, which holds its figure Rems: tagged so CSS can dress it.
export const corpusFiguresListPowerupCode = 'corpusFiguresList';
export const corpusFiguresListPowerupName = 'CorpusFiguresList';
export const corpusFiguresListPowerupSlug = 'corpusfigureslist';
// The child of a figure Rem under which the figure's images are drawn (RemNote gives a plugin
// no place under the root Rem of a reference popup, only under its children).
export const corpusFigureImagesPowerupCode = 'corpusFigureImages';
export const corpusFigureImagesPowerupName = 'CorpusFigureImages';
// Hidden slot of the Images Rem: the provider's ids of the images stored in its text (the fallback copy).
export const corpusFigureStoredSlotCode = 'stored';
// Session storage: true while the provider answers figure requests (the stored images are then hidden).
export const corpusFiguresLiveKey = 'corpusFiguresLive';
/** Synced: figure ref → its figure Rem's id (a shortcut; the powerup is the truth). */
export const corpusFigureRemsKey = 'corpusFigureRems';
/** Synced: false when the suggestion of figure links on opening a document is off. */
export const corpusFigureSuggestKey = 'corpusFigureSuggest';
export const linkFigureMentionsCommandId = 'link-figure-mentions';
export const linkFigureMentionsInTreeCommandId = 'link-figure-mentions-in-tree';
export const toggleFigureSuggestionsCommandId = 'toggle-figure-link-suggestions';
export const LINK_FIGURES_POPUP = 'link_figures_popup';
export const FIGURE_REFERENCE_POPUP = 'figure_reference_popup';
// A figure's image enlarged, in a floating panel that is dragged and resized (opened by a click
// on the image under a figure Rem).
export const FIGURE_VIEW_POPUP = 'figure_view_popup';
// Session storage: the image the figure viewer shows (a floating widget gets no context of its own).
export const corpusFigureViewKey = 'corpusFigureView';
// Over a figure pin in the flashcard queue, where RemNote keeps the click on a reference to
// itself: an unseen spot that takes the click and opens the figure viewer.
export const FIGURE_PIN_HOTSPOT = 'figure_pin_hotspot';
// Session storage: the figure Rem that spot stands over.
export const corpusFigureHotspotKey = 'corpusFigureHotspot';
// The figure a mention being typed names, offered at the caret (Tab pins it).
export const FIGURE_SUGGEST_FLOAT = 'figure_suggest_float';
// Session storage: that offer (a floating widget gets no context of its own).
export const corpusFigureTypedKey = 'corpusFigureTyped';
/** Session key: a popup asks the index widget to open a PDF at a page (registerCorpusOpenPdf). */
export const corpusOpenPdfRequestKey = 'corpusOpenPdfRequest';
export const findSourcesInTreeCommandId = 'find-sources-in-tree';
export const checkStatementsInTreeCommandId = 'check-statements-in-tree';
export const FIND_SOURCES_POPUP = 'find_sources_popup';
export const pendingFindSourcesJobsKey = 'pendingFindSourcesJobs';
export const pendingFindSourcesWritesKey = 'pendingFindSourcesWrites';
/** "AI Note" powerup: an AI-written remark (Find Sources' reason for a passage), shown small and muted (registerAiNoteCSS). */
export const aiNotePowerupCode = 'aiNote';
// Store externally linked images/audio in RemNote itself (lib/localize_media.ts).
export const localizeMediaCommandId = 'localize-external-media';
export const localizeMediaTreeCommandId = 'localize-external-media-tree';

// Logos Bible Software bridge (lib/bridge/logos_bridge.ts + scripts/logos_bridge/).
export const logosBridgeEnabledId = 'logos-bridge-enabled';
export const logosAutoOpenId = 'logos-auto-open';
export const openInLogosCommandId = 'open-in-logos';

// Local Media Bridge (lib/bridge/media_bridge.ts + scripts/media_bridge/): uploads images
// that outside tools (the RemNote MCP) write as http://127.0.0.1:3460 links.
export const mediaBridgeEnabledId = 'media-bridge-enabled';
/** Secret the AI helper requires on /search (its pairing-token file); see lib/rem_search_client.ts. */
export const aiHelperPairingTokenId = 'ai-helper-pairing-token';
// Upscale the focused rem's image with ChatGPT (Codex CLI) through the helper's
// /upscale endpoint, review, replace in place (lib/upscale_image.ts).
export const upscaleImageCommandId = 'upscale-image-chatgpt';
// The same flow with Claude drawing the figure again as an SVG (the helper's redraw_image.py).
export const redrawImageCommandId = 'redraw-image-claude';
export const UPSCALE_IMAGE_POPUP = 'upscale_image_popup';
// Read aloud: the focused rem and its descendants as a spoken script, synthesised by
// the helper's /tts (Gemini or Azure TTS) and added as an audio rem (lib/read_aloud.ts).
export const readAloudCommandId = 'read-aloud';
export const addPronunciationCommandId = 'add-pronunciation';
export const READ_ALOUD_POPUP = 'read_aloud_popup';
export const readAloudTagId = 'read-aloud-tag';
// Read aloud jobs handed off by the popup once the helper has started synthesising: the
// tracker (register/tracker.ts) waits for the audio in the persistent index widget, inserts
// it and reports with a message dialog, so the popup can close at once. A queue, so two
// Generates in quick succession cannot overwrite each other. See lib/read_aloud.ts.
export const pendingReadAloudJobsKey = 'pendingReadAloudJobs';
// Upscale jobs (lib/upscale_image.ts): the command starts them and returns; the tracker
// waits for ChatGPT and posts a notice whose Review button opens the comparison popup.
export const pendingUpscaleJobsKey = 'pendingUpscaleJobs';
// Whole-KB image scans (lib/image_scan.ts): "Tag Rems With Images" / "Remove HasImage
// Tags" on the whole knowledge base run for up to an hour, so the popup queues them here
// and closes; the tracker runs them and reports progress and the result as a notice.
export const pendingImageScanJobsKey = 'pendingImageScanJobs';
// Notices (lib/notice.ts): reports of background work, shown in a floating card instead
// of a popup so they never close the popup the user is working in. Any widget appends to
// this list; the index opens the card while it is non-empty.
export const noticesKey = 'notices';
export const NOTICE_FLOAT = 'notice_float';

// --- Cards on a scheduler other than the Global Default (lib/scheduler_cards.ts) ---
// Synced and per KB: `<prefix>_<kbId>` is the manifest, `<prefix>_<kbId>_<n>` the shards.
export const schedulerCardsKeyPrefix = 'scheduler-cards';

// --- Priority Queue cooling (lib/priority_review_document/cooling*.ts) ---
// The cooling SET is never stored: it is a function of card data, recomputed on
// every refresh. Two keys support it:
//  - a SYNCED, per-KB record of the user's overrides (release now / extend /
//    never cool) — the only cooling state that is a decision rather than a
//    derivation. Shard per KB as `<prefix>_<kbId>`, like the history shards.
//  - a SESSION cache of the last computed verdicts, read by the shields so a
//    cooling Rem cannot set the Priority Shield, and by the Cooling list.
export const coolingOverridesKeyPrefix = 'prq-cooling-overrides';
export const coolingCacheKey = 'prq-cooling-cache';

// --- Priority Queue document (lib/priority_review_document/queue_doc.ts) ---
// A PERSISTENT review document, one per scope, refilled in bursts and drained
// as its entries are reviewed — as opposed to the timestamped snapshot the
// creator popup builds. Same `Priority Review Queue` tag and same title shape
// (so queue-enter detection and scope parsing are unchanged); this powerup is
// what tells the two apart, and its hidden slots hold the document's config.
export const priorityQueuePowerupCode = 'priority_queue_doc';
/** The scope Rem id, or `kb` for the whole knowledge base. */
export const priorityQueueScopeSlotCode = 'scope';
/** How many items a refill tops the document up to. */
export const priorityQueueBurstSlotCode = 'burst';
/** Timestamp (ms) of the last refresh. */
export const priorityQueueLastRefreshSlotCode = 'lastRefresh';
/** Share (0–1) of each burst filled strictly by priority before the lottery. */
export const priorityQueueShieldSliceSlotCode = 'shieldSlice';
export const PRIORITY_QUEUE_KB_SCOPE = 'kb';
export const PRIORITY_QUEUE_DEFAULT_BURST = 25;
/** Default share of each burst filled strictly by priority, before the lottery — the "shield slice". */
export const PRIORITY_QUEUE_SHIELD_SLICE = 0.2;
export const PRIORITY_QUEUE_SHIELD_SLICE_MAX = 0.5;
export const PRIORITY_QUEUE_BURST_MIN = 5;
export const PRIORITY_QUEUE_BURST_MAX = 200;
/** '1' / '0': leave out flashcard Rems inside documents whose Deck Status is Paused. */
export const priorityQueueSkipPausedSlotCode = 'skipPaused';
/** Priority at or below which a paused Rem is kept anyway (0–100). */
export const priorityQueuePausedThresholdSlotCode = 'pausedThreshold';
export const PRIORITY_QUEUE_SKIP_PAUSED = true;
export const PRIORITY_QUEUE_PAUSED_THRESHOLD = 20;
// Queue setting: refresh the Priority Queue document you just practised when
// the session ends, so it is ready before the next Practice.
export const autoRefreshPriorityQueueId = 'auto-refresh-priority-queue';
// Cooling window parameters (lib/priority_review_document/cooling.ts):
//   days = clamp( ceil( interval × fraction ), min, max )
export const coolingIntervalPercentId = 'cooling-interval-percent';
export const coolingMinDaysId = 'cooling-min-days';
export const coolingMaxDaysId = 'cooling-max-days';
// Days a never-reviewed card stays cooling after it was created (0 = off, max 10).
// SuperMemo counts creating an item as its first review; this keeps a card you
// just wrote from being graded while its answer is still in view.
export const coolingNewCardDaysId = 'cooling-new-card-days';
export const COOLING_NEW_CARD_DAYS_MAX = 10;
// Queue setting: skip a card in RemNote's own spaced-repetition queues while its
// Rem is cooling (lib/queue_cooling_skip.ts). The Learn New queue is always covered.
export const coolingInQueuesId = 'cooling-in-queues';
// Queue setting, off by default: the "just created" rule (coolingNewCardDaysId) also skips
// cards in RemNote's spaced-repetition queues. Never in Learn New. Needs coolingInQueuesId on.
export const coolingNewCardsInQueuesId = 'cooling-new-cards-in-queues';
// Queue setting, off by default: new bidirectional concepts practise back → front until that card
// is passed (lib/recognition_first.ts).
export const recognitionFirstId = 'recognition-first';
// How long the back → front card's interval must be before front → back is released. 0 = first pass.
export const recognitionFirstMinDaysId = 'recognition-first-min-days';
// Synced, per KB: Rem id → when Recognition First set it to back → front only.
export const recognitionFirstHeldKeyPrefix = 'recognition-first-held';

// Menu Hub — floating panel holding the Document and Queue menus' actions,
// opened by their "Incremental RemNote…" items (RemNote can't nest plugin
// menu items). Session keys: what it shows (MenuHubTarget) and its live
// widget id. It opens at a marker position that host CSS swaps for a spot
// under the menu's button (openMenuHub in lib/menu_hub_actions.ts).
export const menuHubWidgetId = 'menu_hub';
export const menuHubTargetKey = 'menu-hub-target';
export const menuHubActiveIdKey = 'menu-hub-active-id';
export const menuHubAnchorPosition = { top: 1, left: 1 };

// Search & Browse (plans/implemented/SEARCH_ENGINE_PLAN.md phase 4; lib/search_browse.ts).
export const searchBrowseWidgetId = 'search_browse_floating';
export const searchBrowseFloatIdKey = 'search-browse-float-id'; // session: the open browser's floating widget id
export const searchBrowseRequestKey = 'search-browse-request'; // session: {action: 'expand', at} from the `sb` command
export const searchBrowseAckKey = 'search-browse-ack'; // session: the `at` the browser last acted on
export const savedSearchesKey = 'search-browse-saved'; // synced: SavedSearch[]
export const searchHistoryKey = 'search-browse-history'; // local (per device): last searches, newest first
export const searchBrowseRecentsKeyPrefix = 'search-browse-recents-'; // local (per device) + 'move' | 'tag': picker targets, newest first
export const searchQueuesParentName = 'Search Queues';

// Audio Playlist (lib/audio_playlist.ts; widgets/audio_playlist_float.tsx): the audios
// of a branch, or of the rems carrying a tag, played as one in a floating player.
export const AUDIO_PLAYLIST_FLOAT = 'audio_playlist_float';
export const audioPlaylistBranchCommandId = 'audio-playlist-branch';
export const audioPlaylistTagCommandId = 'audio-playlist-tag';
export const audioPlaylistOpenCommandId = 'audio-playlist-open';
// Session: the playlist asked for (AudioPlaylistRequest), whether the player should be
// on screen (the index opens it, and reopens it when the host closed it), its float id,
// and whether it was playing, so a reopened player carries on.
export const audioPlaylistRequestKey = 'audio-playlist-request';
export const audioPlaylistWantedKey = 'audio-playlist-wanted';
export const audioPlaylistFloatIdKey = 'audio-playlist-float-id';
export const audioPlaylistPlayingKey = 'audio-playlist-playing';
// Synced, per KB (`<prefix>_<kbId>`): positions, speed and recent tags (PlayerState),
// and each file's length in seconds, so a list is measured once.
export const audioPlaylistStateKeyPrefix = 'audio-playlist-state';
export const audioPlaylistDurationsKeyPrefix = 'audio-playlist-durations';

// Extract Editor (lib/extract_editor.ts; widgets/extract_editor_float.tsx): an editable
// DocumentViewer over the queue's read-only Extract Viewer. It is a floating widget
// because an editor inside the queue's own frame cannot keep the focus.
export const EXTRACT_EDITOR_FLOAT = 'extract_editor_float';
// Session: what the editor shows and how big it is (ExtractEditorTarget), and its float id.
export const extractEditorTargetKey = 'extract-editor-target';
export const extractEditorFloatIdKey = 'extract-editor-float-id';
// Session key: a document the Menu Hub sent to another window, until it opens there (see lib/send_to_window.ts).
export const sendToWindowPendingKey = 'send-to-window-pending';
