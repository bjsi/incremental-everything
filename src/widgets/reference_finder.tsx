import { renderWidget, usePlugin, useRunAsync, WidgetLocation, RemType, SelectionType, RICH_TEXT_FORMATTING, BuiltInPowerupCodes, MoveUnit } from '@remnote/plugin-sdk';
import { withHoverTips } from '../components/HoverTipLayer';
import { useState, useRef, useEffect, useCallback } from 'react';
import { resolveRemTextForBreadcrumb, buildAncestorBreadcrumb } from '../lib/richTextRemRefs';
import { sanitizeRichTextForSetText, isHintNode } from '../lib/richTextSanitize';
import { remHasImage } from '../lib/image_scan';
import { aliasesWithIds, aliasIdForText, aliasTextOf } from '../lib/rem_aliases';
import { canonFig, searchSeeds } from '../lib/reference_search_seeds';
import { HelperSearchResult, pickViaHelper, searchViaHelper, usesQuerySyntax } from '../lib/rem_search_client';
import { useFloatingWidgetDrag, FloatingPosition } from '../lib/floating_widget_drag';

// Report each step of the alias-id resolution as a toast. Off by default: the
// picker's console lives in its own widget iframe, so toasts are the only
// diagnosis that reaches the user without re-scoping DevTools — but they are
// noise in daily use. Flip to true when re-testing alias insertion (e.g. after
// RemNote answers on how a plugin should obtain an alias's id).
const ALIAS_REPAIR_DEBUG = false;

// ---------------------------------------------------------------------------
// Find & Insert Reference
//
// RemNote's built-in reference search seeds candidates per token with a cap.
// When every token in a rem's name is high-frequency (e.g. "Navegação Interior",
// "mar territorial"), the exact-name concept never makes the candidate cut, so
// you literally cannot find it by typing its name — even though it exists and
// is referenced many times. (See the debug widget's "Search / Linkage
// Diagnostics" for the full investigation.)
//
// This picker sidesteps that: it searches EACH typed token separately (the
// distinctive token reliably returns the rem), unions the results, keeps only
// rems whose name contains all tokens, and floats exact-name matches to the
// top. Then it inserts a reference at the cursor via editor.insertRichText.
//
// Aliases: RemNote's built-in `[[` search also matches a rem by its aliases
// (the Aliases built-in powerup). We do too — when a result's primary name
// doesn't contain every typed token, we consult `rem.getAliases()` and match
// against each alias. A match is surfaced with the alias text, and picking it
// inserts a reference whose `aliasId` points at the matched alias, so the
// reference renders the alias text (exactly like RemNote's own behaviour).
// ---------------------------------------------------------------------------

const normalize = (s: string) => s.normalize('NFC').trim().toLowerCase();

// RemNote marks cloze membership with a `cId` key on each rich-text element
// (including rem-reference elements). To keep an inserted reference INSIDE a
// cloze instead of breaking it, we stamp the surrounding cloze's id onto it.
const CLOZE_KEY = 'cId';

// First cloze id found among a span of rich text (used for selected text).
function findClozeId(rt: any): string | undefined {
  if (!Array.isArray(rt)) return undefined;
  for (const el of rt) {
    if (el && typeof el === 'object' && typeof (el as any)[CLOZE_KEY] === 'string') {
      return (el as any)[CLOZE_KEY];
    }
  }
  return undefined;
}

// Editor caret-offset width of one element. Text contributes its length;
// RemNote counts a rem reference as width 2; other inline nodes as 1.
function elementWidth(el: any): number {
  if (typeof el === 'string') return el.length;
  if (el?.i === 'm' || el?.i === 'x') return (el.text ?? '').length;
  if (el?.i === 'q') return 2;
  return 1;
}

// Cloze id at a collapsed caret offset. A caret sitting on a boundary counts as
// inside the cloze if either adjacent element is clozed.
function clozeIdAtOffset(rt: any, offset: number): string | undefined {
  if (!Array.isArray(rt)) return undefined;
  let pos = 0;
  let prevCId: string | undefined;
  for (const el of rt) {
    const w = elementWidth(el);
    const cId = el && typeof el === 'object' ? (el as any)[CLOZE_KEY] : undefined;
    if (offset === pos) return cId ?? prevCId;
    if (offset > pos && offset < pos + w) return cId;
    pos += w;
    prevCId = cId;
  }
  return prevCId; // caret at the very end of the text
}
// Accent/diacritic-insensitive fold so "navegacao interior" matches
// "Navegação Interior". Decompose, drop combining marks, lowercase.
const fold = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

// canonFig: "Figure" = "Fig" = "Fig." in matching (lib/reference_search_seeds).

/** How many hits to ask the helper for; each one costs bridge calls to show. */
const HELPER_LIMIT = 100;

/** Children shown for a scope with an empty box; each one costs bridge calls too. */
const CHILDREN_LIMIT = 50;

/**
 * A Rem the search is narrowed to (hierarchical search, as in RemNote's own and in
 * Search & Browse's Move / Tag picker): Tab enters the highlighted result, Shift+Tab
 * goes back up one level, Backspace in an empty box returns to the whole KB.
 */
interface Scope {
  id: string;
  name: string;
}

/**
 * A hidden property row (a slot value: text is one reference to the property, the
 * value in the back), told apart without the helper's `ie` flag, which the SDK does
 * not expose. Only for the children list when the helper is off.
 */
function looksLikePropertyRow(r: any): boolean {
  const t = r?.text;
  return (
    Array.isArray(t) &&
    t.length === 1 &&
    t[0] && typeof t[0] === 'object' && t[0].i === 'q' &&
    Array.isArray(r.backText) && r.backText.length > 0
  );
}

/** Which engine answered, and a line to show under the box when there is something to say. */
interface EngineNote {
  helper: boolean;
  message?: string;
  tone?: 'info' | 'error';
}

function engineNoteFor(result: HelperSearchResult, query: string): EngineNote {
  switch (result.status) {
    case 'ok':
      return { helper: true };
    case 'query-error':
      return result.error.kind === 'index-building'
        ? { helper: false, tone: 'info', message: `${result.error.message} Searching the words meanwhile.` }
        : { helper: false, tone: 'error', message: `${result.error.message} Searching the words instead.` };
    case 'unpaired':
      return {
        helper: false,
        message:
          'The AI helper is running but not paired, so this is RemNote\'s search. Paste its token in the plugin settings (AI Helper Pairing Token).',
      };
    default:
      return usesQuerySyntax(query)
        ? {
            helper: false,
            message:
              'and, or, -word, "phrases", in:, tag:, is: and the other search keys need the AI helper on the desktop. Searching the words instead.',
          }
        : { helper: false };
  }
}

interface Candidate {
  id: string;
  name: string;
  normName: string;
  type: number;
  times: number;
  score: number; // lower is better
  backText: string;
  breadcrumb: string;
  // True when the rem is a PDF highlight. Its RemType is DEFAULT_TYPE like any
  // plain rem, so the badge would say nothing about what it actually is —
  // resolved in Phase 2 (bounded to the rows we show) and shown as its own badge.
  isPdfHighlight?: boolean;
  // True when the rem carries an image in its own text or back text — the same
  // predicate the HasImage powerup is applied by ("Tag Rems With Images"), read
  // straight off the rich text instead of through the tag: it costs nothing (no
  // extra lookup, unlike the PDF-highlight probe above) and it is right even for
  // rems that have never been scanned, or whose image was added or removed since
  // they were.
  hasImage?: boolean;
  // Set when the rem matched via one of its aliases rather than its primary
  // name. `aliasText` is what we display and insert; `aliasId` stamps the
  // reference so it renders the alias text and links back to this rem.
  aliasId?: string;
  aliasText?: string;
  // The matched alias's own rich text: the fallback for recovering its id
  // through getOrCreateAliasWithText() when the search found none.
  aliasRichText?: any;
}

