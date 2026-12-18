/**
 * Single source of truth for Incremental RemNote's user settings: their
 * types, defaults, presentation metadata, and where each one is stored.
 *
 * Every read goes through `getIESetting` / `useIESetting` rather than
 * `plugin.settings.getSetting`, so that:
 *
 * 1. Defaults live in exactly one place (`IE_SETTINGS_DEFAULTS`) instead of
 *    being restated — and sometimes contradicted — at each call site.
 * 2. There is one seam (`readRawSetting`) behind which the storage backend can
 *    change, invisible to the ~70 call sites.
 *
 * ONE STORE. Every setting lives in the plugin's own synced blob and is edited
 * in the IE Settings popup, which can group and layer them properly.
 *
 * Five of them — the performance switches and the Hide-in-Queue integration —
 * used to be left behind in RemNote's plugin settings panel, on the theory that
 * someone chasing a slow plugin would look there first. In practice that split
 * bought nothing (there was no performance problem to chase) and cost the user a
 * second place to look, so v1.0.45 moved them across with the rest. See
 * `SEED_VERSION` v6 in lib/settings_migration.ts.
 *
 * Why the defaults table is load-bearing: `plugin.settings.getSetting` resolves
 * a setting through its *registration record* and reads `defaultValue` off it.
 * For an id that is not currently registered it does not return `undefined` —
 * it throws `TypeError: Cannot read properties of undefined (reading
 * 'defaultValue')`. Settings stop being registered with RemNote once a knowledge
 * base has migrated, so this module is what keeps them readable.
 */
import { RNPlugin, useTrackerPlugin } from '@remnote/plugin-sdk';
import {
  initialIntervalId,
  multiplierId,
  betaSchedulerEnabledId,
  betaFirstReviewIntervalId,
  betaMaxIntervalId,
  ignoreSameDayReviewsId,
  schedulerForDocumentsId,
  schedulerForVideosId,
  schedulerForHighlightsId,
  schedulerForRemsId,
  initialIntervalForDocumentsId,
  initialIntervalForVideosId,
  initialIntervalForHighlightsId,
  initialIntervalForRemsId,
  collapseQueueTopBar,
  statisticsQueueButtonId,
  StatisticsQueueButton,
  defaultPriorityId,
  defaultCardPriorityId,
  priorityStepSizeId,
  priorityEditorDisplayModeId,
  PriorityEditorDisplayMode,
  displayPriorityShieldId,
  deferSpoilerIncRemsId,
  autoRefreshPriorityQueueId,
  coolingIntervalPercentId,
  coolingMinDaysId,
  coolingMaxDaysId,
  coolingNewCardDaysId,
  coolingInQueuesId,
  coolingNewCardsInQueuesId,
  recognitionFirstId,
  recognitionFirstMinDaysId,
  displayWeightedShieldId,
  flashcardBarShieldId,
  FlashcardBarShield,
  displayQueueToolbarPriorityId,
  isolatedQueueModeId,
  IsolatedQueueMode,
  defaultVideoPlayerId,
  DefaultVideoPlayer,
  tidyAutoCaptionsId,
  titleVideoExtractsId,
  autoFocusQueueDashboardId,
  mcScissorsSettingId,
  mcAssertionSheetSettingId,
  hideCardPriorityTagSettingId,
  showLeftBorderForIncRemsSettingId,
  showPriorityBandsInTablesId,
  showDismissedIndicatorSettingId,
  hideDismissedTagSettingId,
  showPinRingIndicatorsSettingId,
  showLinkedAudioIndicatorSettingId,
  markExtraCardDetailSubtreesSettingId,
  enableHideInQueueIntegrationId,
  logosBridgeEnabledId,
  logosAutoOpenId,
  mediaBridgeEnabledId,
  readAloudTagId,
  aiHelperPairingTokenId,
  enableFlashcardPrioritisationId,
  performanceModeId,
  alwaysUseLightModeOnMobileId,
  alwaysUseLightModeOnWebId,
  superLightModeOnPhonesId,
  displayFsrsDsrId,
  fsrsWeightsId,
  fsrsRequestedRetentionId,
  fsrsComparisonWeightsId,
  remnoteEnvironmentId,
  flashcardResponseTimeLimitId,
  titleCaseAcronymsId,
  sourceHighlightColorId,
  findInterferenceModelId,
  pinOtherReaderViewOnCreateIncRemId,
  imageSizeConfirmAboveId,
  HighlightColorName,
  enableMasteryDrillId,
  oldItemThresholdId,
  masteryDrillMinDelayMinutesId,
  masteryDrillHardIntervalPercentId,
  masteryDrillHardMaxDaysId,
  masteryDrillMaxPriorityId,
  disableFinalDrillNotificationId,
  masteryDrillModeId,
  MasteryDrillMode,
  masteryDrillRevealDelayId,
  speedColorModeId,
  SpeedColorMode,
  speedColorRedCpmId,
  speedColorGreenCpmId,
  speedCalibrationPeriodId,
  SpeedCalibrationPeriod,
  speedCalibrationMarginSecondsId,
  showQueueDashboardCurveId,
  ieSettingsValuesKey,
  ieKbSettingsKeyPrefix,
} from './consts';
// Type-only: utils.ts imports getIESetting from this module, so a value import
// here would close a runtime require cycle. `import type` is erased.
import type { PerformanceMode } from './utils';

/**
 * The type of every user setting. Keys are the setting ids as registered with
 * RemNote; adding a setting means adding it here, to `IE_SETTINGS_DEFAULTS` and
 * to `IE_SETTINGS_SCHEMA` (TypeScript enforces all three).
 */
/** A per-type scheduler default: defer to the Default Scheduler, or prevail over it. */
export type SchedulerTypeDefault = 'default' | 'multiplier' | 'curve';

export interface IESettings {
  // Scheduling
  [initialIntervalId]: number;
  [multiplierId]: number;
  [betaSchedulerEnabledId]: boolean;
  [betaFirstReviewIntervalId]: number;
  [betaMaxIntervalId]: number;
  [ignoreSameDayReviewsId]: boolean;
  [schedulerForDocumentsId]: SchedulerTypeDefault;
  [schedulerForVideosId]: SchedulerTypeDefault;
  [schedulerForHighlightsId]: SchedulerTypeDefault;
  [schedulerForRemsId]: SchedulerTypeDefault;
  [initialIntervalForDocumentsId]: string;
  [initialIntervalForVideosId]: string;
  [initialIntervalForHighlightsId]: string;
  [initialIntervalForRemsId]: string;

  // Priority
  [defaultPriorityId]: number;
  [defaultCardPriorityId]: number;
  [priorityStepSizeId]: number;
  [priorityEditorDisplayModeId]: PriorityEditorDisplayMode;

  // Queue display
  [collapseQueueTopBar]: boolean;
  [statisticsQueueButtonId]: StatisticsQueueButton;
  [displayPriorityShieldId]: boolean;
  [deferSpoilerIncRemsId]: boolean;
  [autoRefreshPriorityQueueId]: boolean;
  [coolingIntervalPercentId]: number;
  [coolingMinDaysId]: number;
  [coolingMaxDaysId]: number;
  [coolingNewCardDaysId]: number;
  [coolingInQueuesId]: boolean;
  [coolingNewCardsInQueuesId]: boolean;
  [recognitionFirstId]: boolean;
  [recognitionFirstMinDaysId]: number;
  [displayWeightedShieldId]: boolean;
  [flashcardBarShieldId]: FlashcardBarShield;
  [displayQueueToolbarPriorityId]: boolean;
  [isolatedQueueModeId]: IsolatedQueueMode;
  [defaultVideoPlayerId]: DefaultVideoPlayer;
  [tidyAutoCaptionsId]: boolean;
  [titleVideoExtractsId]: boolean;
  [autoFocusQueueDashboardId]: boolean;
  [mcScissorsSettingId]: boolean;
  [mcAssertionSheetSettingId]: boolean;

  // Editor indicators
  [hideCardPriorityTagSettingId]: boolean;
  [showLeftBorderForIncRemsSettingId]: boolean;
  [showPriorityBandsInTablesId]: boolean;
  [showDismissedIndicatorSettingId]: boolean;
  [hideDismissedTagSettingId]: boolean;
  [showPinRingIndicatorsSettingId]: boolean;
  [showLinkedAudioIndicatorSettingId]: boolean;
  [markExtraCardDetailSubtreesSettingId]: boolean;

  // Integrations / performance
  [enableHideInQueueIntegrationId]: boolean;
  [logosBridgeEnabledId]: boolean;
  [logosAutoOpenId]: boolean;
  [mediaBridgeEnabledId]: boolean;
  [readAloudTagId]: string;
  [aiHelperPairingTokenId]: string;
  [enableFlashcardPrioritisationId]: boolean;
  [performanceModeId]: PerformanceMode;
  [alwaysUseLightModeOnMobileId]: boolean;
  [alwaysUseLightModeOnWebId]: boolean;
  [superLightModeOnPhonesId]: boolean;

  // FSRS
  [displayFsrsDsrId]: boolean;
  [fsrsWeightsId]: string;
  [fsrsRequestedRetentionId]: number;
  [fsrsComparisonWeightsId]: string;

  // Misc
  [remnoteEnvironmentId]: 'beta' | 'www';
  [flashcardResponseTimeLimitId]: number;
  [titleCaseAcronymsId]: string;
  [sourceHighlightColorId]: HighlightColorName;
  [findInterferenceModelId]: 'opus' | 'sonnet';
  [pinOtherReaderViewOnCreateIncRemId]: boolean;
  [imageSizeConfirmAboveId]: number;

  // Mastery Drill
  [enableMasteryDrillId]: boolean;
  [oldItemThresholdId]: number;
  [masteryDrillMinDelayMinutesId]: number;
  [masteryDrillHardIntervalPercentId]: number;
  [masteryDrillHardMaxDaysId]: number;
  [masteryDrillMaxPriorityId]: number;
  [disableFinalDrillNotificationId]: boolean;
  [masteryDrillModeId]: MasteryDrillMode;
  [masteryDrillRevealDelayId]: number;

