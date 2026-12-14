import {
  renderWidget,
  usePlugin,
  useRunAsync,
  useTrackerPlugin,
  WidgetLocation,
} from '@remnote/plugin-sdk';
import { withHoverTips } from '../components/HoverTipLayer';
import React, { useEffect, useState } from 'react';
import { Reader } from '../components/Reader';
import { VideoViewer } from '../components/Video';
import { VideoExtractViewer } from '../components/VideoExtractViewer';
import { LocalVideoViewer } from '../components/LocalVideoViewer';
import { NativeVideoViewer } from '../components/NativeVideoViewer';
import { ExtractViewer } from '../components/ExtractViewer';
import { IsolatedCardViewer } from '../components/IsolatedCardViewer';
import { remToActionItemType } from '../lib/incremental_rem';
import {
  incrementalQueueActiveKey,
  queueIncRemShownKey,
  shouldHideIncEverythingKey,
  currentIncrementalRemTypeKey,
  activeHighlightIdKey,
  isolatedQueueModeId,
  IsolatedQueueMode,
  defaultVideoPlayerId,
  DefaultVideoPlayer,
  powerupCode,
  currentHostDocumentIdKey,
} from '../lib/consts';
import { setCurrentIncrementalRem } from '../lib/incremental_rem';
import { safeRemTextToString } from '../lib/pdfUtils';
import { getRemReadPoint } from '../lib/remReadPoint';
import { startIncRemEngagement, endIncRemEngagement } from '../lib/queue_session';
import { useIESettingOptional } from '../lib/settings';

type ViewMode = 'isolated' | 'context';