function ReferenceFinder() {
  const plugin = usePlugin();
  const ctx = useRunAsync(
    async () => await plugin.widget.getWidgetContext<WidgetLocation.FloatingWidget>(),
    []
  );
  const floatingWidgetId = ctx?.floatingWidgetId;
  const widgetInstanceId = (ctx as any)?.widgetInstanceId as string | undefined;

  // The picker starts hidden while we measure the viewport and (if needed) flip
  // to the left of the caret, so the user never sees it jump. Revealed once
  // positioning settles — or immediately if measurement can't run.
  const [positioned, setPositioned] = useState(false);
  const positionedRef = useRef(false);
  // Max height for the results list, capped to the space available on whichever
  // side (below/above the caret) we open on, so a long list scrolls instead of
  // spilling off-screen. Set during positioning; 320 is the default cap.
  const [listMaxHeight, setListMaxHeight] = useState(320);
  // Our current host position, kept in step with every placement below so the
  // header can drag us from wherever we settled. Null until first measured.
  const positionRef = useRef<FloatingPosition | null>(null);
  const onHeaderPointerDown = useFloatingWidgetDrag(plugin, floatingWidgetId, positionRef);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState(0);
  const [conceptsOnly, setConceptsOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  // Which engine answered, and anything to say about it (lib/rem_search_client.ts).
  const [engineNote, setEngineNote] = useState<EngineNote>({ helper: false });
  // True when the picker was opened over selected text. Gates the "pin at end"
  // hint in the footer so the key list stays short in the ordinary case.
  const [openedFromSelection, setOpenedFromSelection] = useState(false);
  // Hierarchical search: the Rems the search is narrowed to, outermost first.
  const [scopes, setScopes] = useState<Scope[]>([]);
  const scope = scopes[scopes.length - 1] ?? null;
  // With a scope and an empty box the list shows its children; how many it has.
  const [childrenTotal, setChildrenTotal] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const reqIdRef = useRef(0);
  // The rem the picker was triggered from, captured by the command before focus
  // moved into this widget. Excluded from results (a rem can't reference itself).
  const sourceRemIdRef = useRef<string>('');

  // Round outer edge / kill the filled square behind our corners. renderWidget
  // mounts us inside the iframe on a container that carries RemNote's default
  // (square, themed) background — our rounded panel then reveals that fill at the
  // corners ("squared outside, rounded inside"; a light square even in dark mode
  // is the un-themed canvas showing through). Make the document AND every
  // wrapper element transparent, excluding our own panel (marked data-rf-panel)
  // and its descendants so they keep their backgrounds.
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `
      html, body {
        background: transparent !important;
        margin: 0 !important;
        padding: 0 !important;
        color-scheme: light dark;
      }
      body *:not([data-rf-panel]):not([data-rf-panel] *) {
        background-color: transparent !important;
      }
    `;
    document.head.appendChild(style);
    return () => { style.remove(); };
  }, []);

  // Focus once we're actually visible — a visibility:hidden input can't take
  // focus, so focusing before the position settles would be a no-op. Select any
  // seeded query text so it can be overwritten immediately.
  useEffect(() => {
    if (!positioned) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (el.value) el.select();
  }, [positioned]);

  useEffect(() => {
    (async () => {
      const src = await plugin.storage.getSession<string>('reference-finder-source-rem');
      sourceRemIdRef.current = typeof src === 'string' ? src : '';
    })();
  }, [plugin]);

  // Seed the box with selected text handed off by the command (if any), then
  // select it so the user can immediately overwrite or refine it.
  useEffect(() => {
    (async () => {
      const init = await plugin.storage.getSession<string>('reference-finder-initial-query');
      await plugin.storage.setSession('reference-finder-initial-query', '');
      if (typeof init === 'string' && init.trim()) {
        // A seeded query means the command found selected text, which is exactly
        // when "pin at end" is worth offering — it's the mode that leaves that
        // selection alone.
        setOpenedFromSelection(true);
        setQuery(init.trim());
        requestAnimationFrame(() => inputRef.current?.select());
      }
    })();
  }, [plugin]);

  // Let Enter / arrow keys / Tab reach this widget instead of the editor.
  useEffect(() => {
    if (!floatingWidgetId) return;
    plugin.window
      .stealKeys(floatingWidgetId, ['Enter', 'ArrowUp', 'ArrowDown', 'Escape', 'Tab'])
      .catch(() => {/* best-effort; arrows/Enter still work inside the input */});
  }, [floatingWidgetId, plugin]);

  // Keep the picker on-screen. The command opens us with our LEFT edge at the
  // caret and our top just below it; near the right or bottom edge of the window
  // that pushes our panel off-screen and RemNote doesn't clamp it. Neither the
  // command sandbox nor this widget iframe can read the host window size from the
  // DOM (innerWidth is the iframe's own size and cross-origin reads throw). The
  // one host-coordinate signal we DO get is plugin.widget.getDimensions, so we
  // measure geometrically:
  //   1. read where we were placed (left edge = the caret).
  //   2. briefly anchor our RIGHT + BOTTOM edges to the viewport and read back —
  //      rect.right / rect.bottom are then the true viewport width / height.
  //   3. flip LEFT of the caret if we'd overflow the right edge; flip ABOVE the
  //      caret if the fully-expanded panel wouldn't fit below (mirrors RemNote's
  //      selection search, which opens upward once the anchor passes mid-screen).
  // All of this runs while the panel is hidden, so there's no visible jump.
  useEffect(() => {
    if (!floatingWidgetId || !widgetInstanceId || positionedRef.current) return;
    let cancelled = false;
    const reveal = () => {
      if (cancelled || positionedRef.current) return;
      positionedRef.current = true;
      setPositioned(true);
    };
    (async () => {
      const MARGIN = 8;
      const GAP = 6; // matches the caret offset the command opens us with
      // Non-list chrome (header + input + footer + paddings/gaps). Subtracted
      // from the space on the chosen side to size the scrollable results list.
      const CHROME = 130;
      const LIST_CAP = 320; // never grow the list beyond this even with room
      // getDimensions is typed for a number but getWidgetContext hands back a
      // string id; coerce, and fall back to the raw value if it isn't numeric.
      const numId = Number(widgetInstanceId);
      const instId: any = Number.isFinite(numId) ? numId : widgetInstanceId;
      // The caret rect handed over by the command (host coordinates) — lets us
      // flip above precisely. Falls back to values derived from our placement.
      let caret: { top: number; bottom: number; left: number; right: number } | null = null;
      try { caret = (await plugin.storage.getSession('reference-finder-caret')) ?? null; } catch { /* ignore */ }
      // Original placement; captured up front so we can restore it if a later
      // step throws mid-measurement.
      let orig: { top: number; left: number } | undefined;
      try {
        const placed = await plugin.widget.getDimensions(instId);
        if (cancelled) return;
        const anchorLeft = placed.left;
        const width = placed.width || 680;
        // The command opened us at top = caret.bottom + GAP.
        const caretBottom = caret?.bottom ?? (placed.top - GAP);
        const caretTop = caret?.top ?? (caretBottom - 24);
        orig = { top: Math.round(placed.top), left: Math.round(anchorLeft) };
        positionRef.current = orig;

        // Measure the viewport by pinning our right+bottom edges to it, then
        // reading back: rect.right / rect.bottom equal the true viewport size.
        await plugin.window.setFloatingWidgetPosition(floatingWidgetId, { right: 0, bottom: 0 });
        await new Promise((r) => setTimeout(r, 16)); // let the host relayout
        const pinned = await plugin.widget.getDimensions(instId);
        if (cancelled) return;
        const viewportWidth = pinned.right;
        const viewportHeight = pinned.bottom;

        // Horizontal: flip to the left of the caret if we'd overflow the right.
        let left = anchorLeft;
        if (viewportWidth > 0 && anchorLeft + width > viewportWidth - MARGIN) {
          left = Math.max(MARGIN, Math.min(anchorLeft - width, viewportWidth - width - MARGIN));
        }

        // Vertical: open below the caret, but flip above once the caret passes
        // the vertical midpoint (more room above than below) — mirrors RemNote's
        // selection search, which opens upward even just below mid-screen. When
        // flipping we anchor our BOTTOM just above the caret so the list grows up.
        const spaceBelow = viewportHeight - caretBottom;
        const spaceAbove = caretTop;
        const flipUp = viewportHeight > 0 && spaceAbove > spaceBelow;
        const vertical = flipUp
          ? { bottom: Math.max(MARGIN, Math.round(viewportHeight - caretTop + GAP)) }
          : { top: Math.round(caretBottom) + GAP };

        // Cap the results list to the room available on the chosen side so a long
        // list scrolls instead of running off-screen.
        if (viewportHeight > 0) {
          const sideSpace = flipUp ? spaceAbove : spaceBelow;
          const listMax = Math.max(120, Math.min(LIST_CAP, Math.round(sideSpace - CHROME - MARGIN - GAP)));
          if (!cancelled) setListMaxHeight(listMax);
        }

        const settled = { left: Math.round(left), ...vertical };
        await plugin.window.setFloatingWidgetPosition(floatingWidgetId, settled);
        positionRef.current = settled;
      } catch (e) {
        // Something failed after we may have pinned to the right edge — restore
        // the original placement so we never reveal stuck off to the side.
        console.warn('[reference-finder] viewport measurement failed:', e);
        if (!cancelled && orig) {
          try { await plugin.window.setFloatingWidgetPosition(floatingWidgetId, orig); }
          catch { /* best-effort */ }
        }
      } finally {
        reveal();
      }
    })();
    return () => { cancelled = true; };
  }, [floatingWidgetId, widgetInstanceId, plugin]);

  // Safety net: never leave the picker invisible if measurement stalls.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!positionedRef.current) { positionedRef.current = true; setPositioned(true); }
    }, 1000);
    return () => clearTimeout(t);
  }, []);

  // Build a breadcrumb so the user can tell which document a rem lives in
  // (mirrors RemNote's reference-search breadcrumb). Shared with the Suppressed
  // Cards picker — see lib/richTextRemRefs.
  const buildBreadcrumb = useCallback(
    async (rem: any): Promise<string> => buildAncestorBreadcrumb(plugin, rem),
    [plugin]
  );

  // Phase 2 of a search (and the whole of a children list): what each shown row
  // needs beyond its name, read only for the rows we show.
  const enrich = useCallback(
    async (r: any, withBreadcrumb: boolean) => {
      let backText = '';
      try {
        if (r.backText?.length) {
          const bt = (await resolveRemTextForBreadcrumb(plugin, r.backText)).trim();
          backText = bt === 'Untitled' ? '' : bt; // don't show the empty-sentinel
        }
      } catch { /* ignore */ }
      const breadcrumb = withBreadcrumb ? await buildBreadcrumb(r) : '';
      // Built-in powerup membership isn't enumerable, so probe it directly.
      const isPdfHighlight = await r.hasPowerup(BuiltInPowerupCodes.PDFHighlight).catch(() => false);
      return { backText, breadcrumb, isPdfHighlight, hasImage: remHasImage(r) };
    },
    [plugin, buildBreadcrumb]
  );

  /**
   * The children of a scope, in document order: through the helper when it answers
   * (it leaves out hidden property rows), else RemNote's own list.
   */
  const childrenOf = useCallback(
    async (scopeId: string): Promise<{ rems: any[]; total: number }> => {
      const picked = await pickViaHelper(plugin, { scope: scopeId });
      if (picked.status === 'ok') {
        const ids = picked.rows.map((r) => r.remId).filter((id) => id !== sourceRemIdRef.current);
        const shown = ids.slice(0, CHILDREN_LIMIT);
        const rems = shown.length ? ((await plugin.rem.findMany(shown).catch(() => undefined)) ?? []) : [];
        const byId = new Map(rems.map((r: any) => [r._id, r]));
        return { rems: shown.map((id) => byId.get(id)).filter(Boolean), total: ids.length };
      }
      const parent = await plugin.rem.findOne(scopeId).catch(() => undefined);
      const kids = ((await parent?.getChildrenRem().catch(() => [])) ?? []).filter(
        (k: any) => k._id !== sourceRemIdRef.current && !looksLikePropertyRow(k)
      );
      return { rems: kids.slice(0, CHILDREN_LIMIT), total: kids.length };
    },
    [plugin]
  );

  const runSearch = useCallback(
    async (raw: string) => {
      const reqId = ++reqIdRef.current;
      const q = normalize(raw);
      const qf = canonFig(fold(raw));
      if (q.length < 2) {
        if (!scope) {
          setResults([]);
          return;
        }
        // Inside a scope with nothing typed: its children, as RemNote does.
        setSearching(true);
        try {
          const { rems, total } = await childrenOf(scope.id);
          if (reqId !== reqIdRef.current) return;
          const candidates: Candidate[] = [];
          for (const r of rems) {
            const nameRaw = await resolveRemTextForBreadcrumb(plugin, r.text);
            const name = nameRaw === 'Untitled' ? '' : nameRaw;
            const type = await r.getType().catch(() => 0);
            if (conceptsOnly && type !== RemType.CONCEPT) continue;
            // All share the scope as their path, shown once above the list.
            const extra = await enrich(r, false);
            candidates.push({ id: r._id, name, normName: normalize(name), type, times: 0, score: 3, ...extra });
          }
          if (reqId !== reqIdRef.current) return;
          setResults(candidates);
          setChildrenTotal(total);
          setSelected(0);
        } finally {
          if (reqId === reqIdRef.current) setSearching(false);
        }
        return;
      }
      setSearching(true);
      try {
        // Folded tokens drive matching so accents/special chars are ignored.
        const foldedTokens = qf.split(/\s+/).filter((t) => t.length >= 2);
        const seen = new Map<string, any>();
        // Neither the scope nor the Rem we started from is a result.
        const excluded = (id: string) => id === sourceRemIdRef.current || id === scope?.id;

        // The AI helper first (desktop, when running and paired): it ANDs the
        // words over RemNote's whole index and understands -word, or, "phrases"
        // and in:"Document" (lib/rem_search_client.ts). Its hits are already
        // matched, so they skip the every-word filter below, and their order is
        // the helper's relevance. A scope becomes in:<id>, as in the Move / Tag
        // picker (scripts/rem_browse.py pick); in: includes the Rem itself.
        const helperQuery = scope ? `in:${scope.id} (${raw.trim()})` : raw;
        const helper = await searchViaHelper(plugin, helperQuery, { limit: HELPER_LIMIT });
        if (reqId !== reqIdRef.current) return;
        const helperRank = new Map<string, number>();
        const helperAlias = new Map<string, string>();
        if (helper.status === 'ok') {
          const ids = helper.hits.map((h) => h.remId).filter((id) => !excluded(id));
          const rems = ids.length ? ((await plugin.rem.findMany(ids).catch(() => undefined)) ?? []) : [];
          const byId = new Map(rems.map((r: any) => [r._id, r]));
          ids.forEach((id, i) => {
            const r = byId.get(id);
            if (!r) return; // gone since the index was written
            seen.set(id, r);
            helperRank.set(id, i);
          });
          for (const h of helper.hits) if (h.aliasId) helperAlias.set(h.remId, h.aliasId);
        }
        setEngineNote(engineNoteFor(helper, raw));

        if (helper.status !== 'ok') {
          // RemNote's own search: the whole query as a phrase, its adjacent word
          // pairs, then single words. Why each is needed is in
          // lib/reference_search_seeds.ts. Run together, merged in seed order.
          // A context Rem narrows it to that subtree (an ancestor_ids filter,
          // findings/SEARCH_AND_DATABASE.md), so scopes work without the helper.
          const pools = await Promise.all(
            searchSeeds(q).map((qq) =>
              plugin.search
                .search([qq], scope?.id, { filterOnlyConcepts: conceptsOnly, numResults: 50 })
                .catch(() => [])
            )
          );
          for (const res of pools) {
            for (const r of res) {
              if (excluded(r._id)) continue; // never suggest the rem itself or the scope
              if (!seen.has(r._id)) seen.set(r._id, r);
            }
          }
        }
        if (reqId !== reqIdRef.current) return; // a newer search superseded this

        // Phase 1 — resolve name/type/ranking, filter to rems containing all
        // tokens, and score. (backText + breadcrumb are resolved later, only
        // for the rems we'll actually show, to keep per-keystroke cost low.)
        type Scored = {
          r: any; id: string; name: string; normName: string; type: number; times: number;
          score: number; aliasId?: string; aliasText?: string; aliasRichText?: any;
          helperRank: number; // position in the helper's answer; Infinity for RemNote's search
          matchFold: string; // folded text the match was made on (alias or name)
        };
        const scored: Scored[] = [];
        for (const r of seen.values()) {
          // resolveRemTextForBreadcrumb never throws on malformed `.text` (it
          // reads nodes directly, so a rem whose rich text the SDK's validator
          // rejects can't reject the whole search promise). It also collapses a
          // pin reference to a compact 📌 instead of expanding the (often long)
          // referenced rem's text — so pin text doesn't pollute the match/name.
          const nameRaw = await resolveRemTextForBreadcrumb(plugin, r.text);
          const name = nameRaw === 'Untitled' ? '' : nameRaw;
          const foldName = canonFig(fold(name));
          const type = await r.getType().catch(() => 0);
          if (conceptsOnly && type !== RemType.CONCEPT) continue;

          // Accent-insensitive: every typed token must appear in the folded name…
          let aliasId: string | undefined;
          let aliasText: string | undefined;
          let aliasRichText: any; // the alias's own rich text — resolves its id at pick time
          let matchFold = foldName;
          const fromHelper = helperRank.has(r._id);
          const helperAliasId = helperAlias.get(r._id);
          if (fromHelper && helperAliasId) {
            // The helper matched it through this alias: show and reference that one.
            try {
              const a = (await aliasesWithIds(r)).find((x) => x.aliasId === helperAliasId);
              if (a) {
                const atRaw = (await resolveRemTextForBreadcrumb(plugin, a.text)).trim();
                aliasText = atRaw === 'Untitled' ? undefined : atRaw;
                if (aliasText) {
                  aliasId = a.aliasId;
                  aliasRichText = a.text;
                  matchFold = canonFig(fold(aliasText));
                }
              }
            } catch { /* show it under its own name */ }
          } else if (!fromHelper && !foldedTokens.every((t) => foldName.includes(t))) {
            // …or in one of the rem's aliases. RemNote indexes aliases into the
            // owning rem, so an alias-text search returns THIS rem (with a
            // non-matching primary name); consult its aliases to confirm and
            // capture which alias to reference. Only the non-matching results
            // pay this extra lookup, so per-keystroke cost stays low.
            let matched: { id: string; text: string; fold: string; rt: any } | undefined;
            // `aliasesWithIds`, not `r.getAliases()`: before RemNote 1.30.12 the SDK's
            // version dropped each alias's id, and an alias reference needs it.
            try {
              for (const a of await aliasesWithIds(r)) {
                const atRaw = (await resolveRemTextForBreadcrumb(plugin, a.text)).trim();
                const at = atRaw === 'Untitled' ? '' : atRaw;
                const fa = canonFig(fold(at));
                if (at && foldedTokens.every((t) => fa.includes(t))) {
                  matched = { id: a.aliasId, text: at, fold: fa, rt: a.text };
                  break;
                }
              }
            } catch { /* ignore */ }
            if (!matched) continue;
            aliasId = matched.id || undefined;
            aliasText = matched.text;
            aliasRichText = matched.rt;
            matchFold = matched.fold;
          }
          const times = await r.timesSelectedInSearch().catch(() => 0);

          // Lower score = better. Exact match → start-with → contains; then
          // concepts before other types; then by selection count and brevity.
          // Scored on the matched folded text (alias or name) so an exact alias
          // ranks like an exact name, and accents don't change the ranking.
          let score = 3;
          if (matchFold === qf) score = 0;
          else if (matchFold.startsWith(qf)) score = 1;
          else if (matchFold.includes(qf)) score = 2;
          scored.push({
            r, id: r._id, name, normName: normalize(name), type, times, score, aliasId, aliasText, aliasRichText, matchFold,
            helperRank: helperRank.get(r._id) ?? Infinity,
          });
        }

        scored.sort((a, b) => {
          if (a.score !== b.score) return a.score - b.score;
          const ac = a.type === RemType.CONCEPT ? 0 : 1;
          const bc = b.type === RemType.CONCEPT ? 0 : 1;
          if (ac !== bc) return ac - bc;
          if (a.times !== b.times) return b.times - a.times;
          if (a.helperRank !== b.helperRank) return a.helperRank - b.helperRank;
          return a.matchFold.length - b.matchFold.length;
        });

        // Phase 2 — enrich the top results with backText + a shortened
        // breadcrumb so the user can disambiguate (which document is this in?).
        const top = scored.slice(0, 25);
        const candidates: Candidate[] = [];
        for (const s of top) {
          const extra = await enrich(s.r, true);
          candidates.push({
            id: s.id, name: s.name, normName: s.normName, type: s.type,
            times: s.times, score: s.score, ...extra,
            aliasId: s.aliasId, aliasText: s.aliasText,
            aliasRichText: s.aliasRichText,
          });
        }

        if (reqId !== reqIdRef.current) return;
        setResults(candidates);
        setSelected(0);
      } finally {
        if (reqId === reqIdRef.current) setSearching(false);
      }
    },
    [plugin, conceptsOnly, scope, enrich, childrenOf]
  );

  // Debounce searches as the user types; a scope's children come at once.
  useEffect(() => {
    const t = setTimeout(() => runSearch(query), normalize(query).length < 2 ? 0 : 200);
    return () => clearTimeout(t);
  }, [query, runSearch]);

  /** Tab: narrow the search to the highlighted Rem. */
  const enterScope = (cand: Candidate | undefined) => {
    if (!cand) return;
    setScopes((s) => [...s, { id: cand.id, name: cand.name || cand.aliasText || '' }]);
    setResults([]);
    setQuery('');
  };

  /** Back to the first `depth` scopes (0: the whole knowledge base). */
  const leaveScopes = (depth: number) => {
    setScopes((s) => s.slice(0, depth));
    setResults([]);
    setQuery('');
    inputRef.current?.focus();
  };

  const close = useCallback(async () => {
    if (floatingWidgetId) await plugin.window.closeFloatingWidget(floatingWidgetId);
  }, [floatingWidgetId, plugin]);

  const pick = useCallback(
    async (picked: Candidate | undefined, mode: 'ref' | 'pin' | 'textPin' | 'pinEnd' = 'ref') => {
      if (!picked) return;
      let cand: Candidate = picked;

      // Insert WHILE the widget is still open: RemNote keeps the underlying
      // editor as the "active editor" even though DOM focus is in this iframe.
      // insertRichText silently no-ops if there is no active editor, so we
      // first check getSelection() to decide between insert and clipboard.
      let inserted = false;
      let sawSelection = false;
      let insertErr: any = null;
      let targetRemId: string | undefined;
      // Set when 'pinEnd' could not trust the caret after moving it (see below);
      // the pin is then appended by rewriting the rem's text instead.
      let caretLeftTheRem = false;
      try {
        const sel = await plugin.editor.getSelection();
        if (sel) {
          sawSelection = true;
          targetRemId = (sel as any).remId;
          // Normally the search already found the alias's id. If not, look it up
          // by the alias's OWN rich text (not a re-typed string), which keeps
          // getOrCreateAliasWithText a lookup rather than a create.
          if (!cand.aliasId && cand.aliasText && cand.aliasRichText) {
            try {
              const owner = await plugin.rem.findOne(cand.id);
              const aliasId = await aliasIdForText(owner, cand.aliasRichText);
              if (aliasId) {
                cand = { ...cand, aliasId };
              } else if (ALIAS_REPAIR_DEBUG) {
                await plugin.app.toast('alias id lookup: getOrCreateAliasWithText returned no id');
              }
            } catch (e) {
              console.warn('[reference-finder] alias id lookup failed:', e);
              if (ALIAS_REPAIR_DEBUG) await plugin.app.toast(`alias id lookup threw: ${(e as any)?.message ?? e}`);
            }
          }
          // Cloze-awareness: if the insertion point sits inside a cloze, stamp
          // that cloze's id onto the reference so it stays INSIDE the cloze
          // instead of breaking it. Prefer the selected span's cId; fall back
          // to the element at the caret offset.
          let clozeId: string | undefined;
          const hasTextRange =
            sel.type === SelectionType.Text &&
            (sel as any).range &&
            (sel as any).range.start !== (sel as any).range.end;
          try {
            // 'pinEnd' appends past the end of the text, so it must NOT inherit a
            // cloze id — that would drag the pin inside a cloze that happens to
            // sit at the end of the rem.
            const ts = mode === 'pinEnd' ? undefined : await plugin.editor.getSelectedText();
            clozeId = findClozeId(ts?.richText);
            if (mode !== 'pinEnd' && !clozeId && sel.type === SelectionType.Text && (sel as any).remId) {
              const rem = await plugin.rem.findOne((sel as any).remId);
              const offset = (sel as any).range?.start ?? 0;
              clozeId = clozeIdAtOffset(rem?.text, offset);
            }
          } catch { /* best-effort cloze detection */ }

          // If text is selected, replace it with the reference (mimics RemNote's
          // [[ ]] behaviour where the selected text becomes the link) — except in
          // 'pinEnd', whose whole point is to KEEP the selected text and hang the
          // pin off the end of the rem. There, collapse to the end of the selection
          // and walk the caret to the end of the line: that keeps us inside the
          // field the selection was in, so a back-side selection appends to the
          // back rather than the front.
          if (mode === 'pinEnd') {
            await plugin.editor.collapseSelection('end');
            await plugin.editor.moveCaret(1, MoveUnit.LINE);
            // Guard: MoveUnit.LINE is "to the end of the line" for us, but if it
            // ever behaves as "one line down" the caret would now sit in the NEXT
            // rem — and the pin would be appended to a rem the user never picked.
            // Confirm we're still in the same rem; if not, append through setText
            // below instead of inserting at a caret we no longer trust.
            try {
              const afterMove = await plugin.editor.getSelection();
              if (!afterMove || (afterMove as any).remId !== targetRemId) {
                caretLeftTheRem = true;
              }
            } catch {
              caretLeftTheRem = true;
            }
          } else if (hasTextRange) {
            await plugin.editor.delete();
          }
          // Build the rich text to insert:
          //  • 'ref'     — a normal reference (renders the referenced text).
          //  • 'pin'     — a pinned reference: just the link chip, WITHOUT the
          //                text (RemNote's "Edit or Add Alias → clear text" trick).
          //  • 'textPin' — the rem's text spelled out, then a pin chip after it
          //                (mirrors RemNote's paste option "Text with Pin").
          const makeRef = (pin: boolean): any => {
            const r: any = { i: 'q', _id: cand.id };
            // Matched via an alias → reference the owning rem but render the alias
            // text (RemNote's own alias-reference shape: _id + aliasId).
            if (cand.aliasId) r.aliasId = cand.aliasId;
            if (pin) r.pin = true;
            if (clozeId) r[CLOZE_KEY] = clozeId;
            return r;
          };
          let toInsert: any[];
          if (mode === 'textPin') {
            // "Text with Pin" (mirrors RemNote's paste option): splice in the
            // SOURCE rem's own rich text — keeping formatting, images, etc. —
            // then a pin chip. Two twists that match the plugin's Opt+Z cloze
            // workflow:
            //  • the source's cloze spans are NOT re-clozed (that would make
            //    "clozes out of clozes"); instead they're MARKED like Opt+Z —
            //    yellow highlight (h:3) + reference font colour (tc:1) — so they
            //    still read as clozes without being functional ones.
            //  • if the source is a front/back card, the back is brought along
            //    too, joined with a practice-direction arrow instead of RemNote's
            //    card delimiter.
            const HL = RICH_TEXT_FORMATTING.HIGHLIGHT;
            const TC = RICH_TEXT_FORMATTING.TEXT_COLOR;
            const stripHints = (n: any) => {
              delete n[RICH_TEXT_FORMATTING.CLOZE_HINT];
              delete n[RICH_TEXT_FORMATTING.CARD_HINT_FRONT];
              delete n[RICH_TEXT_FORMATTING.CARD_HINT_BACK];
              delete n[RICH_TEXT_FORMATTING.MULTILINE_CARD_HINT];
              delete n[RICH_TEXT_FORMATTING.HIDDEN_CLOZE];
              delete n[RICH_TEXT_FORMATTING.REVEALED_CLOZE];
            };
            //  • picked through an alias, the text is the alias alone (an alias
            //    has no back), as the reference itself would show it. An alias
            //    is no longer a rem (lib/rem_aliases.ts), so it is read off its
            //    owner rather than with findOne(aliasId).
            let srcRem: any;
            let frontRt: any[] = [];
            let backRt: any[] = [];
            try {
              srcRem = await plugin.rem.findOne(cand.id);
              if (cand.aliasId) {
                const aliasRt = await aliasTextOf(plugin, srcRem, cand.aliasId);
                frontRt = Array.isArray(aliasRt) ? aliasRt : [];
                srcRem = undefined; // no practice direction to read off an alias
              } else {
                frontRt = Array.isArray(srcRem?.text) ? srcRem.text : [];
                backRt = Array.isArray(srcRem?.backText) ? srcRem.backText : [];
              }
            } catch { /* ignore */ }
            // Arrow reflects the card's practice direction, like the Opt+Z command.
            let arrowChar = '⇔';
            try {
              if (backRt.length && srcRem) {
                const dir = await srcRem.getPracticeDirection();
                arrowChar = dir === 'forward' ? '⇒' : dir === 'backward' ? '⇐' : '⇔';
              }
            } catch { /* keep default */ }
            // Convert a section's rich text: cloze spans → marked (not clozed);
            // card-delimiter nodes ('s') → the arrow; everything else preserved.
            const processSection = (rt: any[]): any[] => {
              const out: any[] = [];
              for (const item of rt) {
                const isStr = typeof item === 'string';
                if (!isStr && (item as any)?.i === 's') {
                  out.push({ i: 'm', text: ' ' + arrowChar + ' ' });
                  continue;
                }
                // Cloze/card hints are separate text nodes, not part of the sentence.
                if (isHintNode(item)) continue;
                const node: any = isStr ? { i: 'm', text: item } : { ...(item as any) };
                const hadCloze = CLOZE_KEY in node;
                delete node[CLOZE_KEY];
                stripHints(node);
                if (hadCloze) { node[HL] = 3; node[TC] = 1; out.push(node); }
                else out.push(isStr ? (item as string) : node);
              }
              return out;
            };
            const sourceParts: any[] = [...processSection(frontRt)];
            if (backRt.length) {
              // Only add a separator arrow if the front didn't already carry a
              // card delimiter (which processSection just turned into one).
              const hasDelim = frontRt.some((it: any) => it && typeof it !== 'string' && it.i === 's');
              if (!hasDelim) sourceParts.push({ i: 'm', text: ' ' + arrowChar + ' ' });
              sourceParts.push(...processSection(backRt));
            }
            if (!sourceParts.length) {
              const displayText = (cand.aliasText || cand.name || '').trim();
              if (displayText) sourceParts.push(displayText);
            }
            // Normalize the source nodes so insertRichText's cross-sandbox
            // validator accepts them — most importantly images, whose out-of-range
            // `percent` (e.g. 68.08) otherwise makes the whole insert throw. Same
            // sanitization setText needs. The pin is appended AFTER, so its cloze
            // id isn't touched by the sanitizer.
            const sanitizedSource = sanitizeRichTextForSetText(sourceParts as any);
            toInsert = [...(sanitizedSource as any[]), ' ', makeRef(true)];
          } else if (mode === 'pinEnd') {
            // A space keeps the chip off the last word.
            toInsert = [' ', makeRef(true)];
          } else {
            toInsert = [makeRef(mode === 'pin')];
          }
          try {
            if (mode === 'pinEnd' && caretLeftTheRem) {
              // Caret-free path: append the pin to the rem's own text. Deterministic
              // (no dependence on where the caret ended up) and it keeps the selected
              // text untouched, which is the whole point of this mode.
              const targetRem = targetRemId ? await plugin.rem.findOne(targetRemId) : undefined;
              if (!targetRem) throw new Error('pin at end: lost the rem the picker was opened from');
              const existing: any[] = Array.isArray(targetRem.text) ? (targetRem.text as any[]) : [];
              await targetRem.setText([...existing, ...toInsert] as any);
            } else {
              await plugin.editor.insertRichText(toInsert);
            }
            inserted = true;
          } catch (insErr) {
            // insertRichText can reject some node types inline (images/audio/latex
            // etc.). For text+pin, don't lose everything — retry with only text and
            // rem-reference nodes so the user still gets the text and the pin.
            console.error('[reference-finder] insertRichText threw on full payload:', insErr);
            if (mode === 'textPin') {
              const INSERTABLE = new Set(['m', 'q']);
              const filtered = toInsert.filter((n) => typeof n === 'string' || INSERTABLE.has(n?.i));
              const dropped = toInsert.length - filtered.length;
              console.warn(`[reference-finder] text+pin retry without ${dropped} non-insertable node(s)`, filtered);
              await plugin.editor.insertRichText(filtered);
              inserted = true;
              if (dropped > 0) {
                await plugin.app.toast(`Inserted text + pin — but ${dropped} embedded element(s) (e.g. image) can't be inserted inline; open the rem to view them.`);
              }
            } else {
              throw insErr;
            }
          }
          // --- aliasId repair pass -------------------------------------
          // The reference we hand to insertRichText carries `aliasId` so it
          // renders the matched alias ("momento de inércia") instead of the
          // rem's primary name ("mass moment of inertia"). RemNote's editor
          // drops that field on insert — the saved rich text comes back with
          // `_id` only — so the reference renders the primary name. Re-read
          // the target rem, stamp `aliasId` back onto the node we just
          // inserted and write it with setText, which goes through a
          // different validator.
          //
          // ALIAS_REPAIR_DEBUG surfaces each outcome as a toast as well as a
          // console line: this widget runs in its own iframe, so its console
          // output is invisible unless DevTools' context is switched to that
          // frame — a toast is the only report that always reaches the user.
          if (inserted && cand.aliasId) {
            const say = async (msg: string, data?: any) => {
              console.log('[reference-finder] alias repair:', msg, data ?? '');
              if (ALIAS_REPAIR_DEBUG) await plugin.app.toast(`alias repair: ${msg}`);
            };
            try {
              if (!targetRemId) {
                await say('skipped — no remId on the editor selection');
              } else {
                // Search from the end: earlier references to the same rem are
                // pre-existing, the one we just inserted is the last. Retry once
                // in case the rem hasn't picked up the edit yet.
                const lastRefIdx = (rt: any[]) => {
                  for (let i = rt.length - 1; i >= 0; i--) {
                    const n = rt[i];
                    if (n && typeof n !== 'string' && n.i === 'q' && n._id === cand.id) return i;
                  }
                  return -1;
                };
                let rem = await plugin.rem.findOne(targetRemId);
                let rt: any[] = Array.isArray(rem?.text) ? (rem!.text as any[]) : [];
                let idx = lastRefIdx(rt);
                if (idx === -1) {
                  await new Promise((r) => setTimeout(r, 150));
                  rem = await plugin.rem.findOne(targetRemId);
                  rt = Array.isArray(rem?.text) ? (rem!.text as any[]) : [];
                  idx = lastRefIdx(rt);
                }
                if (idx === -1) {
                  await say('inserted reference not found in the target rem', { targetRemId, refId: cand.id });
                } else if (rt[idx].aliasId === cand.aliasId) {
                  await say('insertRichText kept aliasId — nothing to repair');
                } else {
                  const patched = rt.map((n, i) => (i === idx ? { ...(n as any), aliasId: cand.aliasId } : n));
                  await rem!.setText(patched as any);
                  const after = await plugin.rem.findOne(targetRemId);
                  const afterRt: any[] = Array.isArray(after?.text) ? (after!.text as any[]) : [];
                  const stored = afterRt.find(
                    (n: any) => n && typeof n !== 'string' && n.i === 'q' && n._id === cand.id && n.aliasId
                  );
                  await say(
                    stored
                      ? 'setText stored aliasId ✓ (if the alias text still is not rendered, RemNote is ignoring the id)'
                      : 'setText ALSO dropped aliasId ✗ — RemNote rejects the field on every plugin write path',
                    { targetRemId, refId: cand.id, aliasId: cand.aliasId, storedNode: stored }
                  );
                }
              }
            } catch (e) {
              console.warn('[reference-finder] alias repair failed:', e);
              if (ALIAS_REPAIR_DEBUG) await plugin.app.toast(`alias repair failed: ${(e as any)?.message ?? e}`);
            }
          } else if (inserted && ALIAS_REPAIR_DEBUG && cand.aliasText) {
            // Matched by alias text but no alias id could be recovered.
            await plugin.app.toast(`alias repair: no aliasId for "${cand.aliasText}"`);
          } else if (inserted && ALIAS_REPAIR_DEBUG) {
            // Distinguishes "the picked candidate had no alias" from "this code
            // isn't running at all" — silence would look the same either way.
            await plugin.app.toast('alias repair: picked candidate carries no aliasId');
          }
        } else {
          console.warn('[reference-finder] no active editor selection — will use clipboard fallback');
        }
      } catch (e) {
        insertErr = e;
        console.error('[reference-finder] pick insertion failed:', e);
      }

      if (!inserted) {
        // Fallback: stash a reference on the clipboard so the user can paste it.
        try {
          const rem = await plugin.rem.findOne(cand.id);
          await rem?.copyReferenceToClipboard();
          const reason = !sawSelection
            ? 'No editor caret found'
            : `Couldn't insert (${insertErr?.message ?? insertErr ?? 'unknown error'})`;
          await plugin.app.toast(`${reason} — reference copied to clipboard. Paste it (⌘/Ctrl+V).`);
        } catch (e2) {
          await plugin.app.toast('Could not insert or copy the reference. Check the console.');
          console.error('[reference-finder] clipboard fallback failed:', e2);
        }
      }

      await close();
    },
    [plugin, close]
  );

  // Open a rem in a NEW pane (split to the right). This is the main way to
  // reach the "flawed" rems that the normal search can't surface — pick them
  // here and jump to them without leaving the current pane. Builds a mosaic
  // tree because window.openRem only targets the current pane.
  const open = useCallback(
    async (cand: Candidate | undefined) => {
      if (!cand) return;
      try {
        const tree = await plugin.window.getCurrentWindowTree();
        const toRemIdTree = (node: any): any =>
          node && typeof node === 'object' && 'direction' in node
            ? {
                direction: node.direction,
                first: toRemIdTree(node.first),
                second: toRemIdTree(node.second),
                splitPercentage: node.splitPercentage,
              }
            : node.remId; // PaneRem leaf → remId
        const newTree = {
          direction: 'row' as const,
          first: toRemIdTree(tree),
          second: cand.id,
          splitPercentage: 55,
        };
        await plugin.window.setRemWindowTree(newTree);
      } catch (e) {
        // Fallback: open in the current pane.
        console.warn('[reference-finder] split-pane open failed, opening in current pane:', e);
        try {
          const rem = await plugin.rem.findOne(cand.id);
          if (rem) await plugin.window.openRem(rem);
        } catch (e2) {
          await plugin.app.toast('Could not open the rem. Check the console.');
          console.error('[reference-finder] open failed:', e2);
        }
      }
      await close();
    },
    [plugin, close]
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Ctrl/Cmd+Shift+Enter appends a PIN at the END of the rem, leaving any
      // selected text in place — tested first, since it also carries Shift;
      // Shift+Enter opens the rem in a new pane; Ctrl/Cmd+Enter inserts a PIN
      // (reference without its text); Opt/Alt+Enter inserts the text followed by
      // a pin ("Text with Pin"); plain Enter inserts a normal reference.
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) pick(results[selected], 'pinEnd');
      else if (e.shiftKey) open(results[selected]);
      else if (e.altKey) pick(results[selected], 'textPin');
      else pick(results[selected], e.ctrlKey || e.metaKey ? 'pin' : 'ref');
    } else if (e.key === 'Tab' && e.shiftKey) {
      // Back up one level (nothing to do at the top: the key just stays here).
      e.preventDefault();
      if (scopes.length) leaveScopes(scopes.length - 1);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      enterScope(results[selected]);
    } else if (e.key === 'Backspace' && !query && scopes.length) {
      // As in the Move / Tag picker: leave every scope, back to the whole KB.
      e.preventDefault();
      leaveScopes(0);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const listingChildren = !!scope && query.trim().length < 2;

  const typeLabel = (t: number) => RemType[t] ?? '?';

  return (
    <div
      data-rf-panel
      style={{
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: 'var(--rn-clr-content-primary)',
        backgroundColor: 'var(--rn-clr-background-primary)',
        // Conspicuous border: a solid 2px frame in RemNote's opaque border color
        // (with a concrete grey fallback so it stays visible even if the variable
        // is missing — an undefined var with no fallback drops the whole
        // declaration), plus a soft drop shadow to lift the panel off the page.
        // (No box-shadow "ring": on a light background it doubled the corner edge
        // and read as a faint halo just outside the rounded border.)
        border: '2px solid var(--rn-clr-border-opaque, #9ca3af)',
        borderRadius: '10px',
        boxShadow: '0 10px 32px rgba(0,0,0,0.28)',
        padding: '12px',
        boxSizing: 'border-box',
        // Hidden (but fully laid out, so getDimensions still measures our real
        // width) until the viewport-flip logic settles our position.
        visibility: positioned ? 'visible' : 'hidden',
      }}
    >
      <div
        onPointerDown={onHeaderPointerDown}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '8px',
          cursor: 'move',
          userSelect: 'none',
          touchAction: 'none',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '13px' }}>Find Rem — Reference or Open</div>
        <label style={{ fontSize: '11px', color: 'var(--rn-clr-content-secondary)', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
          <input type="checkbox" checked={conceptsOnly} onChange={(e) => setConceptsOnly(e.target.checked)} />
          Concepts only
        </label>
      </div>
      <div
        onClick={() => inputRef.current?.focus()}
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '4px',
          padding: engineNote.helper ? '4px 30px 4px 6px' : '4px 6px',
          boxSizing: 'border-box',
          borderRadius: '6px',
          border: '1px solid var(--rn-clr-border)',
          backgroundColor: 'var(--rn-clr-background-secondary)',
        }}
      >
        {/* The scopes, outermost first; a click goes back to that level. */}
        {scopes.map((s, i) => (
          <span
            key={`${s.id}-${i}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              leaveScopes(i + 1);
            }}
            title={`Back to ${s.name || 'this Rem'}`}
            style={{
              padding: '2px 7px',
              borderRadius: '5px',
              backgroundColor: 'var(--rn-clr-background-tertiary)',
              fontSize: '12px',
              fontWeight: 600,
              maxWidth: '200px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            {s.name || '(no text)'} ›
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={scope ? `Search within ${scope.name || 'this Rem'}…` : 'Type a rem name'}
          style={{
            flex: 1,
            minWidth: '160px',
            padding: '4px 4px',
            fontSize: '13px',
            boxSizing: 'border-box',
            border: 'none',
            outline: 'none',
            background: 'transparent', // the box around it carries the fill

            color: 'var(--rn-clr-content-primary)',
          }}
        />
        {engineNote.helper && query.trim().length >= 2 && (
          <span
            title="Searched by the AI helper: every word must match; or, -word, &quot;phrases&quot;, in:, tag:, is:, is:due, prop: and the other search keys work"
            aria-label="Searched by the AI helper"
            style={{ position: 'absolute', right: '9px', top: '50%', transform: 'translateY(-50%)', fontSize: '13px', cursor: 'default' }}
          >
            ⚡
          </span>
        )}
      </div>
      {engineNote.message && query.trim().length >= 2 && (
        <div
          style={{
            fontSize: '11.5px',
            marginTop: '5px',
            color: engineNote.tone === 'error' ? 'var(--rn-clr-red, #c0392b)' : 'var(--rn-clr-content-secondary)',
          }}
        >
          {engineNote.message}
        </div>
      )}
      <div style={{ marginTop: '8px', maxHeight: `${listMaxHeight}px`, overflowY: 'auto' }}>
        {query.trim().length < 2 && !scope ? (
          <div style={{ fontSize: '12px', color: 'var(--rn-clr-content-tertiary)', padding: '6px 2px' }}>
            Type at least 2 characters. Searches each word separately and floats exact-name matches up, so it finds rems the normal search can't — including matches by a rem's alias (shown with an ALIAS tag; the inserted reference renders the alias text). Enter inserts a reference; Ctrl/Cmd+Enter inserts a pin (no text); Opt/Alt+Enter inserts the text then a pin; Shift+Enter / Shift+click opens the rem in a new pane. Tab searches within the highlighted rem (it lists its children until you type), Shift+Tab goes back up one level, and Backspace in an empty box returns to the whole knowledge base. With the AI helper running and paired (⚡), every word must match, and or, -word, "phrases", in:"Document", tag:, is:, is:due, prop: and the other search keys work too (see the Search Engine page in the manual).
          </div>
        ) : results.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--rn-clr-content-tertiary)', padding: '6px 2px' }}>
            {searching ? 'Searching…' : listingChildren ? 'No children. Type to search within it.' : 'No matches.'}
          </div>
        ) : (
          <>
          {listingChildren && (
            <div
              style={{
                padding: '2px 2px 4px',
                fontSize: '10px',
                color: 'var(--rn-clr-content-tertiary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              In {scope?.name || 'this Rem'}
              {childrenTotal > CHILDREN_LIMIT && ` · first ${CHILDREN_LIMIT} of ${childrenTotal}, type to search them all`}
            </div>
          )}
          {results.map((r, i) => (
            <div
              key={r.id}
              onMouseEnter={() => setSelected(i)}
              title="Click: insert reference · Ctrl/Cmd+click: insert pin (no text) · Opt/Alt+click: text then pin · Shift+click: open in new pane"
              onClick={(e) =>
                (e.ctrlKey || e.metaKey) && e.shiftKey
                  ? pick(r, 'pinEnd')
                  : e.shiftKey
                  ? open(r)
                  : e.altKey
                  ? pick(r, 'textPin')
                  : pick(r, e.ctrlKey || e.metaKey ? 'pin' : 'ref')
              }
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '6px 8px',
                borderRadius: '6px',
                cursor: 'pointer',
                backgroundColor: i === selected ? 'var(--rn-clr-background-tertiary)' : 'transparent',
              }}
            >
              <span
                style={{
                  flexShrink: 0,
                  marginTop: '2px',
                  fontSize: '9px',
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: '4px',
                  backgroundColor: r.isPdfHighlight
                    ? '#d97706'
                    : r.type === RemType.CONCEPT
                    ? '#16a34a'
                    : 'var(--rn-clr-background-tertiary)',
                  color:
                    r.isPdfHighlight || r.type === RemType.CONCEPT
                      ? 'white'
                      : 'var(--rn-clr-content-secondary)',
                  whiteSpace: 'nowrap',
                }}
              >
                {r.isPdfHighlight ? 'PDF HIGHLIGHT' : typeLabel(r.type)}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {/* Images carry no searchable text, so nothing else in the row
                      hints that a result is a figure. Sits to the LEFT of the
                      name rather than in the badge gutter, which would go ragged
                      if only some rows widened it. */}
                  {r.hasImage && (
                    <span
                      title="Contains an image"
                      aria-label="Contains an image"
                      style={{ flexShrink: 0, fontSize: '11px', lineHeight: 1 }}
                    >
                      🖼️
                    </span>
                  )}
                  <span style={{ fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                    {(r.aliasText || r.name) || '(empty)'}
                  </span>
                  {r.aliasText && (
                    <span style={{ flexShrink: 0, fontSize: '9px', color: '#2563eb', fontWeight: 700 }}>ALIAS</span>
                  )}
                  {r.score === 0 && (
                    <span style={{ flexShrink: 0, fontSize: '9px', color: '#16a34a', fontWeight: 700 }}>EXACT</span>
                  )}
                </div>
                {r.aliasText && (
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--rn-clr-content-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    ↳ {r.name || '(empty)'}
                  </div>
                )}
                {r.backText && (
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--rn-clr-content-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {r.backText}
                  </div>
                )}
                {r.breadcrumb && (
                  <div
                    style={{
                      fontSize: '10px',
                      color: 'var(--rn-clr-content-tertiary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {r.breadcrumb}
                  </div>
                )}
              </div>
              {i === selected && (
                <span
                  title="Tab: search within this rem"
                  style={{ flexShrink: 0, alignSelf: 'center', fontSize: '10px', color: 'var(--rn-clr-content-tertiary)' }}
                >
                  Tab ›
                </span>
              )}
            </div>
          ))}
          </>
        )}
      </div>
      <div
        style={{
          marginTop: '8px',
          paddingTop: '6px',
          borderTop: '1px solid var(--rn-clr-border)',
          fontSize: '10px',
          color: 'var(--rn-clr-content-tertiary)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: '12px',
          rowGap: '3px',
        }}
      >
        {[
          { keys: '↑/↓', label: 'navigate' },
          { keys: 'Enter', label: 'reference' },
          { keys: 'Ctrl/Cmd+Enter', label: 'pin (no text)' },
          { keys: 'Opt/Alt+Enter', label: 'text + pin' },
          { keys: 'Shift+Enter', label: 'open in new pane' },
          { keys: 'Tab', label: 'search within' },
          { keys: 'Shift+Tab', label: 'up one level' },
          { keys: 'Esc', label: 'close' },
        ].map((s) => (
          <span key={s.keys} style={{ whiteSpace: 'nowrap' }}>
            <strong style={{ color: 'var(--rn-clr-content-secondary)', fontWeight: 600 }}>{s.keys}</strong>{' '}
            {s.label}
          </span>
        ))}
        {/* Only offered when the picker was opened over selected text: this is the
            mode that keeps that text and hangs the pin off the end of the rem.
            Clickable as well as typed — the click lands in this iframe, so the
            editor's selection survives it. */}
        {openedFromSelection && (
          <span
            role="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()} /* keep editor focus/selection */
            onClick={() => pick(results[selected], 'pinEnd')}
            title="Insert a pin at the end of the Rem, keeping the selected text"
            style={{
              whiteSpace: 'nowrap',
              cursor: 'pointer',
              padding: '1px 6px',
              borderRadius: '4px',
              backgroundColor: 'var(--rn-clr-background-tertiary)',
              color: 'var(--rn-clr-content-secondary)',
            }}
          >
            📌{' '}
            <strong style={{ color: 'var(--rn-clr-content-secondary)', fontWeight: 600 }}>
              Ctrl/Cmd+Shift+Enter
            </strong>{' '}
            pin at end (keep text)
          </span>
        )}
      </div>
    </div>
  );
}

renderWidget(withHoverTips(ReferenceFinder));