  // Queue Dashboard
  [speedColorModeId]: SpeedColorMode;
  [speedColorRedCpmId]: number;
  [speedColorGreenCpmId]: number;
  [speedCalibrationPeriodId]: SpeedCalibrationPeriod;
  [speedCalibrationMarginSecondsId]: number;
  [showQueueDashboardCurveId]: boolean;
}

export type IESettingId = keyof IESettings;

/**
 * The default for every setting. register/settings.ts takes its `defaultValue`
 * from this table rather than restating literals, so a registration and its
 * default cannot drift apart.
 */
export const IE_SETTINGS_DEFAULTS: IESettings = {
  [initialIntervalId]: 1,
  [multiplierId]: 1.5,
  [betaSchedulerEnabledId]: false,
  [betaFirstReviewIntervalId]: 5,
  [betaMaxIntervalId]: 30,
  [ignoreSameDayReviewsId]: true,
  [schedulerForDocumentsId]: 'default',
  [schedulerForVideosId]: 'default',
  [schedulerForHighlightsId]: 'default',
  [schedulerForRemsId]: 'default',
  [initialIntervalForDocumentsId]: '',
  [initialIntervalForVideosId]: '',
  [initialIntervalForHighlightsId]: '',
  [initialIntervalForRemsId]: '',

  [defaultPriorityId]: 50,
  [defaultCardPriorityId]: 50,
  [priorityStepSizeId]: 5,
  [priorityEditorDisplayModeId]: 'all',

  [collapseQueueTopBar]: false,
  [statisticsQueueButtonId]: 'hide-phone',
  [displayPriorityShieldId]: true,
  [deferSpoilerIncRemsId]: true,
  [autoRefreshPriorityQueueId]: true,
  [coolingIntervalPercentId]: 5,
  [coolingMinDaysId]: 1,
  [coolingMaxDaysId]: 15,
  [coolingNewCardDaysId]: 1,
  [coolingInQueuesId]: true,
  [coolingNewCardsInQueuesId]: false,
  [recognitionFirstId]: false,
  [recognitionFirstMinDaysId]: 3,
  [displayWeightedShieldId]: true,
  [flashcardBarShieldId]: 'card',
  [displayQueueToolbarPriorityId]: true,
  [isolatedQueueModeId]: 'highlights',
  [defaultVideoPlayerId]: 'plugin',
  [tidyAutoCaptionsId]: true,
  [titleVideoExtractsId]: true,
  [autoFocusQueueDashboardId]: false,
  [mcScissorsSettingId]: true,
  [mcAssertionSheetSettingId]: true,

  [hideCardPriorityTagSettingId]: true,
  [showLeftBorderForIncRemsSettingId]: true,
  [showPriorityBandsInTablesId]: true,
  [showDismissedIndicatorSettingId]: true,
  [hideDismissedTagSettingId]: true,
  [showPinRingIndicatorsSettingId]: false,
  [showLinkedAudioIndicatorSettingId]: false,
  [markExtraCardDetailSubtreesSettingId]: false,

  [enableHideInQueueIntegrationId]: false,
  [logosBridgeEnabledId]: false,
  [logosAutoOpenId]: false,
  [mediaBridgeEnabledId]: false,
  [readAloudTagId]: '',
  [aiHelperPairingTokenId]: '',
  [enableFlashcardPrioritisationId]: false,
  [performanceModeId]: 'light',
  [alwaysUseLightModeOnMobileId]: true,
  [alwaysUseLightModeOnWebId]: true,
  [superLightModeOnPhonesId]: false,

  [displayFsrsDsrId]: true,
  [fsrsWeightsId]: '',
  [fsrsRequestedRetentionId]: 90,
  [fsrsComparisonWeightsId]: '',

  [remnoteEnvironmentId]: 'www',
  [flashcardResponseTimeLimitId]: 180,
  [titleCaseAcronymsId]: '',
  [sourceHighlightColorId]: 'Orange',
  [findInterferenceModelId]: 'opus',
  [pinOtherReaderViewOnCreateIncRemId]: false,
  [imageSizeConfirmAboveId]: 5,

  [enableMasteryDrillId]: false,
  [oldItemThresholdId]: 7,
  [masteryDrillMinDelayMinutesId]: 180,
  [masteryDrillHardIntervalPercentId]: 5,
  [masteryDrillHardMaxDaysId]: 7,
  [masteryDrillMaxPriorityId]: 100,
  [disableFinalDrillNotificationId]: false,
  [masteryDrillModeId]: 'native',
  [masteryDrillRevealDelayId]: 500,

  // Calibrated by default: an absolute cards-per-minute standard says little
  // about a knowledge base whose cards are long extracts or one-word clozes.
  // The two cpm values below stay at the thresholds the dashboard has always
  // used, and are what fixed mode — and the calibrated fallback — apply.
  [speedColorModeId]: 'calibrated',
  [speedColorRedCpmId]: 1.5,
  [speedColorGreenCpmId]: 4,
  [speedCalibrationPeriodId]: 'year',
  [speedCalibrationMarginSecondsId]: 10,
  [showQueueDashboardCurveId]: true,
};

// ---------------------------------------------------------------------------
// Presentation schema
// ---------------------------------------------------------------------------

export type SettingGroupId =
  | 'flashcardPriority'
  | 'scheduling'
  | 'priority'
  | 'queue'
  | 'incrementalVideo'
  | 'priorityQueue'
  | 'editor'
  | 'fsrs'
  | 'masteryDrill'
  | 'queueDashboard'
  | 'performance'
  | 'integrations'
  | 'aiHelper'
  | 'misc';

export interface SettingGroupSpec {
  label: string;
  /** Shown under the group heading in the popup. */
  blurb?: string;
  /**
   * Rendered as a prominent warning box under the group heading, above its
   * settings — for a caveat that applies to every setting in the group and would
   * otherwise have to be repeated on each of them.
   */
  warning?: string;
  /** A docs link at the end of the warning box; `path` is relative to IE_DOCS_BASE_URL. */
  warningLink?: { label: string; path: string };
  /**
   * Page on the docs site, relative to IE_DOCS_BASE_URL, for the feature the
   * whole group configures. Renders a "?" beside the group heading — better
   * than repeating the same link on each of its settings.
   */
  helpPath?: string;
}

/** Display order is the key order here. */
export const IE_SETTING_GROUPS: Record<SettingGroupId, SettingGroupSpec> = {
  flashcardPriority: {
    label: 'Flashcard Prioritisation',
    blurb:
      'Per-flashcard priorities. This is the only part of Incremental RemNote that does ' +
      'heavy background work across your whole knowledge base, so it is opt-in.',
  },
  performance: {
    label: 'Performance',
    blurb: 'How much work the plugin is allowed to do, and where.',
    helpPath: 'Full-Mode-x-Light-Mode/',
  },
  scheduling: {
    label: 'Scheduling',
    blurb: 'How intervals grow between repetitions of an Incremental Rem.',
  },
  priority: {
    label: 'Priority',
    blurb: 'Defaults and editing behaviour for priority values.',
  },
  queue: { label: 'Queue Display', blurb: 'What the queue shows, and holds back, during review.' },
  incrementalVideo: {
    label: 'Incremental Video',
    blurb: 'Which player a video opens in, and how its transcripts are written.',
    helpPath: 'Incremental-Video/',
  },
  priorityQueue: {
    label: 'Priority Queue',
    blurb:
      'The persistent Priority Queue document: when it refreshes, and how long cooling keeps a ' +
      'spoiled Rem out of it.',
    helpPath: 'Priority-Review-Document/',
  },
  editor: { label: 'Editor Indicators', blurb: 'Visual markers on rems in the editor.' },
  fsrs: {
    label: 'FSRS',
    blurb: 'Difficulty / Stability / Retrievability display.',
    helpPath: 'Reviewing-Items-in-the-Queue/#card-stats-fsrs-integration',
    warning:
      'These settings are for DISPLAY AND STATISTICS ONLY. They change what the plugin shows you ' +
      'about a card — they do not schedule anything, and nothing here can move a due date. Your ' +
      'actual scheduling is RemNote\'s, and is configured in RemNote Settings → Schedulers. Set ' +
      'the values below to MATCH what you use there, so the plugin\'s figures describe your real ' +
      'scheduler; changing them here alone only makes the readouts wrong.\n\n' +
      'You can fill the weights and retention automatically: run ' +
      'scripts/export_scheduler_cards.py on your computer, then the command Import RemNote ' +
      'Scheduler Data.',
    warningLink: {
      label: 'How to import your scheduler data',
      path: 'Reviewing-Items-in-the-Queue/#import-scheduler-data',
    },
  },
  masteryDrill: {
    label: 'Mastery Drill',
    blurb: 'Deliberate practice of poorly-rated cards.',
    helpPath: 'Mastery-Drill/',
  },
  queueDashboard: {
    label: 'Queue Dashboard',
    blurb:
      'How the Practiced Queues dashboard reads: the pace at which a speed reading turns red or ' +
      'green, in the live session card, the History Log and the Sessions Summary — and whether ' +
      'the current card\'s forgetting curve is drawn at the top.',
    helpPath: 'History-Queue-Dashboard-and-Mastery-Drill/#speed-colour-coding',
  },
  integrations: { label: 'Integrations', blurb: 'Features ported from other plugins.' },
  aiHelper: {
    label: 'AI Helper & Your Library',
    blurb:
      'The AI helper on this computer (scripts/ai_ocr_helper.py) and what it does with your library: ' +
      'Pin Source Quote, Find Sources, Check Statement, Ask Your Sources and Find Interference. Pair ' +
      'the helper first; the settings of the features that need it, or a corpus provider, appear ' +
      'once those are there.',
    helpPath: 'Desktop-Helpers/',
  },
  misc: { label: 'Other', blurb: '' },
};

/** Documentation site the "?" help links point at. */
export const IE_DOCS_BASE_URL = 'https://hugomarins.github.io/incremental-remnote/';