export function QueueComponent() {
  const plugin = usePlugin();
  const [viewMode, setViewMode] = useState<ViewMode | undefined>(undefined);
  const [sourceDocName, setSourceDocName] = useState<string | undefined>();
  const [showSpark, setShowSpark] = useState(false);

  const ctx = useRunAsync(
    async () => plugin.widget.getWidgetContext<WidgetLocation.Flashcard>(),
    []
  );

  // All hooks must run before any early return — keep this block above the
  // `if (!ctx?.remId) return null` guard further down.
  const remAndType = useTrackerPlugin(
    async (rp) => {
      if (!ctx?.remId) return undefined;
      const rem = await rp.rem.findOne(ctx.remId);
      if (!rem) {
        console.log('[QueueComponent] remAndType: rem not found for', ctx.remId);
        return null;
      }
      const result = await remToActionItemType(rp, rem);
      console.log('[QueueComponent] remAndType resolved:', {
        ctxRemId: ctx.remId,
        type: result?.type,
        remId: result?.rem?._id,
        hasExtract: !!(result as any)?.extract,
      });
      return result;
    },
    [ctx?.remId]
  );

  // Optional form on purpose: the effect that turns this into `viewMode` runs
  // once and never revisits (it bails on `viewMode !== undefined`), so seeing the
  // default during the loading frame would lock in the wrong view.
  const isolatedMode = useIESettingOptional(isolatedQueueModeId);
  const isolatedDefaultForHighlight = isolatedMode === 'highlights' || isolatedMode === 'both';
  const isolatedDefaultForRem = isolatedMode === 'rems' || isolatedMode === 'both';

  // Hybrid IncRems (a full-document PDF/HTML reading source AND their own outline
  // content): offer a Reader ↔ Outline toggle when the IncRem also has a read
  // point set on one of its descendants. This lets the user flip to the outline
  // (with read-point emphasis + auto-scroll) without leaving the queue or
  // re-tagging. The `#extractviewer` tag remains the explicit way to default a
  // hybrid to the ExtractViewer instead.
  const incRemRem = useTrackerPlugin(
    async (rp) => (ctx?.remId ? await rp.rem.findOne(ctx.remId) : null),
    [ctx?.remId]
  );
  const offerOutlineToggle = useTrackerPlugin(
    async (rp) => {
      if (!ctx?.remId) return false;
      const t = remAndType?.type;
      if (t !== 'pdf' && t !== 'html') return false; // full-document reading types only
      const entry = await getRemReadPoint(rp, ctx.remId);
      return !!entry?.highlightId;
    },
    [ctx?.remId, remAndType?.type]
  ) ?? false;
  // false = Reader (default), true = Outline (ExtractViewer). Reset on card change.
  const [outlineView, setOutlineView] = useState(false);
  useEffect(() => { setOutlineView(false); }, [ctx?.remId]);

  // RemNote video Rems can play in the plugin's player or RemNote's: the
  // setting picks one per card, and the card's switch button overrides it.
  const defaultVideoPlayer = useIESettingOptional(defaultVideoPlayerId);
  const [videoPlayer, setVideoPlayer] = useState<DefaultVideoPlayer | null>(null);
  useEffect(() => { setVideoPlayer(null); }, [ctx?.remId]);
  // Undefined while the setting loads: render nothing rather than the wrong player.
  const activeVideoPlayer = videoPlayer ?? defaultVideoPlayer;

  // This hook signals the component's state.
  useEffect(() => {
    plugin.storage.setSession(incrementalQueueActiveKey, true);
    return () => {
      plugin.storage.setSession(incrementalQueueActiveKey, false);
    };
  }, [plugin]);

  // Drive PracticedQueues IncRem count + time from explicit mount/unmount of
  // this widget rather than the QueueLoadCard heuristic. Mount = engagement
  // starts (count++ unless this is a queue→editor handoff). Unmount or remId
  // change = engagement ends (accumulated time is added to the session).
  useEffect(() => {
    if (!ctx?.remId) return;
    startIncRemEngagement(plugin, ctx.remId);
    return () => {
      endIncRemEngagement(plugin);
    };
  }, [ctx?.remId, plugin]);

  // Says which Incremental Rem the queue has just put on screen, once per mount. Follow the
  // Queue in the Corpus Reader goes by it: QueueLoadCard names no Rem on an IncRem turn.
  useEffect(() => {
    if (!ctx?.remId) return;
    plugin.storage.setSession(queueIncRemShownKey, { remId: ctx.remId, at: Date.now() });
  }, [ctx?.remId, plugin]);

  useEffect(() => {
    // The true identity of the incremental item in the queue is ALWAYS ctx.remId.
    // remAndType tells us WHAT to display, but ctx.remId tells us WHO we are.
    const incrementalRemId = ctx?.remId;
    setCurrentIncrementalRem(plugin, incrementalRemId);

    const resolvedType = remAndType?.type;
    plugin.storage.setSession(currentIncrementalRemTypeKey, resolvedType);

    // For highlights, we still need to identify the specific extract.
    const activeHighlight = (resolvedType === 'pdf-highlight' || resolvedType === 'html-highlight')
      ? (remAndType as any).extract?._id
      : null;
    plugin.storage.setSession(activeHighlightIdKey, activeHighlight);

    // Publish the host document ID (PDF/HTML source Rem) so the notes sidebar
    // can discover related IncRems for highlight types.
    const hostDocId = (resolvedType === 'pdf-highlight' || resolvedType === 'html-highlight'
      || resolvedType === 'pdf' || resolvedType === 'html')
      ? remAndType!.rem._id
      : null;
    plugin.storage.setSession(currentHostDocumentIdKey, hostDocId);

    console.log('[QueueComponent] useEffect publishing session signals:', {
      incrementalRemId,
      resolvedType,
      activeHighlight,
      hostDocId,
      remAndTypeIsNull: remAndType === null,
      remAndTypeIsUndefined: remAndType === undefined,
    });

    if (remAndType === null) {
      plugin.queue.removeCurrentCardFromQueue(false);
    }

    return () => {
      console.log('[QueueComponent] useEffect CLEANUP - clearing hostDocId + remType');
      plugin.storage.setSession(currentHostDocumentIdKey, null);
      plugin.storage.setSession(currentIncrementalRemTypeKey, undefined);
    };
  }, [ctx?.remId, remAndType, plugin]);

  const shouldRenderEditorForRemType = useRunAsync(async () => {
    if (remAndType?.type !== 'rem') {
      return false;
    }
    const widgetsAtLocation = (
      await plugin.widget.getWidgetsAtLocation(WidgetLocation.Flashcard, remAndType.rem._id)
    ).filter((w) => w.pluginId !== 'incremental-everything');
    return widgetsAtLocation.length === 0;
  }, [remAndType?.type, remAndType?.rem?._id, plugin]);

  useEffect(() => {
    const shouldHide = remAndType?.type === 'rem' && !shouldRenderEditorForRemType;
    plugin.storage.setSession(shouldHideIncEverythingKey, shouldHide);
    return () => {
      plugin.storage.setSession(shouldHideIncEverythingKey, false);
    };
  }, [remAndType?.type, shouldRenderEditorForRemType, plugin]);

  // Track if this Rem still has the incremental powerup.
  // When a user presses "Dismiss", the powerup is removed and we should proactively advance.
  const hasIncrementalPowerup = useTrackerPlugin(async (rp) => {
    if (!ctx?.remId) return true; // Default true while loading to prevent premature skips
    const rem = await rp.rem.findOne(ctx.remId);
    if (!rem) return false;
    return await rem.hasPowerup(powerupCode);
  }, [ctx?.remId]);

  // If the powerup goes missing while we're mounted, immediately advance the queue.
  useEffect(() => {
    if (hasIncrementalPowerup === false) {
      plugin.queue.removeCurrentCardFromQueue(true);
    }
  }, [hasIncrementalPowerup, plugin]);

  // Reset view mode when switching to a new rem.
  // The default view mode is computed once `remAndType` and the user setting
  // have resolved, in the effect below — so we clear it here.
  useEffect(() => {
    setViewMode(undefined);
    setSourceDocName(undefined);
  }, [ctx?.remId]);

  // Load source document name for highlights
  useEffect(() => {
    const loadSourceDocName = async () => {
      if (remAndType?.type === 'pdf-highlight' || remAndType?.type === 'html-highlight') {
        const docRem = remAndType.rem;
        if (docRem?.text) {
          const name = await safeRemTextToString(plugin, docRem.text);
          setSourceDocName(name.slice(0, 50) + (name.length > 50 ? '...' : ''));
        }
      }
    };
    loadSourceDocName();
  }, [remAndType, plugin]);

  // The isolated card view is supported for highlights AND regular rems.
  // The user setting controls the DEFAULT view; the user can always toggle.
  const isHighlightType = remAndType?.type === 'pdf-highlight' || remAndType?.type === 'html-highlight';
  const isRemType = remAndType?.type === 'rem';
  const supportsIsolated = isHighlightType || isRemType;

  // Initialize viewMode once we know the item type and the setting has loaded.
  useEffect(() => {
    if (viewMode !== undefined) return;
    if (!remAndType || isolatedMode === undefined) return;
    if (!supportsIsolated) {
      setViewMode('context');
      return;
    }
    const defaultIsolated = isHighlightType
      ? isolatedDefaultForHighlight
      : isolatedDefaultForRem;
    setViewMode(defaultIsolated ? 'isolated' : 'context');
  }, [viewMode, remAndType, isolatedMode, supportsIsolated, isHighlightType, isolatedDefaultForHighlight, isolatedDefaultForRem]);

  const shouldShowIsolated = viewMode === 'isolated' && supportsIsolated;

  // Trigger a single spark when entering context view for items that support isolated view
  useEffect(() => {
    if (viewMode === 'context' && supportsIsolated) {
      setShowSpark(true);
      const timer = setTimeout(() => setShowSpark(false), 1800);
      return () => clearTimeout(timer);
    }
    setShowSpark(false);
  }, [viewMode, supportsIsolated]);

  // A phone-sized queue. There a plain Rem's "Back to isolated view" goes into the
  // Extract Viewer's header instead of floating above it, which kept 48 px free.
  const [narrow, setNarrow] = useState(() => window.innerWidth > 0 && window.innerWidth < 520);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth > 0 && window.innerWidth < 520);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const backInHeader = narrow && isRemType && viewMode === 'context';

  // AFTER ALL HOOKS, NOW you can return early
  if (!ctx?.remId) return null;

  // If the powerup is gone, this widget should NOT be rendering anything that covers the flashcard.
  if (hasIncrementalPowerup === false) return null;

  if (remAndType?.type === 'rem' && !shouldRenderEditorForRemType) return null;

  // Get the rem to display in isolated view (highlights and rems)
  const getIsolatedRem = () => {
    if (!remAndType) return null;
    if (isHighlightType) {
      return (remAndType as any).extract;
    }
    if (isRemType) {
      return remAndType.rem;
    }
    return null;
  };

  const isolatedRem = getIsolatedRem();

  return (
    <div className="incremental-everything-element" style={{ height: '100%' }}>
      <div className="box-border p-2" style={{ height: `100vh`, position: 'relative' }}>
        {viewMode === 'context' && supportsIsolated && !backInHeader && (
          <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 10 }}>
            <style>{`
              .inc-back-btn {
                --inc-spark-strong: rgba(96, 165, 250, 0.50);
                --inc-spark-faint: rgba(96, 165, 250, 0);
              }
              @media (prefers-color-scheme: dark) {
                .inc-back-btn {
                  --inc-spark-strong: rgba(110, 231, 183, 0.70);
                  --inc-spark-faint: rgba(110, 231, 183, 0);
                  color: var(--rn-clr-content-primary, #e2e8f0);
                  border-color: var(--rn-clr-border-primary, #334155);
                  background-color: var(--rn-clr-background-secondary, #0f172a);
                }
              }
              @keyframes incSpark {
                0% { box-shadow: 0 0 0 0 var(--inc-spark-strong, rgba(96,165,250,0.45)); }
                70% { box-shadow: 0 0 0 14px var(--inc-spark-faint, rgba(96,165,250,0)); }
                100% { box-shadow: 0 0 0 0 var(--inc-spark-faint, rgba(96,165,250,0)); }
              }
            `}</style>
            <button
              className="inc-back-btn"
              onClick={() => setViewMode('isolated')}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: `1px solid var(--rn-clr-border-primary, #e2e8f0)`,
                backgroundColor: 'var(--rn-clr-background-primary, #ffffff)',
                color: 'var(--rn-clr-content-secondary, #475569)',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
                boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                animation: showSpark ? 'incSpark 1.5s ease-out 1' : 'none'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--rn-clr-background-tertiary, #f1f5f9)';
                e.currentTarget.style.borderColor = 'var(--rn-clr-border-secondary, #cbd5e1)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--rn-clr-background-primary, #ffffff)';
                e.currentTarget.style.borderColor = 'var(--rn-clr-border-primary, #e2e8f0)';
              }}
            >
              ← Back to isolated view
            </button>
          </div>
        )}
        {offerOutlineToggle && (
          <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 10 }}>
            <button
              onClick={() => setOutlineView((v) => !v)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: `1px solid var(--rn-clr-border-primary, #e2e8f0)`,
                backgroundColor: 'var(--rn-clr-background-primary, #ffffff)',
                color: 'var(--rn-clr-content-secondary, #475569)',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
                boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--rn-clr-background-tertiary, #f1f5f9)';
                e.currentTarget.style.borderColor = 'var(--rn-clr-border-secondary, #cbd5e1)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--rn-clr-background-primary, #ffffff)';
                e.currentTarget.style.borderColor = 'var(--rn-clr-border-primary, #e2e8f0)';
              }}
              title={outlineView
                ? 'Switch back to the PDF/HTML reader'
                : 'Switch to the outline view to see your notes and the read point (without leaving the queue)'}
            >
              {outlineView ? '📄 Read document' : '📑 View outline'}
            </button>
          </div>
        )}
        {!remAndType ? null : shouldShowIsolated && isolatedRem ? (
          <IsolatedCardViewer
            rem={isolatedRem}
            plugin={plugin}
            sourceDocumentName={isHighlightType ? sourceDocName : undefined}
            sourceDocumentId={isHighlightType ? remAndType.rem._id : undefined}
            sourceType={remAndType.type}
            onViewInContext={supportsIsolated ? () => setViewMode('context') : undefined}
          />
        ) : remAndType.type === 'pdf' ||
          remAndType.type === 'html' ||
          remAndType.type === 'pdf-highlight' ||
          remAndType.type === 'html-highlight' ? (
          // Hybrid toggle: flip a PDF/HTML reading card to its outline (read-only
          // ExtractViewer on the IncRem) when the user has chosen the outline view.
          offerOutlineToggle && outlineView && incRemRem ? (
            <ExtractViewer rem={incRemRem} plugin={plugin} />
          ) : (
            <Reader actionItem={remAndType} queueIncRemId={ctx?.remId} />
          )
        ) : remAndType.type === 'youtube' ? (
          !remAndType.nativeAvailable ? (
            <VideoViewer actionItem={remAndType} />
          ) : activeVideoPlayer === undefined ? null : activeVideoPlayer === 'remnote' ? (
            <NativeVideoViewer
              actionItem={remAndType}
              url={remAndType.url}
              onSwitchPlayer={() => setVideoPlayer('plugin')}
            />
          ) : (
            <VideoViewer actionItem={remAndType} onSwitchPlayer={() => setVideoPlayer('remnote')} />
          )
        ) : remAndType.type === 'youtube-highlight' ? (
          // An extract opens in the plugin's player, which stops at its end,
          // whatever the default player for whole videos.
          remAndType.nativeAvailable && videoPlayer === 'remnote' ? (
            <NativeVideoViewer
              actionItem={remAndType}
              url={remAndType.url}
              segment={{ start: remAndType.startTime, end: remAndType.endTime }}
              extractId={remAndType.extract._id}
              onSwitchPlayer={() => setVideoPlayer('plugin')}
            />
          ) : (
            <VideoExtractViewer
              actionItem={remAndType}
              onSwitchPlayer={remAndType.nativeAvailable ? () => setVideoPlayer('remnote') : undefined}
            />
          )
        ) : remAndType.type === 'local-video' || remAndType.type === 'local-video-highlight' ? (
          <LocalVideoViewer actionItem={remAndType} />
        ) : remAndType.type === 'video' ? (
          <NativeVideoViewer actionItem={remAndType} />
        ) : remAndType.type === 'rem' ? (
          <ExtractViewer
            rem={remAndType.rem}
            plugin={plugin}
            headerAction={
              backInHeader ? (
                <button
                  onClick={() => setViewMode('isolated')}
                  title="Back to isolated view"
                  style={{
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--rn-clr-border-primary, #e2e8f0)',
                    backgroundColor: 'var(--rn-clr-background-primary, #ffffff)',
                    color: 'var(--rn-clr-content-secondary, #475569)',
                    fontSize: 11,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                >
                  ← Isolated
                </button>
              ) : undefined
            }
          />
        ) : null}
      </div>
    </div>
  );
}

renderWidget(withHoverTips(QueueComponent));
