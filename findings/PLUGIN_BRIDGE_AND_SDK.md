# Plugin bridge and SDK traps

Places where the SDK looks like it works and silently doesn't, or where the obvious call is far too expensive. Each was measured on a real knowledge base (August–September 2026) or read from `app.asar`. Card-level behaviour is in [CARD_STATE_REFERENCE.md](CARD_STATE_REFERENCE.md), and powerup codes in [REMNOTE_POWERUP_CODES.md](REMNOTE_POWERUP_CODES.md).

## Storage

**The synced per-key limit is counted in UTF-16.** A scratch key accepted exactly 458,752 characters, the same for 1-, 2- and 3-byte UTF-8 alphabets: the ceiling is 896 KB of **UTF-16** (`JSON.stringify(v).length * 2`). A key that reads 50% full in UTF-8 is at the limit. Over it, **writes are rejected silently**: `flashcardHistoryData` sat over the ceiling for weeks while every write failed. `calibratePerKeyLimit` and `worstCaseBytes()` in `src/lib/synced_key_audit.ts` measure it. The plan for shrinking synced storage is [plans/STORAGE_PLAN.md](../plans/STORAGE_PLAN.md).

Plugin storage has **no deletion API**. Writing `null` does not free a key.

**Synced keys belong to the account, not the KB.** `setSynced` writes through the store of `Accounts.userId()`, as `plugin|<manifestId>|<key>`. On the user's disk (Nov 2, 2026), all of this plugin's keys were in the primary KB's `remnote.db` and none in the other 14. A Rem from another KB gives `rem.findOne` → undefined, so removing "gone" Rems from a synced list deletes other KBs' entries unless the list is scoped per KB. Plugins too belong to the account.