/**
 * Appended by register/settings.ts to the description of whichever setting it
 * registers LAST, so it lands at the bottom of the plugin's section in RemNote's
 * settings panel.
 *
 * That panel is now only ever populated for the ONE session in which a knowledge
 * base migrates: the registrations exist so the seed can read the values across,
 * and are gone after the next reload. RemNote renders only a title and a
 * description per setting — no heading, no footer, no link of our own — so the
 * tail of the last description is the single spot available to say so.
 */
export const MORE_SETTINGS_POINTER =
  'MOVED: every Incremental RemNote setting now lives in the plugin\'s own settings window — ' +
  'run the "Incremental RemNote: Settings" command from the omnibar (quick code: is). The ' +
  'copies in this panel are the migration reading your existing values across; they disappear ' +
  'after you reload RemNote, and editing them here in the meantime has no effect.';

interface SettingSpecBase {
  title: string;
  description: string;
  /** Saved separately for each knowledge base. See `readRawSetting`. */
  perKnowledgeBase?: boolean;
  group: SettingGroupId;
  /** Takes effect only after RemNote is reloaded. Surfaced as a badge. */
  reloadRequired?: boolean;
  /** Page on the docs site, relative to IE_DOCS_BASE_URL. Renders a "?" link. */
  helpPath?: string;
  /** Rendered as a prominent warning box above the control in the popup. */
  warning?: string;
  /**
   * Hide this setting in the popup unless another setting holds a given value —
   * for parameters that only mean something once the feature they configure is
   * switched on. Purely a display rule: the value is still stored and read
   * normally, so turning the parent back on restores what was configured.
   */
  showWhen?: { id: IESettingId; equals: unknown };
  /**
   * What on this computer the feature needs, beyond the plugin: 'aiHelper' = the AI helper,
   * paired (a pairing token is set); 'corpusSearch' = that, plus a corpus provider that
   * searches by meaning (docs/Corpus-Provider.md). Hidden in the popup until it is there, with
   * a note in the group saying what is missing. A display rule, like `showWhen`.
   */
  requires?: SettingRequirement;
}

export type SettingRequirement = 'aiHelper' | 'corpusSearch';

/** What the popup knows about this computer; `corpusSearch` is undefined until the provider answers. */
export interface SettingEnvironment {
  corpusSearch?: boolean;
}

/** The note shown in a group for settings hidden by their requirement. */
export const REQUIREMENT_NOTES: Record<SettingRequirement, string> = {
  aiHelper: 'appear once the AI helper is paired (the token above)',
  corpusSearch: 'appear once a corpus provider that searches by meaning answers through the paired AI helper',
};

export type SettingSpec =
  | (SettingSpecBase & {
      kind: 'boolean';
      /**
       * Words for the two states, replacing the default On / Off.
       *
       * A toggle reads as a sentence with its title, and some settings have no
       * natural "on". Naming the states directly — Shown / Hidden — keeps the
       * title free of a verb it would otherwise have to negate, which is how a
       * checkbox ends up saying "Hide Forgetting Curve: Off".
       */
      onLabel?: string;
      offLabel?: string;
    })
  | (SettingSpecBase & {
      kind: 'number';
      min?: number;
      max?: number;
      integer?: boolean;
      unit?: string;
    })
  | (SettingSpecBase & { kind: 'string'; placeholder?: string; wide?: boolean })
  | (SettingSpecBase & { kind: 'dropdown'; options: Array<{ value: string; label: string }> });

/**
 * Title, description, control type and tier for every setting. This is what the
 * popup renders and what register/settings.ts registers from — the descriptions
 * used to be duplicated between the two.
 */
const SCHEDULER_TYPE_OPTIONS: Array<{ value: SchedulerTypeDefault; label: string }> = [
  { value: 'default', label: 'Use the Default Scheduler' },
  { value: 'multiplier', label: 'Multiplier' },
  { value: 'curve', label: 'Saturating Curve' },
];

export const IE_SETTINGS_SCHEMA: Record<IESettingId, SettingSpec> = {
  // --- Flashcard prioritisation (the opt-in gate) ---
  [enableFlashcardPrioritisationId]: {
    kind: 'boolean',
    group: 'flashcardPriority',
    reloadRequired: true,
    helpPath: 'Priorities-for-Flashcards/',
    title: 'Enable Flashcard Prioritisation',
    warning:
      'Heavy. Only useful if you create Priority Review Documents for flashcards and review ' +
      'the queue there. If you are in doubt, leave this off — nothing else in the plugin ' +
      'depends on it.',
    description:
      'Turns on per-flashcard priorities: priority inheritance down your document tree, the ' +
      'priority shield, relative percentiles, and flashcards in Priority Review Documents.\n\n' +
      'The cost: enabling it tags flashcard rems with the CardPriority powerup across your entire ' +
      'knowledge base and keeps them in step as you edit. On a large library that means a long ' +
      'initial pass and continuous background work, and RemNote can feel slow until it settles.\n\n' +
      'Everything else — extracts, incremental reading, PDF and video, scheduling, the queue, the ' +
      'Mastery Drill, and priorities on Incremental Rems themselves — works exactly the same with ' +
      'this off.\n\n' +
      'Turning it back off stops all of that work, but the tags already written stay on your rems. ' +
      'The plugin offers to remove them on the next reload; you can also run "Remove CardPriority ' +
      'Tags…" and choose "inherited & default only" at any time. That cleanup is reversible — ' +
      'manual priorities are kept, and the automatic ones are rebuilt by "Update all inherited ' +
      'Card Priorities" if you switch this on again.',
  },

  // --- Scheduling ---
  [initialIntervalId]: {
    kind: 'number',
    group: 'scheduling',
    min: 0,
    integer: true,
    unit: 'days',
    title: 'Initial Interval',
    description:
      'Number of days until the first repetition of a new Incremental Rem, whichever scheduler ' +
      'it uses. On the Multiplier scheduler it is also the interval the following ones grow ' +
      'from: an Initial Interval of 10 with a multiplier of 1.5 gives 10, 15, 23… The ' +
      'Saturating Curve ignores it after the first repetition. The per-type settings below ' +
      'prevail over this one.',
  },
  [initialIntervalForDocumentsId]: {
    kind: 'string',
    group: 'scheduling',
    placeholder: 'Use the Initial Interval',
    title: 'Initial Interval for Documents (PDF / web page)',
    description:
      'Days until the first repetition of Incremental Rems that open a whole PDF or web page. Leave empty to use the Initial Interval above.',
  },
  [initialIntervalForVideosId]: {
    kind: 'string',
    group: 'scheduling',
    placeholder: 'Use the Initial Interval',
    title: 'Initial Interval for Videos',
    description:
      'Days until the first repetition of Incremental Rems that open a whole video. Leave empty to use the Initial Interval above.',
  },
  [initialIntervalForHighlightsId]: {
    kind: 'string',
    group: 'scheduling',
    placeholder: 'Use the Initial Interval',
    title: 'Initial Interval for Highlights and Video Extracts',
    description:
      'Days until the first repetition of highlights that are themselves Incremental Rems (the toolbar toggle) and video extracts. A Rem made with the toolbar\'s "Create Incremental Rem" button is a regular Rem and uses the setting below instead. Leave empty to use the Initial Interval above.',
  },
  [initialIntervalForRemsId]: {
    kind: 'string',
    group: 'scheduling',
    placeholder: 'Use the Initial Interval',
    title: 'Initial Interval for Regular Rems',
    description:
      'Days until the first repetition of every other Incremental Rem — a paragraph, a sentence, a note — including the Rems made from a highlight with the toolbar\'s "Create Incremental Rem" button. Leave empty to use the Initial Interval above.',
  },
  [betaSchedulerEnabledId]: {
    kind: 'boolean',
    group: 'scheduling',
    helpPath: 'IncRem-Scheduler/',
    title: 'Default Scheduler',
    onLabel: 'Saturating Curve',
    offLabel: 'Multiplier',
    description:
      'How Next calculates the following interval. Multiplier: the interval the item is on × ' +
      'its multiplier, so an interval you choose in Reschedule is carried forward. Saturating ' +
      'Curve: intervals depend only on the number of reviews, starting at the First Review ' +
      'Interval and approaching the Max Interval. The per-type settings below prevail over this ' +
      'one, and either can be changed for a single Incremental Rem in the Reschedule and ' +
      'Priority & Interval popups.',
  },
  [multiplierId]: {
    kind: 'number',
    group: 'scheduling',
    min: 1,
    title: 'Multiplier',
    description:
      'Multiplier scheduler: next interval = current interval × multiplier. This is the value ' +
      'suggested for every Incremental Rem; a different one can be set per Rem in the Reschedule ' +
      'and Priority & Interval popups. 1 keeps the interval constant.',
  },
  [betaFirstReviewIntervalId]: {
    kind: 'number',
    group: 'scheduling',
    min: 1,
    integer: true,
    unit: 'days',
    title: 'First Review Interval (Saturating Curve)',
    description:
      'Saturating Curve scheduler: interval assigned after completing the first review. Not to ' +
      'be confused with "Initial Interval", which controls when a new IncRem first appears in ' +
      'the queue, before any review.',
  },
  [betaMaxIntervalId]: {
    kind: 'number',
    group: 'scheduling',
    min: 1,
    integer: true,
    unit: 'days',
    title: 'Max Interval (Saturating Curve)',
    description:
      'Saturating Curve scheduler: upper bound the interval gradually approaches; it will never ' +
      'exceed this value.',
  },
  [ignoreSameDayReviewsId]: {
    kind: 'boolean',
    group: 'scheduling',
    helpPath: 'IncRem-Scheduler/#same-day-reviews',
    title: 'Ignore Same-Day Reviews in Scheduling',
    description:
      'A review on the same day as an earlier one, before the item is due again (an Editor ' +
      'Review, a Chrome Companion session, a second look), keeps the next review date and does ' +
      'not count again: the Saturating Curve counts one review a day, and the Multiplier does not ' +
      'multiply the interval twice. Its time is still recorded. A date or interval you choose ' +
      'yourself always applies.',
  },
  [schedulerForDocumentsId]: {
    kind: 'dropdown',
    group: 'scheduling',
    title: 'Scheduler for Documents (PDF / web page)',
    description:
      'Scheduler used for Incremental Rems that open a whole PDF or web page. Prevails over the ' +
      'Default Scheduler.',
    options: SCHEDULER_TYPE_OPTIONS,
  },
  [schedulerForVideosId]: {
    kind: 'dropdown',
    group: 'scheduling',
    title: 'Scheduler for Videos',
    description:
      'Scheduler used for Incremental Rems that open a whole video. Prevails over the Default ' +
      'Scheduler.',
    options: SCHEDULER_TYPE_OPTIONS,
  },
  [schedulerForHighlightsId]: {
    kind: 'dropdown',
    group: 'scheduling',
    title: 'Scheduler for Highlights and Video Extracts',
    description:
      'Scheduler used for highlights that are themselves Incremental Rems — a PDF or web page ' +
      'highlight tagged with the toolbar toggle — and for video extracts. A Rem made with the ' +
      'toolbar\'s "Create Incremental Rem" button is a regular Rem and follows the setting below ' +
      'instead. Prevails over the Default Scheduler.',
    options: SCHEDULER_TYPE_OPTIONS,
  },
  [schedulerForRemsId]: {
    kind: 'dropdown',
    group: 'scheduling',
    title: 'Scheduler for Regular Rems',
    description:
      'Scheduler used for every other Incremental Rem — a paragraph, a sentence, a note — ' +
      'including the Rems made from a highlight with the toolbar\'s "Create Incremental Rem" ' +
      'button. Prevails over the Default Scheduler.',
    options: SCHEDULER_TYPE_OPTIONS,
  },

  // --- Priority ---
  [defaultPriorityId]: {
    kind: 'number',
    group: 'priority',
    min: 0,
    max: 100,
    integer: true,
    title: 'Default IncRem Priority',
    description: 'Priority given to new Incremental Rems. 0-100, lower = more important.',
  },
  [defaultCardPriorityId]: {
    kind: 'number',
    group: 'priority',
    min: 0,
    max: 100,
    integer: true,
    title: 'Default Card Priority',
    description:
      'Priority for flashcards with no inherited priority. 0-100, lower = more important.',
  },
  [priorityStepSizeId]: {
    kind: 'number',
    group: 'priority',
    min: 1,
    max: 50,
    integer: true,
    title: 'Priority Step Size',
    description:
      'Step used by the quick priority increase/decrease shortcuts (Ctrl+Shift+Up/Down).',
  },
  [priorityEditorDisplayModeId]: {
    kind: 'dropdown',
    group: 'priority',
    title: 'Priority Widget in Editor',
    description:
      'When to show the priority widget in the right-hand margin of each rem in the editor.',
    options: [
      { value: 'all', label: 'Show for IncRem and Cards' },
      { value: 'incRemOnly', label: 'Show only for IncRem' },
      { value: 'disable', label: 'Disable' },
    ],
  },

  // --- Queue ---
  [collapseQueueTopBar]: {
    kind: 'boolean',
    group: 'queue',
    title: 'Collapse Queue Top Bar (IncRem only)',
    description:
      'Frees vertical space during Incremental Rem review by collapsing the queue top bar to a ' +
      'thin strip; hover to reveal it. No effect on regular flashcard turns.',
  },
  [statisticsQueueButtonId]: {
    kind: 'dropdown',
    group: 'queue',
    reloadRequired: true,
    title: 'Statistics Plugin Button in the Queue',
    description:
      'The Statistics plugin (if installed) adds a button to the queue. On a phone it takes a whole ' +
      'row at the top of the card, because RemNote has no toolbar there for it. Hide it on phones ' +
      'only, or everywhere; the command "Open Statistics" still opens it.',
    options: [
      { value: 'show', label: 'Shown' },
      { value: 'hide-phone', label: 'Hidden on phones' },
      { value: 'hide', label: 'Hidden everywhere' },
    ],
  },
  [displayPriorityShieldId]: {
    kind: 'boolean',
    group: 'queue',
    helpPath: 'Prioritization-%26-Sorting/#priority-shield',
    title: 'Display Priority Shield in Queue',
    description:
      'Shows a live status of your highest-priority due items: the Priority Shield (IncRems and ' +
      'cards ranked together) below the answer buttons for IncRems, and the Card Shield plus the ' +
      'Priority Shield in the card priority widget under the flashcard.',
  },
  [deferSpoilerIncRemsId]: {
    kind: 'boolean',
    group: 'queue',
    title: 'Hold Back Spoiler IncRems',
    description:
      'Holds an Incremental Rem back while a flashcard it would give away is still due — ' +
      'either a card on the Rem itself, or a cloze extracted from it with Alt+Z and filed ' +
      'directly underneath it. Reading the extract first would hand you the answer before ' +
      'you grade the card. The IncRem returns to the running once those cards are graded, ' +
      'and is released anyway once nothing else is due. Only applies to the normal queue — ' +
      'Practice All and In Order are unaffected.',
  },
  [autoRefreshPriorityQueueId]: {
    kind: 'boolean',
    group: 'priorityQueue',
    title: 'Refresh the Priority Queues at startup and after each session',
    description:
      'When RemNote starts, once the caches are loaded, refreshes the full-KB Priority Queue; and ' +
      'when you leave the queue after practising any Priority Queue, refreshes that one. Document ' +
      'queues are not refreshed at startup: each waits for its own session. A refresh drains the ' +
      'entries you reviewed and tops the document back up to its fill target, so it is ready ' +
      'before the next Practice. Never runs while a queue is open, and not in Light Mode — refresh ' +
      'from the Priority Queue popup there.',
  },
  [coolingIntervalPercentId]: {
    kind: 'number',
    group: 'priorityQueue',
    min: 0,
    max: 100,
    unit: '% of interval',
    title: 'Cooling: share of the interval',
    description:
      'How long a Rem stays out of the Priority Queue after a card that gives its answer away was ' +
      'reviewed, as a share of the cooled card\u2019s own interval — a mature card waits longer. ' +
      'Rounded up to whole days and kept between the two limits below. 5% means a 100-day card ' +
      'cools for 5 days.',
  },
  [coolingMinDaysId]: {
    kind: 'number',
    group: 'priorityQueue',
    min: 0,
    max: 365,
    integer: true,
    unit: 'days',
    title: 'Cooling: minimum',
    description: 'The shortest cooling window — what a brand-new card gets when its sibling was just reviewed.',
  },
  [coolingMaxDaysId]: {
    kind: 'number',
    group: 'priorityQueue',
    min: 0,
    max: 365,
    integer: true,
    unit: 'days',
    title: 'Cooling: maximum',
    description: 'The longest cooling window, reached by cards with intervals of a year or more at the default share.',
  },
  [coolingNewCardDaysId]: {
    kind: 'number',
    group: 'priorityQueue',
    min: 0,
    max: 10,
    integer: true,
    unit: 'days',
    title: 'Cooling: new cards',
    description:
      'How long a card you just created stays out of the Priority Queue before its first review — ' +
      'SuperMemo counts creating an item as its first repetition, so it is never asked the same day. ' +
      'Counted from the card\u2019s own creation time; 0 turns this off. At most 10 days.',
  },
  [coolingInQueuesId]: {
    kind: 'boolean',
    group: 'priorityQueue',
    helpPath: 'Priority-Review-Document/#cooling-in-remnotes-own-queues',
    title: 'Cooling in RemNote\u2019s queues',
    onLabel: 'All queues',
    offLabel: 'Learn New only',
    description:
      'Where a card of a cooling Rem is skipped. Learn New Cards is always covered. With All queues, ' +
      'RemNote\u2019s spaced-repetition queues are too (a document, the daily queue), with a toast ' +
      'saying why; the card flashes briefly before it goes, stays due, and returns once cooling ends. ' +
      'Practice All Flashcards (shuffled or in order), Card Clusters and Light Mode are left alone. ' +
      'Cards you just created are not skipped there unless the next setting is on.',
  },
  [coolingNewCardsInQueuesId]: {
    kind: 'boolean',
    group: 'priorityQueue',
    helpPath: 'Priority-Review-Document/#cooling-in-remnotes-own-queues',
    title: 'Cooling: where new cards cool',
    onLabel: 'RemNote\u2019s queues too',
    offLabel: 'Priority Queue only',
    description:
      'Where a card you just created is held back for the days set in Cooling: new cards. ' +
      'With RemNote\u2019s queues too, it is also skipped in the spaced-repetition queues ' +
      '(a document, the daily queue), not only kept out of the Priority Queue. Off by default: with it on, ' +
      'the queue of a document you wrote today opens empty. Needs All queues above; ' +
      'Learn New Cards is never affected.',
  },
  [recognitionFirstId]: {
    kind: 'boolean',
    group: 'priorityQueue',
    helpPath: 'Priority-Review-Document/#recognition-first',
    title: 'Recognition First for new concepts',
    description:
      'A new bidirectional concept practises back → front only (description → name) until you pass that ' +
      'card, then both directions. The plugin changes the Rem’s practice direction while it waits, and restores ' +
      'it afterwards. A front → back card that loads first flashes before it goes, and its other direction ' +
      'returns within the hour. Card Clusters are left alone. Turning this off releases every held concept the ' +
      'next time you open a queue.',
  },
  [recognitionFirstMinDaysId]: {
    kind: 'number',
    group: 'priorityQueue',
    helpPath: 'Priority-Review-Document/#recognition-first',
    min: 0,
    max: 365,
    integer: true,
    unit: 'days',
    showWhen: { id: recognitionFirstId, equals: true },
    title: 'Recognition First: release after',
    description:
      'How long the back → front card’s interval must be before front → back is released. ' +
      '0 releases it on the first Good or Easy.',
  },
  [displayWeightedShieldId]: {
    kind: 'boolean',
    group: 'queue',
    helpPath: 'Prioritization-%26-Sorting/#weighted-shield',
    title: 'Display Weighted Priority Shield in Queue',
    description:
      'Shows what fraction of your total priority-weighted workload has been processed. ' +
      'High-priority items carry exponentially more weight (~10× at the top vs the bottom), so ' +
      'processing them gives a bigger boost.',
  },
  [flashcardBarShieldId]: {
    kind: 'dropdown',
    group: 'queue',
    helpPath: 'Prioritization-%26-Sorting/#flashcard-bar-shield',
    showWhen: { id: displayPriorityShieldId, equals: true },
    title: 'Shield Shown on Flashcards',
    description:
      'Which shield the flashcard bar opens with. Click the shield in the bar to switch to the other one; ' +
      'the switch lasts until the queue is closed.',
    options: [
      { value: 'card', label: 'Card Shield (flashcards only)' },
      { value: 'priority', label: 'Priority Shield (IncRems + cards)' },
    ],
  },
  [displayQueueToolbarPriorityId]: {
    kind: 'boolean',
    group: 'queue',
    title: 'Display Priority in Queue Toolbar',
    description:
      'Shows the priority badge of the current flashcard or IncRem at the top right of the queue.',
  },
  [isolatedQueueModeId]: {
    kind: 'dropdown',
    group: 'queue',
    title: 'Use Isolated Card View in Queue for',
    description:
      'Which incremental items default to the isolated card view. Highlights that do not use it ' +
      'appear inside the PDF/HTML reader; regular rems that do not use it appear in full document ' +
      'context. You can always toggle in the queue — this only sets the initial view.',
    options: [
      { value: 'highlights', label: 'Highlights (PDF/HTML)' },
      { value: 'rems', label: 'Regular Rems' },
      { value: 'both', label: 'Both' },
      { value: 'none', label: 'None' },
    ],
  },
  [defaultVideoPlayerId]: {
    kind: 'dropdown',
    group: 'incrementalVideo',
    title: 'Default Player for RemNote Videos',
    description:
      'Which player a video added through RemNote\'s Upload File › YouTube URL opens in, in the ' +
      'queue. The plugin\'s player resumes where you stopped and has speed, extracts and ' +
      'screenshots; RemNote\'s has its transcript, Highlight Moment, AI Tutor and Summary. A ' +
      'button on the card switches between them. Videos saved with the RemNote Clipper always use ' +
      'the plugin\'s player.',
    options: [
      { value: 'plugin', label: "The plugin's player" },
      { value: 'remnote', label: "RemNote's player" },
    ],
  },
  [tidyAutoCaptionsId]: {
    kind: 'boolean',
    group: 'incrementalVideo',
    title: 'Tidy Automatic Captions with Claude',
    description:
      "When a video transcript comes from YouTube's automatic captions, Claude adds punctuation, " +
      'fixes words the recognition clearly got wrong and puts key terms in bold, through the local ' +
      "helper and your own Claude account. The raw text is written first and replaced as it's tidied. " +
      'Captions by the uploader and transcripts made from the audio are left as they are.',
  },
  [titleVideoExtractsId]: {
    kind: 'boolean',
    group: 'incrementalVideo',
    title: 'Title Video Extracts with Claude',
    description:
      'When a Video Extract gets its transcript, Claude reads it and adds a short title after the ' +
      'time range, in the language of the video: "Video Extract [11:40 – 11:57] — …". Through the ' +
      'local helper and your own Claude account. An extract you have renamed is left as it is.',
  },
  [autoFocusQueueDashboardId]: {
    kind: 'boolean',
    group: 'queue',
    helpPath: 'History-Queue-Dashboard-and-Mastery-Drill/#practiced-queues-history-live-dashboard',
    title: 'Auto-focus Queue Dashboard',
    description:
      'Opens the Practiced Queues dashboard in the right sidebar on queue entry, for a live view ' +
      'of the session. PDF IncRems may temporarily steal focus to PDF tabs; the dashboard tab ' +
      'stays available. Does not apply on mobile.',
  },
  [mcScissorsSettingId]: {
    kind: 'boolean',
    group: 'queue',
    helpPath: 'Utilities-Multiple-Choice-Cards/#scissors',
    title: 'Scissors on Multiple-Choice Cards',
    description:
      'Shows a ✂ beside each option of a multiple-choice card. Click it to strike that option ' +
      'through and rule it out before you answer; click again to restore it. Takes effect from ' +
      'the next card.',
  },
  [mcAssertionSheetSettingId]: {
    kind: 'boolean',
    group: 'queue',
    helpPath: 'Utilities-Multiple-Choice-Cards/#answer-sheet',
    title: 'True/False Answer Sheet on Multiple-Choice Cards',
    description:
      'When a multiple-choice question lists statements numbered I., II., III. on their own lines, ' +
      'shows a column with a box per statement beside the question. Click a box to mark it T, again ' +
      'for F, and again to clear it. Takes effect from the next card.',
  },

  // --- Editor indicators ---
  [showLeftBorderForIncRemsSettingId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    title: 'Green Left Border for IncRems',
    description: 'Marks Incremental Rems in the editor, making your extracts easy to spot.',
  },
  [showDismissedIndicatorSettingId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    title: 'Yellow Left Border for Dismissed Rems',
    description:
      'Marks rems dismissed from incremental learning, which keep their preserved history.',
  },
  [hideCardPriorityTagSettingId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    title: 'Hide CardPriority Tag in Editor',
    description:
      'Hides the "CardPriority" powerup tag to reduce clutter. Priority can still be set with Alt+P.',
  },
  [hideDismissedTagSettingId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    title: 'Hide Dismissed Tag in Editor',
    description: 'Hides the "Dismissed" powerup tag to reduce clutter.',
  },
  [showPinRingIndicatorsSettingId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    helpPath: 'Colour-Coding-Reference/#reference-pin-rings',
    title: 'Enable Pin Reference Colour Rings',
    description:
      'Draws a coloured ring around reference pins saying where each one leads: blue for a Rem ' +
      'holding an image, yellow for a PDF/web text highlight, and both colours for a PDF area ' +
      'highlight (a clipped figure). The image states need "Tag Rems With Images" to have been ' +
      'run. With this off, pins are left unmarked — including the priority-band border that the ' +
      'highlight styling would otherwise draw on them.',
  },
  [showLinkedAudioIndicatorSettingId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    helpPath: 'Utilities-Cleaning-Up/#spotting-linked-audio',
    title: 'Mark Audio That Is Only Linked',
    description:
      'Draws a dashed orange outline and a link glyph on an audio player whose file lives on an ' +
      'outside server instead of in RemNote, so it would break if that server moved the file. ' +
      'Run "Store linked images & audio in RemNote" on the Rem to store it; the outline then goes.',
  },
  [markExtraCardDetailSubtreesSettingId]: {
    kind: 'boolean',
    group: 'editor',
    helpPath: 'Colour-Coding-Reference/#quieter-extra-card-details',
    title: 'Mark Extra Card Detail Subtrees for Custom CSS',
    description:
      'For your own Custom CSS: sets --in-extra-card-detail: 1 on every Extra Card Detail Rem ' +
      'and on all the Rems under it in the editor, which RemNote gives no way to select. ' +
      'Style them with @container style(--in-extra-card-detail: 1) { .rem-text { … } }. ' +
      'Changes nothing by itself. Takes effect on the next navigation.',
  },
  [showPriorityBandsInTablesId]: {
    kind: 'boolean',
    group: 'editor',
    reloadRequired: true,
    helpPath: 'Prioritization-%26-Sorting/#priorities-in-tables',
    title: 'Show Priority Badges in Table Cells',
    description:
      'Tables are the one place the priority editor cannot render, so a coloured band badge ' +
      '(e.g. "70s") is drawn in the top-right of each cell instead. Run "Refresh Priority Badges" ' +
      'once to fill in existing rems.',
  },

  // --- FSRS ---
  [displayFsrsDsrId]: {
    kind: 'boolean',
    group: 'fsrs',
    helpPath: 'Reviewing-Items-in-the-Queue/#card-stats-fsrs-integration',
    title: 'Display FSRS DSR Stats (Flashcards)',
    description:
      'Shows calculated FSRS Difficulty / Stability / Retrievability for flashcards in the card ' +
      'info bar. Requires the FSRS v6 scheduler.',
  },
  [fsrsWeightsId]: {
    kind: 'string',
    group: 'fsrs',
    wide: true,
    placeholder: 'w0, w1, … w20 — leave blank for FSRS v6.1.1 defaults',
    title: 'FSRS Global Weights',
    perKnowledgeBase: true,
    description:
      'Comma-separated list of 21 FSRS v6 weights (w0–w20). Paste them from RemNote Settings → ' +
      'Schedulers so the plugin computes the same D/S/R your scheduler does. Leave blank to use ' +
      'the official defaults. Editing them here does not change your scheduler. Saved for this ' +
      'knowledge base only.',
  },
  [fsrsRequestedRetentionId]: {
    kind: 'number',
    group: 'fsrs',
    min: 70,
    max: 99,
    unit: '%',
    helpPath: 'Reviewing-Items-in-the-Queue/#card-stats-fsrs-integration',
    title: 'Requested Retention',
    perKnowledgeBase: true,
    description:
      'The recall probability your RemNote scheduler aims for at review time. Copy the value from ' +
      'RemNote Settings → Schedulers; setting it here does not change what your scheduler asks ' +
      'for. Saved for this knowledge base only.\n\n' +
      'Stability is an interval only at the 90% default: a stricter retention schedules a card ' +
      'sooner than its stability, a looser one later. The card info bar uses this to show the ' +
      'interval you will actually get, and to compute the U-Factor from it.',
  },
  [fsrsComparisonWeightsId]: {
    kind: 'string',
    group: 'fsrs',
    wide: true,
    placeholder: 'w0, w1, … w20 — leave blank for no comparison',
    title: 'FSRS Comparison Weights',
    perKnowledgeBase: true,
    description:
      'A second set of 19 or 21 FSRS weights — say, a fresh optimizer result you are considering. ' +
      'The forgetting curves in the Queue Dashboard and the Flashcard Repetition History then ' +
      'replay each card with these weights too, as faint magenta lines over the real ones, with a ' +
      'one-line summary of stability, due date and next Good interval under both. The chart stays ' +
      'scaled to the Global Weights above. Memory Analytics and FSRS Calibration gain a "Use ' +
      'comparison weights" checkbox that recomputes their tables with this set. Nothing else uses ' +
      'it. Leave blank to hide the comparison. Saved for this knowledge base only.',
  },

  // --- Mastery Drill ---
  [enableMasteryDrillId]: {
    kind: 'boolean',
    group: 'masteryDrill',
    reloadRequired: true,
    title: 'Enable Mastery Drill',
    description:
      'Deliberate practice of the cards you just rated Again or Hard, revisited in the same ' +
      'session once enough time has passed.\n\n' +
      'While enabled, the plugin listens to every flashcard rating and keeps a list of the ones ' +
      'that need drilling, and registers the drill popup, its command and the sidebar ' +
      'notification. Leave it off if you do not use the workflow — none of that work happens then.',
  },
  [oldItemThresholdId]: {
    kind: 'number',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    min: 1,
    integer: true,
    unit: 'days',
    title: 'Old Items Threshold',
    description:
      'Items that have been ready to drill for longer than this trigger a warning in the Mastery ' +
      'Drill. Time spent waiting out a delay does not count.',
  },
  [masteryDrillMinDelayMinutesId]: {
    kind: 'number',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    min: 0,
    integer: true,
    unit: 'minutes',
    title: 'Mastery Drill Minimum Delay',
    description:
      'A card rated Again or Hard will not appear in the drill until this long after its last ' +
      'review, so the same card is not repeated too soon. A card rated Again also waits for the ' +
      "relearning step its scheduler gave it, when that is longer: with a 1-day step, it stays " +
      'out of the drill until it is due. Hard cards with long intervals wait longer (see the two ' +
      'settings below).',
  },
  [masteryDrillHardIntervalPercentId]: {
    kind: 'number',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    min: 0,
    max: 100,
    unit: '% of interval',
    title: 'Hard Cards: Share of the Interval',
    description:
      'A card rated Hard waits for this share of the new interval the rating gave it before it ' +
      'returns to the drill, so you recall it from long-term memory rather than from the review ' +
      'you just did. Never shorter than the Minimum Delay, never longer than the maximum below. ' +
      '5% means a card sent 60 days out waits 3 days. Cards rated Again always use the Minimum ' +
      'Delay (or their relearning step, if longer). 0 gives Hard cards the Minimum Delay too.',
  },
  [masteryDrillHardMaxDaysId]: {
    kind: 'number',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    min: 0,
    max: 365,
    integer: true,
    unit: 'days',
    title: 'Hard Cards: Maximum Delay',
    description:
      'The longest a card rated Hard waits before it returns to the drill, however long its ' +
      'interval. A 1-year card at 5% would wait 18 days; the default 7 days caps it.',
  },
  [masteryDrillMaxPriorityId]: {
    kind: 'number',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    min: 0,
    max: 100,
    integer: true,
    title: 'Mastery Drill Priority Cap',
    description:
      'Only cards with this priority or a more important one (a number this low or lower) go to ' +
      'the drill when you rate them Again or Hard. Lower-priority material is left to its normal ' +
      'schedule. 100 sends every card. Cards already in the drill stay until you rate them.',
  },
  [disableFinalDrillNotificationId]: {
    kind: 'boolean',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    title: 'Disable Mastery Drill Notifications',
    description: 'Stops the Mastery Drill sidebar notification from appearing.',
  },
  [masteryDrillModeId]: {
    kind: 'dropdown',
    group: 'masteryDrill',
    showWhen: { id: enableMasteryDrillId, equals: true },
    title: 'Where the Drill Runs',
    options: [
      { value: 'popup', label: 'Popup (embedded queue)' },
      { value: 'native', label: 'Regular queue' },
    ],
    description:
      'Popup: the drill opens in its own window with an embedded queue. It holds exactly the ' +
      'drill cards, but RemNote shows no plugin widgets inside an embedded queue: no card info ' +
      'bar, and nothing from other plugins such as a context tree or repetition history.\n\n' +
      "Regular queue: the drill runs in RemNote's own Practice queue, so every widget of every " +
      'plugin shows, Card Clusters and keyboard shortcuts work natively, and ratings are recorded ' +
      'like any review. RemNote can only practise whole Rems, though, so the other cards of a ' +
      'drill Rem come up too and the plugin skips them. To keep a skipped card from flashing, each ' +
      'card stays hidden for a moment before it fades in (see Reveal Delay). A skip that lands ' +
      'right after a rating can still show briefly.\n\n' +
      'Skipping a card counts as seeing it, so RemNote may hide ("bury") a drill card whose ' +
      'sibling was skipped and end with "Time to Take a Break". Press Keep Practicing there to ' +
      'get the hidden drill cards; it only affects the drill session.\n\n' +
      'The commands "Mastery Drill (popup)" and "Mastery Drill (regular queue)" start either ' +
      'one regardless of this setting.',
  },
  [masteryDrillRevealDelayId]: {
    kind: 'number',
    group: 'masteryDrill',
    showWhen: { id: masteryDrillModeId, equals: 'native' },
    min: 0,
    max: 2000,
    integer: true,
    unit: 'ms',
    title: 'Reveal Delay (regular-queue drill)',
    description:
      'How long each card stays hidden before it fades in during a regular-queue drill. A card ' +
      'the plugin skips inside this window is never seen. Most skips take under 150 ms; the ones ' +
      'right after a rating can take 600 ms or more. Longer hides more of them, but every card ' +
      'appears that much later. 0 turns the mask off.',
  },

  // --- Queue Dashboard ---
  [speedColorModeId]: {
    kind: 'dropdown',
    group: 'queueDashboard',
    title: 'Speed Colour Thresholds',
    description:
      'What counts as a "red" (slow) or "green" (fast) pace in the dashboard.\n\n' +
      '"Fixed" uses the two cards-per-minute limits below, the same for everyone. "Calibrated" ' +
      'derives them from your own flashcard history instead, so the colours judge you against ' +
      'your usual pace rather than an absolute standard — useful if your material is much ' +
      'heavier or much lighter than average.',
    options: [
      { value: 'fixed', label: 'Fixed cards-per-minute limits' },
      { value: 'calibrated', label: 'Calibrated from my card history' },
    ],
  },
  [speedColorRedCpmId]: {
    kind: 'number',
    group: 'queueDashboard',
    showWhen: { id: speedColorModeId, equals: 'fixed' },
    min: 0.1,
    unit: 'cpm',
    title: 'Red At or Below',
    description:
      'A pace at or below this is drawn fully red; between here and the green limit the colour ' +
      'shifts gradually. Default 1.5 cpm (40 s/card).',
  },
  [speedColorGreenCpmId]: {
    kind: 'number',
    group: 'queueDashboard',
    showWhen: { id: speedColorModeId, equals: 'fixed' },
    min: 0.1,
    unit: 'cpm',
    title: 'Green At or Above',
    description:
      'A pace at or above this is drawn fully green. Must be higher than the red limit. ' +
      'Default 4 cpm (15 s/card).',
  },
  [speedCalibrationPeriodId]: {
    kind: 'dropdown',
    group: 'queueDashboard',
    showWhen: { id: speedColorModeId, equals: 'calibrated' },
    title: 'Calibration Period',
    description:
      'How far back your average seconds-per-card is measured. Every real flashcard repetition ' +
      'in the window counts, capped by the Flashcard Response Time Limit. A shorter window ' +
      'tracks your current form; a longer one is steadier.',
    options: [
      { value: 'ever', label: 'Ever' },
      { value: 'year', label: 'Last 1 year' },
      { value: 'month', label: 'Last 1 month' },
      { value: 'week', label: 'Last 1 week' },
    ],
  },
  [showQueueDashboardCurveId]: {
    kind: 'boolean',
    group: 'queueDashboard',
    helpPath: 'Reviewing-Items-in-the-Queue/#forgetting-curve',
    title: 'Forgetting Curve',
    onLabel: 'Shown',
    offLabel: 'Hidden',
    description:
      'Draws the current card\'s forgetting curve at the top of the Queue Dashboard: its ' +
      'history replayed into the retrievability FSRS predicts, and a forecast of what each ' +
      'answer button would do to it. Hide it if you would rather not see it, or if your cards ' +
      'are not scheduled with FSRS — the curve is drawn from the FSRS settings above, not from ' +
      'the scheduler RemNote runs.',
  },
  [speedCalibrationMarginSecondsId]: {
    kind: 'number',
    group: 'queueDashboard',
    showWhen: { id: speedColorModeId, equals: 'calibrated' },
    min: 0.5,
    unit: 'seconds',
    title: 'Margin Around the Average',
    description:
      'Distance from your average, in seconds per card, at which the colour saturates: average ' +
      'plus this many seconds is fully red, average minus it is fully green, and your average ' +
      'itself sits mid-gradient. A smaller margin makes the dashboard react more sharply to ' +
      'small changes of pace.',
  },

  // --- Performance ---
  [performanceModeId]: {
    kind: 'dropdown',
    group: 'performance',
    reloadRequired: true,
    helpPath: 'Full-Mode-x-Light-Mode/',
    title: 'Performance Mode',
    description:
      '"Light" is recommended for web and mobile. "Full" enables relative priority and the ' +
      'priority shield at a significant computational cost, and is best used in the desktop app.',
    options: [
      { value: 'full', label: 'Full (all features, high resource use)' },
      { value: 'light', label: 'Light (faster, no relative priority/shield)' },
    ],
  },
  [alwaysUseLightModeOnMobileId]: {
    kind: 'boolean',
    group: 'performance',
    reloadRequired: true,
    title: 'Always Use Light Mode on Mobile',
    description:
      'Switches to Light performance mode on iOS and Android, preventing crashes and improving ' +
      'performance. Recommended.',
  },
  [alwaysUseLightModeOnWebId]: {
    kind: 'boolean',
    group: 'performance',
    reloadRequired: true,
    title: 'Always Use Light Mode on Web Browser',
    description:
      'Switches to Light performance mode in the browser, where Full mode can be slow or unstable. ' +
      'Recommended.',
  },
  [superLightModeOnPhonesId]: {
    kind: 'boolean',
    group: 'performance',
    reloadRequired: true,
    title: 'Super Light Mode on Phones',
    description:
      'For large knowledge bases that make the phone app restart during flashcard review. On a ' +
      'phone (iOS or Android, not a tablet) the plugin then keeps no caches at all, shows no ' +
      'Incremental Rems in the queue (the phone queue is for flashcards only) and does almost ' +
      'nothing when a queue opens or closes. Making Rems incremental, priorities, rescheduling ' +
      'and extracts still work in the editor; priorities show as absolute values only, and the ' +
      'lists that cover the whole knowledge base are left for the computer.',
  },
  // --- Integrations ---
  [enableHideInQueueIntegrationId]: {
    kind: 'boolean',
    group: 'integrations',
    reloadRequired: true,
    helpPath: 'Utilities-Queue-Display/#hide-in-queue',
    title: 'Enable Hide-in-Queue Powerups and Commands',
    description:
      'Registers the "Hide in Queue", "Remove from Queue", "No Hierarchy", "Hide Parent" and ' +
      '"Hide Grandparent" powerups and commands inside Incremental RemNote.\n\n' +
      'WARNING: only enable this if you do NOT have the standalone "Hide in Queue" plugin ' +
      'installed — duplicate powerup registration throws a fatal error that breaks this plugin. ' +
      'Uninstall the standalone plugin first, then reload RemNote.\n\n' +
      '"Remove Parent" and "Remove Grandparent" are always registered, since the Cloze and Extract ' +
      'creators depend on them.',
  },
  [logosBridgeEnabledId]: {
    kind: 'boolean',
    group: 'integrations',
    helpPath: 'Logos-Bible-Software-Integration/#setup',
    title: 'Logos Bible Software Bridge',
    description:
      'Receives extracts and reading bookmarks from Logos (macOS) through the local LogosBridge ' +
      'helper (scripts/logos_bridge/build.sh). In Logos: ⌃⌥X extracts the selection under the ' +
      'IncRem you are reviewing, ⌃⌥⇧X does it without asking priority and interval, ⌃⌥B saves ' +
      'the reading position, ⌃⌥N creates an IncRem for the open book (a top-level document tagged ' +
      '#Logos). Leave off unless the helper is installed.',
  },
  [logosAutoOpenId]: {
    kind: 'boolean',
    group: 'integrations',
    showWhen: { id: logosBridgeEnabledId, equals: true },
    helpPath: 'Logos-Bible-Software-Integration/#settings',
    title: 'Open in Logos Automatically',
    description:
      'When an Incremental Rem comes up — in the queue, or when an Editor Review timer starts — ' +
      'run "Open in Logos" for it: Logos comes forward at its bookmark (or, for an extract, at its ' +
      'passage). Incremental Rems with no Logos link are left alone.',
  },
  [mediaBridgeEnabledId]: {
    kind: 'boolean',
    group: 'integrations',
    helpPath: 'Local-Media-Bridge/',
    title: 'Local Media Bridge',
    description:
      'Uploads into RemNote the images that outside tools (such as Claude through the RemNote MCP) ' +
      'write as links to the local media-bridge helper (scripts/media_bridge/media_bridge.py, ' +
      'http://127.0.0.1:3460). Since RemNote 1.29 a file:// image written from outside is never ' +
      'uploaded; this does it, the same way as "Store linked images & audio in RemNote". The helper ' +
      'can also ask the plugin to move rems, remove tags, read out images and make rems Incremental. ' +
      'It also runs "Upscale image with ChatGPT", "Redraw image as SVG with Claude" and "Read aloud", ' +
      'whose commands appear only while this is on. Leave off unless you use the helper.',
  },
  [readAloudTagId]: {
    kind: 'string',
    group: 'integrations',
    showWhen: { id: mediaBridgeEnabledId, equals: true },
    helpPath: 'Local-Media-Bridge/',
    placeholder: 'No tag',
    title: 'Read Aloud: Tag for Audio Rems',
    description:
      'Name of a tag to put on every audio rem that "Read aloud" adds (created if it does not exist). ' +
      'Leave empty for no tag.',
  },
  [aiHelperPairingTokenId]: {
    kind: 'string',
    group: 'aiHelper',
    helpPath: 'Desktop-Helpers/',
    placeholder: 'Not paired',
    wide: true,
    title: 'AI Helper Pairing Token',
    description:
      'Pairs the plugin with the AI helper (scripts/ai_ocr_helper.py, http://127.0.0.1:3457). Every ' +
      'feature that uses the helper needs it: AI transcription, Pin Source Quote, video snapshots and ' +
      'transcripts, the review history archive, Find Rem\'s search and the corpus provider. Print the ' +
      'token with `python3 ai_ocr_helper.py --pairing-token` and paste it here. Without it the helper ' +
      'refuses every request, so no web page can use it.',
  },

  // --- Misc ---
  [remnoteEnvironmentId]: {
    kind: 'dropdown',
    group: 'misc',
    title: 'RemNote Environment',
    description: 'Which RemNote environment links should open documents in.',
    options: [
      { value: 'www', label: 'Regular (www.remnote.com)' },
      { value: 'beta', label: 'Beta (beta.remnote.com)' },
    ],
  },
  [flashcardResponseTimeLimitId]: {
    kind: 'number',
    group: 'misc',
    min: 1,
    integer: true,
    unit: 'seconds',
    title: 'Flashcard Response Time Limit',
    description:
      'Answers taking longer than this (because you walked away, say) are counted only up to this ' +
      'limit in Practiced Queues statistics. Matches RemNote\'s own setting of the same name.',
  },
  [titleCaseAcronymsId]: {
    kind: 'string',
    group: 'misc',
    wide: true,
    placeholder: 'GT, AB, TPB, NORMAM',
    title: 'Title Case Acronyms',
    description:
      'Extra acronyms the Text Case Converter (shift+F3) keeps fully uppercase when it applies ' +
      'Title Case: "arqueação bruta (ab)" becomes "Arqueação Bruta (AB)". Separate them with ' +
      'commas or spaces.\n\n' +
      'Words already written in capitals are preserved without being listed here; the list is ' +
      'what restores them after a pass through lowercase. Common maritime, institutional and ' +
      'technical acronyms (GT, IMO, SOLAS, PDF…) are built in. Entries win over the ' +
      'article/preposition rules, so a two-letter entry that is also a word — "SE", "NO" — will ' +
      'capitalise every occurrence of it.',
  },
  [sourceHighlightColorId]: {
    kind: 'dropdown',
    group: 'aiHelper',
    requires: 'aiHelper',
    title: 'Source Highlight Colour',
    description:
      'Colour of the highlights the plugin creates when it pins the source of a passage ' +
      '(Pin Source Quote, and the AI study tools) — in a PDF, a saved web article, or a PDF\'s ' +
      'Text Reader view. A passage that already has a highlight is pinned to that highlight, ' +
      'which keeps its own colour.\n\n' +
      'With pin rings on, a pin to a PDF page is ringed yellow and a pin to an HTML source ' +
      '(web article or Text Reader) purple, so the two pins of one passage are told apart.',
    options: [
      { value: 'Orange', label: 'Orange' },
      { value: 'Yellow', label: 'Yellow' },
      { value: 'Red', label: 'Red' },
      { value: 'Green', label: 'Green' },
      { value: 'Blue', label: 'Blue' },
      { value: 'Purple', label: 'Purple' },
    ],
  },
  [findInterferenceModelId]: {
    kind: 'dropdown',
    group: 'aiHelper',
    requires: 'corpusSearch',
    title: 'Find Interference: Claude Model',
    description:
      'The model that reads the passages Find Interference finds and names what your note could ' +
      'be confused with (through the AI helper and your Claude subscription). Opus judges the ' +
      'subtle cases best (the same frame with another value, a divergence of one word); Sonnet is ' +
      'faster and lighter on your usage.',
    options: [
      { value: 'opus', label: 'Opus (best judgment)' },
      { value: 'sonnet', label: 'Sonnet (faster)' },
    ],
  },
  [pinOtherReaderViewOnCreateIncRemId]: {
    kind: 'boolean',
    group: 'aiHelper',
    requires: 'aiHelper',
    title: 'Create IncRem: Also Pin the Other PDF View',
    description:
      'When a PDF also has a Text Reader version, Create Incremental Rem pins the passage in both ' +
      'views: besides the pin to the highlight you extracted, the new Rem gets a pin to the same ' +
      'passage in the other view — the Text Reader for a PDF-page highlight, the PDF page for a ' +
      'Text Reader highlight. That view\'s highlight is reused when one already covers the passage, ' +
      'and created (in the Source Highlight Colour) when not.\n\n' +
      'Needs the local AI helper running. If it is not, or the passage cannot be found in the other ' +
      'view, the Rem is created as usual with its single pin.',
  },
  [imageSizeConfirmAboveId]: {
    kind: 'number',
    group: 'misc',
    min: 0,
    integer: true,
    unit: 'images',
    title: 'Cycle Image Size: Ask Above',
    description:
      'Cycle Image Size shows its confirmation before resizing more images than this at once. ' +
      '0 asks every time. It always asks before changing images you have sized yourself.',
  },
};