**The current KB is read once.** It is `localStorage.knowledgebaseId` (RemNote removes it for the primary KB, and setting it to the primary's id also resolves to the primary, per the code), read as the app starts. A running client stays in its KB until reloaded.

## Powerups and slots

**Built-in powerup membership can't be enumerated.** `powerup.taggedRem()` is reliable only for the plugin's own powerups. For RemNote's built-ins it returns a small fraction with no error: 3 Rems for Extra Card Detail on a KB holding thousands. `getTagRems()` on a Rem also omits built-ins, though it does list plugin powerups and plain named tags. To find Rems carrying a built-in:
- walk the scope and call `hasPowerup(code)` per Rem;
- filter on the synchronous snapshot fields first (`text`, `backText`, `children` cost no round trip), so only survivors pay for a call. `src/lib/empty_ecd_scan.ts` shows the pattern.

**The first tag or powerup applied in a session loads all of that tag's instances** (read in the bundle, app.asar, Nov 2, 2026). The bridge's `addTag`, `addPowerup` and `setPowerupProperty` go through a helper that holds a per-Rem and a per-tag lock and calls `typeChildrenRemIdsAsync()` to check the 100,000-instance limit, and `addTypeParent` loads them again. The load is memoized per tag for the app session, so only the first use pays, and a Rem already carrying the tag returns before it. Not yet measured.

**A write to a retired slot is a silent no-op.** Once a slot is unregistered, `getPowerupProperty` still returns its stored value, but `setPowerupProperty` returns normally and changes nothing. RemNote only toasts *"attempted to setPowerupProperty for a slot which doesn't exist"*. Registering the slot again doesn't help: values belong to the slot's **definition Rem**, and re-registering mints a new one that masks the old values. Stranded values are readable but can't be written or cleared. Always probe one Rem and read it back before a bulk slot write.

**Pin To Sidebar is the Document powerup's `Status` slot.** The star sets the built-in Document powerup (`o`) hidden slot `Status` to `Pinned` (the enum is `Draft` / `Finished` / `Pinned`). `DocumentSidebar` (`s`) and `SavedDocuments` (`sd`) are not involved. From a plugin: `rem.setIsDocument(true)`, then `rem.setPowerupProperty(BuiltInPowerupCodes.Document, 'Status', ['Pinned'])`; unpin with `['Draft']`. Pass the slot name `'Status'`: the SDK maps it to the wire code.

**Disabled clozes are unreachable.** RemNote keeps them in the Rem field `dci` (an array of cloze ids). The SDK drops that field, the bridge has no accessor, and `getCards` is hard-wired to exclude disabled cards. `setEnablePractice(true)` does not clear `dci`. See [CARD_STATE_REFERENCE.md](CARD_STATE_REFERENCE.md).

## Reading Rems

**`rem.children` is lazy.** The bridge fills it from a cache that loads only when something opens or expands the Rem, so it is `[]` for any document not opened this session. `parent` is stored and reliable. Reads, cheapest first:
1. Rems already in hand from `getAll()` or `getDescendants()`: group by `parent`, with zero extra calls.
2. One `rem.getDescendants()`, grouped by `parent`.
3. `rem.getChildrenRem()` for one Rem's direct children. Order is not guaranteed: use `positionAmongstSiblings()`.

**`getChildrenRem()` can be incomplete, and so can `getDescendants()`** (read in app.asar, client of Nov 18, 2026). The bridge handler `name:"getChildrenRem"` returns `childrenRemAsync()`, which is `getTinyGraph().orderedChildrenNumberIds(parent)`: the children RemNote has in memory. A parent's children are loaded from the database into that graph once per session, by `ensureLoadChildrenIdsAsync()` (`t3`), and `childrenRemAsync()` does **not** await it (`childrenRemUnsortedAsync` and `childrenRemIdsAsync` do, but no plugin handler uses them). For a parent nothing has opened this session, the list holds only the children that reached memory some other way: created, edited or rendered this session. `getDescendants` and `allRemInDocumentOrPortal` recurse through the same `childrenRemAsync`. The `children` getter (lazy-cache type 1) reads the graph without loading either. By contrast, `remsReferencingThis` awaits its own load (`ensureLoadReferencesAsync`).
- **Seen:** Pin Source Quote did not see a PDF's existing "Page 030", nor the pin of the same quote made under it the day before, and created a second "Page 030" beside it (Nov 18, 2026).
- **What the plugin does:** where a missed child costs data, read the complete list from `remnote.db` through the AI helper and merge it with `getChildrenRem` (which has what was created seconds ago). Pin Source Quote does this through `/source-highlights` (`storedHighlights` in `src/lib/pdf_source_pins/index.ts`).
- **Still exposed:** Repair PDF, the bridge's `outline` and `move` ordering, and the bridge's `remove` "has no children" check.
- **Why the database:** it has no index on `parent`, so each level is a full scan of `quanta` (about 0.7 s for 450k Rems), and the helper caches nothing. The plugin keeps each listing for a minute.

**Card fields** (measured August–September 2026):
- Disabling a practice direction **removes** that card from `rem.getCards()`; its history survives, and re-enabling brings back the same record.
- A new, never-practised card has a real `nextRepetitionTime` (its creation instant), not null.
- `Card.lastRepetitionTime` is null even after several repetitions: derive it from `repetitionHistory`.
- `Card.createdAt` is per card and reliable. `Rem.createdAt` is not a baseline: a recreated or moved Rem can be younger than its cards.

**`rem.setType(SetRemType.DEFAULT_TYPE)` always fails** (1.29.6-beta, Nov 3, 2026). The bridge handler `name:"setType"` validates `type` with `z.nativeEnum(SetRemType)`. `DEFAULT_TYPE` is `void 0` in the SDK, so the call is rejected with `[Invalid Method Arguments …]: rem.setType / type parameter: Required`. Plugins can set Concept (`1`) and Descriptor (`2`), but cannot set a Rem back to the default type. Neither can RemNote's own "Unset as Concept/Descriptor": it stores `"type": null`, which the Beautiful queue treats as no type at all (see [QUEUE_AND_PRACTICE.md](QUEUE_AND_PRACTICE.md#when-the-beautiful-queue-draws-a-basic-card-with-the-divider)). The raw `type` on a PluginRem is the stored field, so a `null` reaches the plugin unchanged.

**Tag instances list regardless of parent.** A tag Rem lists its tagged Rems in *All Tagged Bullets* whether or not they are its children, and a document queue already gathers a Rem's instances with all their descendants. Reparenting under a tag is a filing choice, never a discoverability or queue-scope one.

## Writing reviews: what the bridge passes, and what the host could take

Read in the bundle, 1.30.5-beta, December 2, 2026. Not run.

**The bridge is a closed list of 259 named handlers** (`{name: "…", permissionLevel: …}` registrations in `app.asar`). For reviews it has two: `card.updateCardRepetitionStatus({id, score})` and `queue.rateCurrentCard({score})`, which rates the card on screen only. Nothing removes or edits a history entry, sets a review's date, or reads `nextTime`.

**A `Card` from `rem.getCards()` cannot write a review** (run December 2, 2026, SDK 0.0.46). `Rem.getCards` builds its cards with the rem namespace's caller, so `card.updateCardRepetitionStatus(score)` asks the host for `rem.updateCardRepetitionStatus` and fails with *Invalid endpoint*. Get the card again with `plugin.card.findOne(card._id)` and call it on that one. Tagging a Rem with a powerup's own rem (Text to Speech `tts`, the plugin's Hide Parent) puts it in `tp` but not in `apu`: add powerups with `addPowerup(code)`.

**A review written by a plugin is dated now and has no answer time.** The handler calls

```js
card.updateCardRepetitionStatus({q: rem}, score, 0, 0, false, undefined, {}, false)
```

so `responseTime` and `revealTime` are 0 and `date` is the moment of the call. A tool that records a review made earlier (offline, on another device) can only deliver it late, and RemNote schedules from the delivery time.

**The host method takes more than the bridge passes.** Its signature is `updateCardRepetitionStatus(ctx, score, responseTime = 0, revealTime = 0, isCram, subQueueId, metadata = {}, s = true, addedExternally = false, forceNextRevealDate, forceEase, …, opts)`, and the entry it pushes is `{date: opts?.answerTime ?? now(), score, responseTime, revealTime, scheduled, isCram, subQueueId, metadata, addedExternally, forceNextRevealDate, forceEase, …}`. So the host can:

| Capability | How |
|---|---|
| store the answer and reveal times | 3rd and 4th arguments |
| date a review in the past | `opts.answerTime` (the queue passes its own `answerTime` here) |
| mark it "Added Externally" (the history popup shows an amber label) | 9th argument |
| set the next date or the ease by hand | `forceNextRevealDate` with score 4 (MANUAL_DATE), `forceEase` with score 5 (MANUAL_EASE), as the Edit SRS dialog does |
| replace the whole history and recompute the schedule | `card.overrideSetRepetitionHistory(history)`; used by the Edit SRS dialog's save and by `window.fixActiveNextTimeOnAllDecks` |
| recompute one card, or all | `card.recomputeCardStatus()`, `window.recomputeScheduleForAllCards` |

**None of it is reachable from the plugin's frame.** The frame has an opaque origin, and the marketplace rejects `requestNative`. Two carriers reach the host's realm, where `rspackChunk_remnote_client` gives the modules (as the plugin-event probe of November 24 did, see QUEUE_AND_PRACTICE.md):

- CDP, with the desktop app started with `--remote-debugging-port`. Desktop only, and while the port is open any local process can drive RemNote.
- A main-world content script of the Companion extension, when RemNote runs in Chrome (see the last section).

Module ids and minified names change with each release, so every call would have to be found by its signature and checked before a write. What it would allow: delivering a review with its true date and answer time, deleting or correcting one review, undoing a misrated card, moving a history to the new card after a re-cloze, merging histories. Not built; the Corpus Reader's flashcard practice (PSCPP-Semantic-Search `plans/reader-flashcards.md`) was designed to work without it.

Writing `remnote.db` from outside is not a route: the app holds the records in memory and syncs from its own log.

## Commands and UI

**Shortcut modifiers.** A plugin command's `keyboardShortcut` goes through the same `is-hotkey` parser as RemNote's own:
- `mod` = Cmd on Mac, Ctrl elsewhere;
- `cmd` / `command` / `win` = **Meta on every OS**, so `cmd+right` is Win+→ on Windows;
- `ctrl` = the physical Ctrl key, even on Mac;
- `opt` / `option` = Alt.

RemNote's built-in defaults are listed in [RemNote-Native-Shortcuts](../docs/RemNote-Native-Shortcuts.md), generated by `scripts/extract_remnote_shortcuts.py`.

**Plugin menu items can't be nested, and their icon is ignored** (read in the bundle, 1.30.1-beta, November 11, 2026). The `MenuItem` contribution only checks `id`, `name`, `location` and `action`. The Document menu and the Queue menu each read their items with `getAllForLocation(...)` and turn each one into a flat `{type: BASIC, id, label: name, startEnhancer: <fixed plugin icon>, action: () => item.action({remId})}`, placed after RemNote's own entries. Native submenus such as "Flashcards" are `type: NESTED` with an `options` array, which no plugin field can produce. `iconUrl` never reaches either menu, and unknown fields are dropped, so the only way to group items is one menu item that opens a plugin popup acting as the submenu.

**RemNote's Move Bullet and Add Tag popups can't be opened by a plugin** (read in the bundle, 1.30.4, November 17, 2026). They are methods of the host's own Rem object (`showSetParentPopup`, `showSetTagPopup`), called from the command palette, menus and the card table; no bridge handler reaches them or the command palette. Search & Browse draws its own (`src/components/RemPicker.tsx`, helper route `/search/pick`). RemNote's "Recents" there is the recently-opened-documents list (`UserDataStore.recentlyOpenedDocuments`, 10). The SDK's `search.search(text, contextRem)` does scope a search to a subtree (an `ancestor_ids` range); what it can't do is match all words or rank documents first.

**`setParent` without a position puts the Rem FIRST** among the new parent's children (SDK doc and host code agree). To append, pass the child count; `moveRems(ids, parent, position)` moves several in one call and keeps their order (the first via `setParent` with the rest as following siblings).

**A second toast can vanish.** A toast raised while another plugin toast is still visible can be swallowed: the call succeeds and nothing shows. Don't raise a "working…" toast before a result that may follow within seconds. Report failures with `showMessageDialog` (`src/lib/message_dialog.ts`) and keep toasts for success.

**A document's filtered widgets don't follow a zoom** (read in the bundle and seen in the app, 2026-10-26). RemNote computes the widgets of a document slot (`DocumentBelowTitle` and the like) in a reactive hook with empty dependencies, so `powerupFilter` is matched against the document the pane **first** showed. When the pane zooms in or out to another document, the same `Document` component stays mounted: a filtered widget mounted for a video Rem stays on under its parent, and one that didn't match the first document never mounts for a matching one. `getWidgetContext()` does follow (its `documentId` is read fresh on each call), but nothing tells the widget it changed: re-read it on `URLChange`, `CurrentWindowTreeChange` and `FocusedPaneChange`. For a per-document widget that must appear and disappear reliably, use one with no filter and decide inside (the local video player rides in `inc_rem_counter`).

**Host popups open below a floating widget** (read in the bundle and confirmed in the app, 1.29.1-beta, October 30, 2026). A floating widget's wrapper is `absolute z-50`, and a fake embed inside it paints in that layer. Popups go to `#controlled-popup-portal` at their own z-index: `forceZIndex` (the reader's Notes 12, Explain 20) or `!z-30` by default. So a `PDFWebReader` in a float opens its popups behind the float. Raising the whole portal (`position: relative; z-index: 60`) fixes it and keeps the popups' order among themselves. Scope it to the float with `body:has(iframe[...][src*="widgetName=..."])` so it ends when the float closes, and leave out tablets, where popups are `absolute` and the portal's `overflow: clip` would cut them (`SOURCE_FLOATING_POPUPS_CSS` in `src/register/widgets.ts`).

**The selected-text bar is not in the popup portal** (read in the bundle and seen in the app, 1.30.4, November 17, 2026). The formatting bar over a text selection is portaled into `<body>` as `div.fixed.popup-menu.rn-selected-text-menu`, at `z-30` (`z-40` when it is over a popup). An editor embedded in a float (`absolute z-50`) therefore hides it even with `#controlled-popup-portal` raised. Give it a z-index between the float and the raised portal, scoped to the float being open (`EXTRACT_EDITOR_POPUPS_CSS` in `src/register/widgets.ts` uses 55). This is the desktop bar; a phone or tablet draws a different one above the keyboard.

**A moved `PDFWebReader` misses every click until it is resized** (read in the bundle and confirmed in the app, 1.29.1-beta, October 30, 2026). The drawing canvas caches its on-screen origin in `canvasSizeModule.canvasX/canvasY` and converts clicks with `clientX - canvasX`. It re-reads the origin on mount and when its size changes, not when an ancestor moves, and `setFloatingWidgetPosition` changes no size. To force a re-read, change the embed's height for 150 ms: the SDK watches the placeholder's parent with a `ResizeObserver` and forwards its content size to the host, so padding on that parent is enough. Don't change the width, which rescales the page, and don't undo the change within the same host frame, or the canvas sees no change (`moveCount` in `src/components/SourceReaderView.tsx`).

**A stolen Esc can't tell what the cursor was in** (seen in the app with console logs, 1.29.1-beta, October 30, 2026). `stealKeys(['Escape'])` works and `StealKeyEvent` arrives, but by then `getFocusedRem()` and `getSelectedText()` are already empty, even with the cursor in an editor a moment before. A floating widget that wants to act on where the cursor was has to poll those calls and judge by the polls from before the key press (`src/widgets/pdf_source_floating.tsx`). The reader's Notes popup is not visible to plugins: a note below the divider reports as a focused Rem under the source, and the top field reports only a text selection.

**The focused Rem goes stale in a PDF or web reader; the pane's Rem does not** (reported by the user, then read in the bundle, November 11, 2026). Opening a PDF on its own in a pane sometimes clears `getFocusedRem()` and sometimes leaves it on the last Rem the cursor was in (often a Rem that has the PDF as a source), so a command that trusts it acts on a Rem no longer on screen. `getOpenPaneRemId(getFocusedPaneId())` reads the pane tree (`kT(paneId)?.remId`), so for a pane showing only a PDF or web page it is that document's Rem. A normal document pane returns the document, not the Rem with the cursor, so only trust it over the focused Rem when that pane Rem is an `UploadedFile` or `Link` (`src/lib/copy_rem_id.ts`).

**A queue command can run after the card it was pressed on** (seen in console logs, then read in the SDK bundle, November 4, 2026). Commands (`callbackId` messages) and events (`eventId` messages) reach a plugin through one `window.onmessage` handler, in the order the host sent them. A handler starts as soon as its message arrives, but its bridge calls wait behind anything else the iframe is doing. During a card priority cache flush (2-3 s), five Ctrl+Opt+↓ presses reached the command in bursts, three with the same `Date.now()`. The last press read "the card on screen" after the user had rated and the next card had loaded, and changed that card. Read the queue position on the first synchronous line of the action, before any `await`, and reject or reuse a resolution if a queue event arrived in between (`src/lib/queue_turn.ts`). Card Cluster siblings change without a queue event, so this can't see them.

## Multiple windows

**Each desktop window is its own renderer with its own plugin instance.** "New Window" (1.28.19+) creates another Electron `BrowserWindow` on the same `app://js/index.html`, so every window activates a separate copy of the plugin. Session storage, module state, `window.getOpenPaneRemIds()`, focus and URL all answer for that window alone, and the SDK has no call that reaches another one. The plugin iframe is sandboxed, so `BroadcastChannel` is not a channel either.

**`storage.setSynced` is per account, not per knowledge base.** Every plugin synced key lives in the main KB's `user_data` table, as `plugin|<pluginId>|<key>`; the other KBs' tables are empty (checked in `remnote.db` on 14 local KBs, October 30, 2026). A value that belongs to one KB needs the KB id in its key.

**`storage.setLocal` is the cross-window channel.** The windows share one database and relay store writes to each other (`upsertDocsFromOtherWindow`); plugin local storage lives in one of those stores (`local_stored_data`, key `plugin|<id>|<key>`). A value written in one window is readable with `getLocal` in the others a second or two later. Verified Oct 2026 with Pin Source Quote. The `StorageLocalChange` event fires only in the writing window, and a closing window cannot clean up after itself, so shared state needs a heartbeat and a TTL. See `src/lib/window_sources.ts`.

**A plugin cannot open a window** (read in the bundle, 1.29.1-beta, October 30, 2026). Windows are created only in the main process, by `createWindow()`, which takes no document. Its callers are the File menu item and its `CmdOrCtrl+Shift+N` accelerator, the macOS Dock menu, and an `openNewWindow` IPC listener that nothing in the preload or renderer sends. The SDK has no window call that reaches it. From the plugin iframe, `window.open` goes through `setWindowOpenHandler`, which denies `app://` and sends web links to the external browser. `remnote://` deep links from outside the app are delivered to an existing window (`getMainWindow()`). A `window.open('remnote://…')` is the one call the handler allows, but don't use it: the `remnote` protocol handler reloads the main window with `loadURL` and serves the app's index to the child (read in the bundle's main process, November 2, 2026, deliberately not run). So a floating widget can't leave its window, and no popup can hold a reader. What does work, confirmed in the app: leave a target in `setLocal` and have every window's index widget poll it. An open window, or a new one from `⌘⇧N` as soon as its plugin starts, claims the target and calls `openRem`, and `scrollToReaderHighlight` then reaches the highlight, including in a Text Reader PDF and a web article (`src/lib/open_in_window.ts`).

**Sidebars are per window since 1.30.x** (read in the 1.30.15 bundle, December 9, 2026). The five sidebar items below now carry `syncAcrossWindows: false`: the store skips the `BroadcastChannel` but still writes `localStorage`, so each window keeps its own sidebars and a new window starts from the last saved state. Requested in [support-reports/solved/REMNOTE_FEATURE_REQUEST_per_window_sidebars.md](support-reports/solved/REMNOTE_FEATURE_REQUEST_per_window_sidebars.md). *Before (through 1.30.5):* **a sidebar's open state and width were shared by all windows** (read in the bundle, November 2, 2026, not run). `LocalReactiveDataStore.sidebar` holds both sidebars' collapsed state (`collapseSidebarLastState-documentSidebar`, `collapseSidebarLastState-rightSidebar`) and widths. Each item's `set()` writes `localStorage` and posts to a `BroadcastChannel` named after its key, and every window applies what it receives, with no per-window option. A plugin can't step in: its iframe has an opaque origin, so it can reach neither the channel nor `window.LocalReactiveDataStore`, the SDK's only sidebar call (`openWidgetInRightSidebar`) goes through the same `set()`, and the marketplace rejects `requestNative`. What a plugin can do per window is `registerCSS`, which can hide a sidebar there but not hold it open. The left sidebar's toggle skips the store during a learning session (`inLearningSession`), showing it as a floating panel instead.

**A module-level id doesn't identify a window** (a bug shipped to testing, October 30, 2026). Every widget iframe loads its own copy of each module, so a random id made at module load differs between a window's floating widget and its index widget. A request tagged with the widget's id looked foreign to the same window's index, which took it and replaced the user's document. Publish the index's id in session storage, which is per window, and read it from there.

**A widget iframe can show an opaque box that nothing paints** (seen in the app, tested in Chrome, November 17, 2026). The browser gives an iframe an opaque backdrop when the colour scheme of its page's root differs from the one its host element uses: a light page in a dark host element shows white, a dark page in a light one black. RemNote's stylesheet has `iframe { color-scheme: auto !important }`, the SDK marks the page `body.light` / `body.dark`, and in the Beautiful queue's dark chrome (light theme) the toolbar widget showed as a white box although neither side has a background. Pinning both sides to the same scheme removes it: `html { color-scheme: light !important }` in the page and `color-scheme: light !important` on the iframe element through `registerCSS` (`useTransparentFrame` in `src/widgets/queue_toolbar_priority.tsx`, `TOOLBAR_FRAME_CSS`). `light dark` on the page alone fixes only a dark host element and breaks a light one when the system is dark.

**On a phone, `DocumentViewer` brings RemNote's mobile page chrome** (read in the bundle and seen on an iPhone, November 17, 2026): `PageHeaderMobile` (`.rn-page-header-mobile`, `data-covers-top-area="true"`) and a spacer `-mt-safe h-[var(--safe-area-inset-top)]`. In a floating widget they covered the first lines of the document. A float's wrapper is `div.absolute.z-50` and the fake embed is inside it, so CSS scoped with `div.absolute.z-50:has(iframe[src*="widgetName=…"])` can set `--safe-area-inset-top: 0px` and hide both there (`EXTRACT_EDITOR_POPUPS_CSS`).

## Theme variables in widget iframes

**`--rn-clr-*` reaches a widget only through RemNote's own stylesheets.** On activation the host sends `styleSheetHREFs`: every `<link>` in its document whose URL contains `/static`, `/assets` or `/offline_assets` (module 361710 in 1.28.48). The SDK links them into the iframe. Besides that, the iframe gets only the `setCustomCSS` channel (Custom CSS rems and active theme `theme.css`) and a `dark`/`light` class on `<body>`. The SDK itself defines no variables.

**On iOS the variables did not arrive** (seen Oct 2026). Every `var(--rn-clr-*)` resolves to nothing: text turns black and backgrounds transparent, which is unreadable in dark mode. The cause is unconfirmed, possibly the app-local stylesheet URLs not loading from the plugin's origin. `src/rn_remnote_vars.css` defines RemNote's values as a zero-specificity fallback keyed on `body.dark`. A widget without `style.css` gets it from the build (the base sheet, below); any other imports `rn_theme_vars.css`, which includes it.

**On iOS RemNote's utility and base rules do not reach a widget iframe** (measured on a screenshot of the priority popup, iPhone, December 4, 2026). In the popup none of RemNote's classes applied: no padding, no flex rows, `<h2>` at the browser's 1.5em, buttons with the system's pill and border. The colour variables did resolve that day, to RemNote's own dark values (`--rn-clr-content-secondary` gave 190 190 198), so the two no longer travel together on iOS as they do in the desktop file. Why is not known: the iOS build cannot be read from here.

**What a desktop widget frame holds** (read over CDP, 1.30.11, a widget that imports no CSS): the bundle's own `<style>` tags first, then all of RemNote's `<link>`s (`inter.css`, `comic-relief.css`, `offline_assets/dist/main-*.css`, `static/css/main.*.css` and some 25 lazy chunk sheets), then `App.css` from the plugin's own root, which the SDK links last. `dist/App.css` is `src/style.css` copied raw: the browser skips its `@tailwind` lines and applies the rest (html `line-height: 1.5`, the body font stack, the slider rules). `<body>` has `light` or `dark` and nothing else.

**RemNote does not give a plugin frame Tailwind's reset.** Its reset is written as `:where(.css-reset-children) :where(...)`, and no element of a widget frame is under that class. What does match plain elements: `button { font: inherit; color: inherit; background: inherit; box-sizing: border-box; border: none; outline: none; margin: 0; padding: 0 }`, `input { box-sizing: border-box; border-style: solid; border-width: 0; margin: 0; padding: 0 }`, `input[type=text] { appearance: textfield !important }`, RemNote's `input[type=range]` skin, `textarea { font-family: serif; font-size: 16px }`, `a { color: var(--rn-clr-content-secondary) }`, `:focus { outline: 0 }`, the body's colour and background, and the scrollbar. So in a widget without `style.css`, on desktop: headings and `<p>` keep the browser's margins, boxes are content-box, and `border`, `border-2` set a width with no style and draw nothing (on an `<input>` they do draw).

**RemNote's classes are not Tailwind's.** Same names, other rules. Of the class names in the plugin's source, 76 compute differently under our own Tailwind build than under RemNote's (the ones RemNote lacks included): `.text-xs` … `.text-2xl` set no line-height, `shadow`, `shadow-sm`, `shadow-md` and `shadow-lg` draw nothing, `ring`, `transform`, `transition`, `tabular-nums` and `font-mono` are written differently. And the palette is RemNote's own, numbered 0 to 100 and flipping with the theme:

- `text-gray-500`, `border-gray-200`, `bg-blue-500`, `text-red-600` and every other Tailwind shade above 100 do not exist. In a widget without `style.css` they do nothing.
- A few Tailwind names exist with another meaning: `bg-blue-50` is RemNote's strong blue (75 105 255), `bg-gray-100` and `hover:bg-gray-100` its darkest gray, `bg-gray-50` a mid gray.
- `text-white`, `bg-white` and `border-white` use `--rn-colors-white`, which is **black in dark mode**.
- `dark:` in our Tailwind build follows the system (`prefers-color-scheme`), not RemNote's theme.

For theme-aware colour in such a widget use RemNote's semantic classes (`rn-clr-content-secondary`, `rn-clr-content-negative`, `rn-clr-border-opaque`, `rn-clr-background-light-accent`, 43 of them) or an inline `var(--rn-clr-*)`.

**The base sheet** (v1.0.294). A widget that imports no stylesheet (42 of 95) is laid out on desktop by the rules above and was unstyled on iOS. Importing `style.css` into them would not reproduce desktop: it adds the reset and our Tailwind's wording of the classes, and changes how they look on a computer. Instead webpack puts ahead of every widget that does not import `style.css` (`widgetEntry` in `webpack.config.js`; 41 widgets, `card_info_bar_light` is left out to stay small):

- `src/widget_base.css`: RemNote's plain-element rules and the page rules of `style.css`;
- `src/widget_base_utilities.css`: RemNote's own rules for every class name found in `src`, copied from the installed RemNote by `scripts/widget_base/extract_remnote_utilities.js` (25 KB; a rule is taken when every class in its selector is a token of our source);
- `src/rn_remnote_vars.css`: the fallback for RemNote's variables.

They sit before RemNote's links, so on desktop RemNote's rules win and nothing changes. `src/lib/widget_base.test.ts` runs the script with `--check` and fails when the source uses a RemNote class the copy lacks (run the script again), and when the base uses a variable with no fallback.

Measured in headless Chrome against 1.30.11's real stylesheets, for 500 class names on five kinds of element plus 31 bare elements, light and dark: desktop with the base equals desktop without it in every computed property; the phone case (base, no RemNote stylesheet) equals desktop except `transition-property`, where autoprefixer drops the `-webkit-` duplicates. The priority popup's markup renders pixel-identical in the three cases. Not yet seen on an iPhone.

**`--rn-clr-border-primary` and `--rn-clr-blue` are not RemNote variables.** The plugin invented them and `rn_theme_vars.css` defines them. In a widget that does not import that file they are undefined: `border: 1px solid var(--rn-clr-border-primary)` draws nothing (the section cards of the priority popup have no border on desktop), and `var(--rn-clr-blue, #3b82f6)` takes its fallback. 19 base widgets use the first. That is why the fallback is two files: `rn_remnote_vars.css` holds only names RemNote defines and goes to every widget; `rn_theme_vars.css` imports it and adds the two. A name of our own in the first file would switch those borders on everywhere.

## Build traps

**Never import from a widget file.** Every `src/widgets/*.tsx` is a webpack entry that calls `renderWidget(...)` when loaded. Importing a component from one runs that `renderWidget` inside the importing widget: the wrong widget renders, and React throws minified error #40 on deactivate. It only shows in the production build. Shared UI belongs in `src/components/` or `src/lib/`.

**New widget files need `npm run dev` restarted.** Webpack entries are globbed at startup.

**Never use a dynamic `import()`.** A lazily loaded chunk always fails in RemNote. In production, the plugin sandbox evaluates it as a classic script, so the `import.meta` banner throws `SyntaxError` and then `ChunkLoadError`. The dev server 404s it (`missing: http://localhost:8080/vendors-src_lib_….js`). The caller's try/catch usually hides the failure. It happened four times: `highlightActions` (Jul 2026), `priority_bands`, `shared_read` (`9304.js`, v1.0.222), and `card_priority` (`4071.js`, Nov 12 to 24 2026). The last one broke the Mastery Drill Priority Cap: the check failed, was caught, and let every card in. That was its only lazy load; the tracker's `card_priority` imports were already bundled inline. `LimitChunkCountPlugin({ maxChunks: 1 })` did not prevent it, because a lazy module shared by several entries stays one chunk. Since Nov 24, `module.parser.javascript.dynamicImportMode: 'eager'` inlines every `import()` into its entry. Still write static imports: if one breaks a node test, add the missing value to `src/lib/sdk_test_stub.ts`; if it creates a cycle, import from a leaf module.

## A Chrome extension can host RemNote and reach plugin frames

Tested Nov 1, 2026 on Chrome 156 with `spikes/companion-extension/`, on the web client inside the extension's side panel.

- **Embedding works for any extension.** An iframe of `https://www.remnote.com/clipper?clipperURL=…&clipperTitle=…&clipperId=…` loads with no `x-frame-options` or `frame-ancestors`, although the response status is 404. It shares the browser's session and storage, so there is no second sign-in or KB download.
- **The app waits for `loadFrame`.** An embedded page does not start until a content script in that frame posts `{function: 'loadFrame', data: {}, messageId, nonce}`. A few embedders are exempt by origin (Notion, ClickUp and others); extensions are not.
- **Page commands answer any extension.** `getRemById` replied to a `chrome-extension:` origin that was not the Clipper.
- **Plugin frames can reach the extension.** A plugin frame's `window.parent.postMessage` reaches a content script on the RemNote page, which can reply through `event.source`. Round trips averaged 1 ms. RemNote's host ignores messages lacking `isIntendedForRemNoteAPIMain`.
- **The full path works:** page content script → `chrome.runtime` → panel page → `postMessage` to the RemNote frame → plugin frame, and back. Tabs reach the panel through `runtime.sendMessage`, and the panel reaches a tab through `tabs.sendMessage`. A frame inside the panel has no tab id, so the panel talks to it by `postMessage`.
- **Content scripts also run inside sandboxed plugin frames,** including in the page's own world, which gives a second possible channel.
- **A development plugin did not load in the panel:** a plugin at `localhost:8080` never appeared there, and a fetch from that frame failed, with the dev server possibly not running at the time. Test through a published unlisted plugin instead.
- **The real plugin works from the panel.** On Nov 1, 2026, in a small throwaway KB, the published test plugin (`incremental-everything-plus` 0.0.53) ran in light mode with platform `web`. Its first message arrived about 13 s after the panel started loading. A selection on the page became an Incremental Rem under the page's document in 608 ms, with `getOrCreatePageDocument` supplying the document's id. This has not been measured on a KB the size of the main one.
- **Page features work in Chrome.** The user confirmed Add Extract, CSS Highlight API painting, restoring after reload, read points and heading import on real pages, including a GitHub page. No timings were kept, because the test panel cleared its page results on each Start.
- **A plugin frame's content script can hold a `chrome.runtime` port to the panel,** with `port.sender.url` naming the frame, so the plugin's identity can be checked. Tested on 0.0.55: connected in 12 s, and an extract with the priority popup took 242 ms.
- **A side panel cannot take the keyboard focus from the page.** `window.focus()`, `frame.focus()` and `contentWindow.focus()` in the panel did not work after a key press on the page, so typing in a popup there needs one click first (Chrome 156).
- **Do not pass web page text through `richText.parseFromMarkdown`.** It reads text as commands. `→` became a flashcard separator (`{i: 's'}`), an escaped `\\[30\\]` became block LaTeX, and a linked image became a text link to its page, with the image's address as the text (Rems `yEqpu9rDIr4ezlxWh` and `S6MjYuQq9xq1G4ylk`, Nov 1, 2026). A plain `![alt](url)` does become an image, with the alt as its `title`, but anything after the address lands in `url`. Build rich text directly: `{i: 'i', url, width, height}` (the size matters in the queue), `{i: 'x', text, block}` for LaTeX, and `{i: 'm', text, iUrl}` for web links.
- **Wikipedia formulas** carry their LaTeX in `annotation[encoding="application/x-tex"]` inside hidden MathML, wrapped as `{\\displaystyle …}`, next to an SVG fallback image with the same text as `alt`.
- **`/clipper` creates documents.** `focusDoc`, `getOrCreatePageDocument` and a `clipperURL` in the address all get or create the page's Link Rem and document, and there is no way to open a page's document without that. `/clipper` with no `clipperURL` skips it, and leaves a loading spinner until `focusDoc` is called.
- **A panel per tab.** `chrome.sidePanel.setOptions({tabId, path, enabled: true})` followed by `open({tabId})`, with no `default_path` in the manifest, gives a panel that Chrome hides on other tabs. Nothing may be awaited before `open`, which needs the user's gesture. `setPanelBehavior({openPanelOnActionClick: false})` is needed for `action.onClicked` to fire, and persists across reloads.
- **After an extension reload,** a page opened before it keeps running the old content script, whose `chrome.*` calls fail with "Extension context invalidated". `chrome.runtime.id` is undefined there, which is how to detect it.