/** Ids in a stable display order: by group, in `IE_SETTING_GROUPS` order. */
export const IE_SETTING_IDS_BY_GROUP: Array<{ group: SettingGroupId; ids: IESettingId[] }> =
  (Object.keys(IE_SETTING_GROUPS) as SettingGroupId[]).map((group) => ({
    group,
    ids: (Object.keys(IE_SETTINGS_SCHEMA) as IESettingId[]).filter(
      (id) => IE_SETTINGS_SCHEMA[id].group === group
    ),
  }));

/**
 * Every setting the plugin owns — i.e. every one stored in the synced blob,
 * which since v1.0.45 is all of them. Kept as a named list because the migration
 * uses it both to decide what to seed and to prune keys that are no longer
 * settings at all.
 */
export const IE_MANAGED_SETTING_IDS: IESettingId[] =
  Object.keys(IE_SETTINGS_SCHEMA) as IESettingId[];

// ---------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------

/**
 * Coerces whatever the backend handed back into the setting's declared type,
 * falling back to the default when it cannot.
 *
 * Note the `??` rather than the `||` that most call sites used before: `0` is a
 * legal priority (the scale is 0-100) and `''` is the legal "use FSRS defaults"
 * value, and both are falsy. `||` silently replaced them with the default.
 */
function coerce<K extends IESettingId>(id: K, raw: unknown): IESettings[K] {
  const fallback = IE_SETTINGS_DEFAULTS[id];
  if (raw === undefined || raw === null) {
    return fallback;
  }
  if (typeof fallback === 'number') {
    // Number settings can come back as a string (or NaN) when the user clears
    // the field in RemNote's settings panel.
    const n = typeof raw === 'number' ? raw : Number(raw);
    return (Number.isFinite(n) ? n : fallback) as IESettings[K];
  }
  if (typeof fallback === 'boolean') {
    return Boolean(raw) as IESettings[K];
  }
  return raw as IESettings[K];
}

export function kbSettingsKey(kbId: string): string {
  return `${ieKbSettingsKeyPrefix}_${kbId}`;
}

/**
 * Which KB this session is in. Memoised because RemNote gives each KB its own
 * plugin instance (see `currentKbId` in card_priority/slot_access.ts), and so a
 * setting read costs one bridge call. Failures aren't kept.
 */
let kbScopeMemo: { kbId: string; isMain: boolean } | null = null;

async function getKbScope(plugin: RNPlugin): Promise<{ kbId: string; isMain: boolean } | null> {
  if (kbScopeMemo) return kbScopeMemo;
  try {
    const [kb, isMain] = await Promise.all([
      plugin.kb.getCurrentKnowledgeBaseData(),
      plugin.kb.isPrimaryKnowledgeBase(),
    ]);
    if (kb?._id) kbScopeMemo = { kbId: kb._id, isMain: !!isMain };
    return kbScopeMemo;
  } catch {
    return null;
  }
}

/** For tests, which change KB within one process. */
export function resetKbScopeMemo(): void {
  kbScopeMemo = null;
}

/**
 * The one place that talks to a settings backend.
 *
 * Reads hit the synced blob, or the KB's own key for a `perKnowledgeBase` setting
 * (synced storage is shared by all of an account's KBs, so the blob can't hold
 * them). A missing key means "no opinion" and resolves to the default, which is
 * what lets a changed default still reach users who never customised that setting.
 *
 * RemNote's own registrations are deliberately NOT consulted, even during the
 * one session in which they still exist: the blob is authoritative from the
 * moment the seed writes it, and a fallback read would let a stale panel value
 * override an edit made in the popup.
 */
async function readRawSetting(plugin: RNPlugin, id: IESettingId): Promise<unknown> {
  if (IE_SETTINGS_SCHEMA[id].perKnowledgeBase) {
    const scope = await getKbScope(plugin);
    if (scope) {
      const own = await plugin.storage.getSynced<Partial<IESettings>>(kbSettingsKey(scope.kbId));
      if (own && id in own) return own[id];
      // The shared blob's value predates per-KB settings, and it is treated as the
      // main KB's. A secondary KB that saved nothing of its own gets the default,
      // not the main KB's weights.
      if (!scope.isMain) return undefined;
    }
  }
  const values = await plugin.storage.getSynced<Partial<IESettings>>(ieSettingsValuesKey);
  return values ? values[id] : undefined;
}

/**
 * Reads one setting, typed, with its default applied.
 *
 * @param plugin Plugin instance. Pass the reactive one inside a tracker if the
 *   caller should re-run when the setting changes.
 * @param id Setting id.
 */
export async function getIESetting<K extends IESettingId>(
  plugin: RNPlugin,
  id: K
): Promise<IESettings[K]> {
  return coerce(id, await readRawSetting(plugin, id));
}

/**
 * Reads several settings in one go. Convenience for call sites that used to
 * fire a `Promise.all` of `getSetting` calls.
 */
export async function getIESettings<K extends IESettingId>(
  plugin: RNPlugin,
  ids: readonly K[]
): Promise<{ [P in K]: IESettings[P] }> {
  const values = await Promise.all(ids.map((id) => getIESetting(plugin, id)));
  const out = {} as { [P in K]: IESettings[P] };
  ids.forEach((id, i) => {
    out[id] = values[i] as IESettings[K];
  });
  return out;
}

/**
 * Writes a setting.
 *
 * A value equal to the default is *removed* rather than stored, so that editing
 * a default later still reaches everyone who has not deliberately diverged from
 * it. A `perKnowledgeBase` setting is written to this KB's key only.
 */
export async function setIESetting<K extends IESettingId>(
  plugin: RNPlugin,
  id: K,
  value: IESettings[K]
): Promise<void> {
  const scope = IE_SETTINGS_SCHEMA[id].perKnowledgeBase ? await getKbScope(plugin) : null;
  if (scope) {
    const key = kbSettingsKey(scope.kbId);
    const own = { ...((await plugin.storage.getSynced<Partial<IESettings>>(key)) || {}) };
    if (JSON.stringify(value) === JSON.stringify(IE_SETTINGS_DEFAULTS[id])) {
      delete own[id];
    } else {
      own[id] = value;
    }
    await plugin.storage.setSynced(key, own);
    if (!scope.isMain) return;
    // Otherwise the old value in the blob would come back after a reset to default.
    const shared = await plugin.storage.getSynced<Partial<IESettings>>(ieSettingsValuesKey);
    if (shared && id in shared) {
      const { [id]: _moved, ...rest } = shared;
      await plugin.storage.setSynced(ieSettingsValuesKey, rest);
    }
    return;
  }

  const values = {
    ...((await plugin.storage.getSynced<Partial<IESettings>>(ieSettingsValuesKey)) || {}),
  };
  if (JSON.stringify(value) === JSON.stringify(IE_SETTINGS_DEFAULTS[id])) {
    delete values[id];
  } else {
    values[id] = value;
  }
  await plugin.storage.setSynced(ieSettingsValuesKey, values);
}

/** Restores a setting to its default by removing it from the blob. */
export async function resetIESetting(plugin: RNPlugin, id: IESettingId): Promise<void> {
  await setIESetting(plugin, id, IE_SETTINGS_DEFAULTS[id]);
}

/**
 * React hook form, reactive: the component re-renders whenever the setting
 * changes. Returns `undefined` only while the first read is in flight.
 *
 * Use this — rather than `useIESetting` — wherever the code must distinguish
 * "not loaded yet" from "loaded, and it happens to equal the default". That
 * matters when a decision taken during the loading frame is not revisited: the
 * default would be treated as the user's answer and stick.
 */
export function useIESettingOptional<K extends IESettingId>(
  id: K
): IESettings[K] | undefined {
  return useTrackerPlugin(async (rp) => await getIESetting(rp, id), [id]);
}

/**
 * React hook form. Same reactivity, but substitutes the default for the loading
 * frame so callers never handle `undefined`. Right for display toggles, where
 * rendering the default for one frame is harmless.
 */
export function useIESetting<K extends IESettingId>(id: K): IESettings[K] {
  const value = useIESettingOptional(id);
  return value === undefined ? IE_SETTINGS_DEFAULTS[id] : value;
}

/**
 * Whether a setting should be shown, given the current values. Settings with no
 * `showWhen` are always shown.
 */
export function isSettingVisible(
  id: IESettingId,
  values: IESettings | undefined,
  env?: SettingEnvironment
): boolean {
  if (env && !requirementMet(id, values, env)) return false;
  const dep = IE_SETTINGS_SCHEMA[id].showWhen;
  if (!dep) return true;
  // Nothing loaded yet: show everything rather than flash rows in and out.
  if (!values) return true;
  return JSON.stringify(values[dep.id]) === JSON.stringify(dep.equals);
}

/**
 * Whether what a setting `requires` is there: the helper paired (a token is set), and for
 * 'corpusSearch' the provider's answer too (hidden while it is still unknown).
 */
export function requirementMet(id: IESettingId, values: IESettings | undefined, env: SettingEnvironment): boolean {
  const need = IE_SETTINGS_SCHEMA[id].requires;
  if (!need) return true;
  if (!values) return true;
  const paired = !!String(values[aiHelperPairingTokenId] ?? '').trim();
  if (!paired) return false;
  return need === 'aiHelper' || env.corpusSearch === true;
}

/**
 * Settings hidden right now because they depend on `id` holding a different
 * value, grouped by the value each needs.
 *
 * Grouped rather than flat because a setting can gate others in both directions
 * — one group shown only while a switch is off, another only while it is on —
 * and the popup's hint has to name the right direction.
 */
export function hiddenDependentsOf(
  id: IESettingId,
  values: IESettings | undefined
): Array<{ requires: unknown; ids: IESettingId[] }> {
  const byRequired = new Map<string, { requires: unknown; ids: IESettingId[] }>();
  for (const other of Object.keys(IE_SETTINGS_SCHEMA) as IESettingId[]) {
    const dep = IE_SETTINGS_SCHEMA[other].showWhen;
    if (dep?.id !== id || isSettingVisible(other, values)) continue;
    const key = JSON.stringify(dep.equals);
    const entry = byRequired.get(key) ?? { requires: dep.equals, ids: [] };
    entry.ids.push(other);
    byRequired.set(key, entry);
  }
  return [...byRequired.values()];
}
