# The flashcard queue, from a plugin

How RemNote's queue treats plugin callbacks, events and skips, and what a plugin can launch or embed. Measured and read from `app.asar` between August and September 2026. See also [CARD_STATE_REFERENCE.md](CARD_STATE_REFERENCE.md) for card states.

## GetNextCard has a ~1 second deadline

RemNote awaits the `GetNextCard` callback with an internal deadline of **about 1000 ms**. In August 2026 a 993 ms response was shown and a 1088 ms one dropped. Past it, RemNote shows a flashcard of its own and silently discards the plugin's answer: no error, no event, nothing in the log. This is why large knowledge bases "stopped injecting Incremental Rems" while a small test KB was fine.

The cost is not computation (sorting 5,525 IncRems took 0–3 ms). It is **bridge queueing**: two trivial scalar reads took anywhere from 13 ms to 631 ms depending only on how busy the plugin bridge was. Shrinking the payload made no measurable difference.

The fix (v1.0.39): `src/lib/queue_prefetch.ts` keeps gates, settings, the due count and a buffer of pre-verified candidates in module state, and **`getNextCard` is strictly synchronous, with zero `await`s on every path**. An `await` before a return brings the bug straight back.

A served candidate counts as shown only once the *next* call's `queueInfo` proves it: `cardsPracticed` rose by one while `numCardsRemaining` held. The duplicate call at queue open is a queue-entry artifact, not a timeout retry.

## The first card of a queue is never a plugin card

When a queue opens, `loadCards` picks the first card in a `"critical"` preload, and the plugin card provider returns early in that mode (`if (this.pendingPluginCard || mode === "critical") return`, read from `app.asar` in October 2026). `GetNextCard` is first called in the `"full"` preload that runs **after** the first pop, and its answer is stored as `pendingPluginCard` for the next pop.

So a queue with due IncRems but **no due flashcards** always opens on "Great job! You've finished practicing for now.", however fast the plugin answers: the first pop finds nothing, and the end screen never pops again. The November 2025 fix (computing the scope inside `GetNextCard`) only addressed the timing, and RemNote's provider no longer allows timing to matter.

`queue.removeCurrentCardFromQueue` is the way out. On the end screen there is no current card to remove, so the call only pops: it shows the pending plugin card if there is one, and its trailing `"full"` preload calls `GetNextCard` again if there is not. An empty pop runs `notifyClearedQueue`, which plays the confetti again. `queue.rateCurrentCard` is the wrong tool here: off a card it calls the screen's `onContinueLearning` / `onStopLearning`. The end screen is the one state where `getCurrentQueueScreenType()` returns `undefined`. `src/lib/queue_empty_start.ts` implements the rescue.

## QueueLoadCard fires without a card id

In a document's Practice All queue, every card change also fires a `QueueLoadCard` **with no `cardId`**, and RemNote moves past it by itself. Calling `removeCurrentCardFromQueue` on those lands 100–400 ms later, after the real card has loaded, and removes the real card instead. The emptied queue reloads and the loop repeats (440 removals in one test).

Ignore id-less loads. Before any skip, confirm with `plugin.queue.getCurrentCard()` that the card is still current, and keep a circuit breaker.

## The next card loads before the rating is reported

Read from the 1.28.19 bundle and confirmed in a Learn New session, 2026-09-28. The answer handler runs `this.updateRepetitionStatus(score)`, which advances the queue; `setCurrentCard` then emits `QueueLoadCard` for the next card synchronously. `QueueCompleteCard` for the rated card is emitted afterwards and deferred (`L6(async () => emitPluginEvent(QueueCompleteCard, {score, cardId}))`). A listener that updates state on the rating therefore judges the next card without it. The next card is often a sibling cloze of the one just rated, and always is with "In Order".

Treat a card the queue has left behind as seen when the next card loads, not when its rating arrives. `src/lib/queue_cooling_skip.ts` does this (`noteSeen`).

Going back with the left arrow reloads the previous card with an ordinary `QueueLoadCard`. The card you left gets no `QueueCompleteCard`, and it loads again when you move forward. Observed 2026-09-29: a card rated Again, the next card left unrated after 3.5 s, then both loaded again. So a card seen earlier in the session can come back. It must never cool itself: its own sighting is left out when it is judged (`verdictForCard`).

## Card Cluster ratings emit no QueueCompleteCard

Read from the bundle and confirmed in the database, 2026-10-04. The queue's `answerCard` emits `QueueCompleteCard` only when `this.answerCardOverride?.(score)` is falsy. The Card Cluster renderer defines `answerCardOverride`, writes the repetition itself (`submitAnswerWrite` → `updateRepStatusInner`), moves to the next sibling (`goToNextCompoundCard`) and returns `true`. So a cluster member's rating reaches no plugin rating event, even when it is the only member of its cluster in the queue.

`GlobalRemChanged` can stand in for it only in part, because it never names the rated Rem. `Card.update` writes the Cards collection and emits nothing. A rating calls `Rem.update`, which emits the event, in two places: `onFinishedCard` on the practiced document for scores other than Again and Too Early, and `updateDeckInCounts` on each ancestor deck when the card goes from due to not due. Logged on 2026-10-31: a normal and a cluster rating, both Good, each fired one event naming the practiced document 35–50 ms later, and the rated Rem's last write stayed before the rating. An Again on a card that was not due should fire neither.

An earlier fallback ran on that event and read the history of `clusterVisibleCardId`. In a test on 2026-10-31 it recorded the first three siblings of a real `cc` cluster about 190 ms after each rating and missed the fourth; an earlier pass also missed the last card rated. The likely cause, not confirmed, is that the last sibling leaves the cluster at once, so `QueueLoadCard` clears the key before the fallback reads it. `src/lib/cluster_rating_readback.ts` replaced it: it keeps its own list of cards seen on screen and reads their history 1.5 s after a card change.

Two cards of `cc` parents had Good ratings stored with the drill document as `subQueueId` and were still in `finalDrillIds`. The card's `repetitionHistory` is the only reliable source: read it back after the next card change (`reconcileRatings` in `src/lib/mastery_drill_native.ts`; the popup drill's `registerDrillCardRatingListener` does the same for the card `QueueLoadCard` named).

Rechecked in the bundle on 2026-10-31. `answerCardOverride` is assigned once, in `SpacedRepetitionCardCluster`, and every path returns `true`. The other emitters with a card id are the leech screen's Skip and Edit Myself, which pass that card's own id. So `cardId` in `QueueCompleteCard` is always the card rated, never a cluster anchor. Don't refine it with `clusterVisibleCardId`: that key names the card on screen, which may already be the next one. Replacing it when both cards shared a Rem put a never-reviewed cloze into the drill in place of the sibling rated Again.

Still true on 1.30.5-beta, checked live on 2026-11-24. A listener was registered on the host's own plugin-event registry (module `644430`, `addPluginEventListener`, reached through `rspackChunk_remnote_client`) over CDP. A five-member sorting cluster produced five `RevealAnswer` events, each with the tested member's `cardId` and `rem`, and no `QueueCompleteCard` at all, not even for the last member. `QueueLoadCard` fired only when the queue left the cluster: first with no card id, then with the next card. The ordinary card after it produced `QueueCompleteCard` (score 0), 130 ms after the next card's `QueueLoadCard`. So `RevealAnswer` is the one per-member queue event a cluster emits.

## Card Cluster Extra Details come from the loaded member, not the tested one

Read from the 1.30.5-beta bundle on 2026-11-24. The base card class renders the Extra details as `<ExtraCardDetail rem={this.props.quantum}>`, together with the `FlashcardExtraDetail` widget slot (context `remId` and `remContextToFilterPowerups` are also `this.props.quantum`). `this.props.quantum` is the member whose card the queue loaded. `SpacedRepetitionCardCluster` overrides `currentRem()`, `remForCurrentActionItem()` and `getCurrentActionItemOverride` to follow `state.currentCompoundCardIdToTest`, but not this block. `initialize()` starts on the first due member in cluster order. So when the loaded member isn't that one, every member of the cluster shows the loaded member's ECD. The context's `cardId` does follow the member being tested.

There's no placement that fixes it: the ECD lookup only reads the given Rem's children (and Rems included through portal children). The plugin works around it since v1.0.256 with the `cluster_extra_detail` widget, a `FlashcardExtraDetail` widget with no powerup filter. It resolves `ctx.cardId` to its Rem, draws that Rem's ECDs, and hides the native block when the two differ (`src/lib/cluster_extra_detail.ts`). In Super Light Mode the widget is registered only while `card_info_bar_light` finds `ctx.remId` and the Rem of `ctx.cardId` to differ (the host's widget list is reactive, so `registerWidget` / `unregisterWidget` take effect during a queue; registering twice adds a second copy). `card_video` reads `ctx.remId`, so it has the same problem on cluster cards. Report for RemNote support: [support-reports/REMNOTE_SUPPORT_REPORT_card_cluster_extra_card_detail.md](support-reports/REMNOTE_SUPPORT_REPORT_card_cluster_extra_card_detail.md).

## A skip buries the card's siblings

`removeCurrentCardFromQueue` runs every provider's "before pop" hook. The bury provider records the card in `UserDataStore.recentlySeenCardsTuples` (synced, entries last 60 minutes), exactly as if it had been answered.

A recently seen card **buries every other card of its Rem**: forward, backward and cloze are wildcards, but the card itself is not buried. For a descriptor's backward card, the parent's backward card is buried too, and so are the members of the selected Card Cluster.

The plugin API passes only `addToBackStack`, so there is no way around it, and plugins cannot read or clear the tuples. Buried cards come back through the **"Time to Take a Break"** item (`PracticeBuried`, QueueItemType 22), which arrives as an id-less `QueueLoadCard`. Its *Keep Practicing* button has no plugin API.

**Practice All progress** is stored per sub-queue id in `cramQueue.finishedCards.<docId>`, and skipped cards count as finished. Re-entering the same document asks "Continue where you left off?", so use a fresh document per session.

## Queue order is random

The queue controller chains providers:
- `random`: each card is spliced in at a random position. `in_order` is used only for the ordered routes, and a clusterer when clusters are on;
- `new_and_stale`: holds new and stale cards back behind the per-day limits;
- `bury_protection`;
- the cluster selector.

The order of portals in a document is irrelevant. The only order control a plugin has is the **size** of the document it queues (small bursts).

## New bidirectional cards have no preferred direction

Read from the `app.asar` of October 30, 2026, and measured in the main knowledge base on 2026-10-31. Nothing in a spaced or Practice All queue serves front → back before back → front, and concepts get no special case.

- **No clusters:** the `random` provider splices each card in at a random position.
- **Clusters on:** `addCardsFromRemTinygraph` runs `shuffle([forward, backward, cloze])` and stops at the first group that adds a card.
- **New cards:** `new_and_stale` releases them with `_.sample`.
- **First one wins:** whichever direction is served first buries the other for 60 minutes (`hasSpoiler`).

In the database, of 1,052 concept Rems first practised since 2023, 46.6% started with the forward card (±3.0). Since 2025 it was 45.7% of 291. Rems first practised in 2016–2020 are almost all forward; the likely cause is that their backward cards were enabled later, but this was not checked. The filter for "both cards born together" uses the card's `m` field, so it is approximate.

Not settled: the order `graph_todays_cards` returns inside the WASM module. It does not matter for the routes above, which reshuffle it, but In Order routes keep whatever order they receive.

**Forcing back → front first.** A plugin skip works against this: skipping the forward card records it as seen, which buries the backward card for 60 minutes ([A skip buries the card's siblings](#a-skip-buries-the-cards-siblings)). The exception is Learn New, where In Order has no bury provider and Shuffled only defers buried cards to the end of the batch. The controller's `moveCurrentCardToBackOfQueue` does not go through the bury hook, but the SDK does not expose it. `rem.setPracticeDirection('backward')` avoids the queue altogether.

Measured on 2026-10-31 on six test concepts: a forward card with no reps loses its record when the direction goes backward-only. A later `'both'` writes a new record, due at once. This differs from a card with reps, whose record survives ([CARD_STATE_REFERENCE.md](CARD_STATE_REFERENCE.md)). The new record has a new card id.

The deleted card can still be served. The queue's loaded batch keeps it, and after Keep Practicing it fired `QueueLoadCard` with an id found only in `deleted_cards`. A plugin that changes a direction during a queue has to remember those ids and skip them when they load.

## "Need to Learn" cards and the Learn New queue

Read from the 1.28.19 bundle and the local database, 2026-09-26.

**Storage.** Neither a powerup nor a slot. Two raw document fields, both named `ny`:
- the card doc's `ny` (`NOT_YET_LEARNED`), which marks the card as waiting in Learn New;
- the Rem doc's `ny` (`IS_OR_WAS_NEED_TO_LEARN_CARD`), a sticky "came from AI/import" marker. It is not required for Learn New: in this KB, 1,262 cards carry `ny` but only 6 of their Rems do.

A card created with the flag has no `ny,u` timestamp. `card.isNotYetLearned()` is simply `!!card.ny`. Document and Practice All queues (`allCramItems`) drop these cards unless called with `includeNeedToLearnCards`.

**Leaving Learn New.** A card loses `ny` only when it is answered **Hard, Good or Easy**. Forgot, Skip (written as a `TOO_EARLY` rep) and Reset keep it. Learn New answers are stored as `isCram: true` reps with the page's `subQueueId`. The only native way to clear the flag without answering is the **"Need to Learn" switch** in a Rem's flashcard menu (`Hierarchy Editor Rem Card Menu`). It rewrites every card of that one Rem, and there is no bulk version.

**Why siblings run back to back.** The page is `/need_to_learn/:examId/:documentId/:order?` (`NeedToLearnQueuePage`). Its `order` is `in_order` (the default) or `shuffled`. The selector sends one document at a time, often a handful of cards from one or two Rems. The two orders build different queues:
- **In Order** (`showInOrder` → the controller's `inOrder`): the controller builds only the `in_order` provider, with no `new_and_stale` and **no `bury_protection` at all**. Cards came in cloze order, each sibling right after the other (round-robin since 1.30.x, see below). The same goes for every In Order queue (`/flashcards/:id/ordered`), not only Learn New.
- **Shuffled**: `bury_protection` is in the chain, but the page passes **`skipCheckpoints: true`** and the provider's constructor sets `practiceBuriedCards = r.skipCheckpoints`. A spoiled card is still set aside while unspoiled cards remain in the loaded batch. Once only spoiled cards are left, they are served at once, with no hour's wait and no "Time to Take a Break". `shouldWaitForExternalCardsBeforeBuried` is also false here, so the next batch is not fetched first.

**RemNote's 1.28.48 change** (support said "fixed", Oct 2026; diffed against 1.28.45, 2026-10-15). The bury provider gained `latestSpoilerSeenAt`, `orderByLeastRecentlySpoiled` and `takeLeastRecentlySpoiledBuriedCard`. When buried cards are released, the card whose latest spoiler was seen longest ago now goes first. Before, they went first in, first out. That spreads the siblings of several Rems apart in Shuffled Learn New, and after Keep Practicing in normal queues. It does not restore the hour, and a batch holding one Rem's clozes still runs them back to back. Unchanged in 1.28.48: the In Order chain, `practiceBuriedCards = skipCheckpoints`, the 60-minute window, the spoiler tuples, `NeedToLearnQueuePage` and the Learn New item loader. The plugin's cooling skip is still needed in both orders.

**Round-robin order (shipped between 1.28.48 and 1.30.5; checked in 1.30.15, 2026-12-09).** This is Soren's second Oct 15 change. A new helper (rspack module 184040, export `z`) groups the cards by Rem. Each Rem gets "rounds": its forward card, then its backward card, then **all its Hide All, Test One clozes together as one round**, then each other cloze on its own, in cloze order (occlusion clozes in occlusion order). Cards are then sorted by round, then by the Rem's first appearance, giving R1C1, R2C1, R1C2, R2C2, … It replaces the old R1C1, R1C2, R1C3 order in:
- the Learn New item loader, for **both** orders: `z(order === "shuffled" ? _.shuffle(cards) : cards)`. The shuffle runs *before* the sort, so Shuffled now randomizes only the order of the Rems. Within a Rem the order is fixed, and every Rem's first card comes before any Rem's second.
- In Order document queues (`showInOrder` → `z(cards)`), the in-order filtered queue, and the PDF/quiz learning page.

What it does not fix: siblings are only N−1 cards apart, N being the number of Rems still in that round, so minutes rather than an hour. When the batch holds one Rem, or one Rem has more clozes than the rest, the tail still runs back to back. Example: A has 5 clozes, B has 2 → A1 B1 A2 B2 **A3 A4 A5**. In Shuffled the bury provider sets A4 aside, then releases it at once, because only spoiled cards are left.

**"Fixed in 1.30.12" (support, Dec 5–8 2026): nothing in this path changed.** Diffing every module of app.asar 1.30.5 against build_overrides 1.30.15, with minifier renames ignored, shows these unchanged: `NeedToLearnQueuePage` (still `skipCheckpoints: true`, `showInOrder: order === "in_order"`), the Learn New loader, the round-robin helper, the bury provider (`practiceBuriedCards = t.skipCheckpoints`, 60-minute window, least-recently-spoiled release), and the controller chain (In Order = `in_order` provider only, no `bury_protection`). The only bury-adjacent change is in the **daily** queue loader (`loadTodaysCardsOrExamCards`): it now passes `buriedCardIdsInQueue`, so cards the bury provider is holding are no longer counted as skipped when the loader works out how many cards it still has to fetch. Learn New loads through `getCramItems` and never reaches that code. The SDK `Card` still copies no `ny` field (`isNotYetLearned` / `setNotYetLearned` not exposed). The plugin's cooling skip is still needed in both orders.

**From a plugin.**
- The plugin **can't read or write `ny`**. The SDK `Card` copies only `_id`, `remId`, `type`, `createdAt`, `history`, `activeNextTime` and `timesWrongInRow`, and no bridge method sets the field. `updateCardRepetitionStatus(GOOD)` would clear it, but only by recording a fake review.
- It **can tell it is in Learn New**: `plugin.window.getURL()` starts with `/need_to_learn/`. Flashcard widgets and queue events work there, as the Priority badge and live session recording show.
- So a plugin-side bury is possible. `src/lib/queue_cooling_skip.ts` (Sep 2026) does it with the Priority Queue's cooling engine, in Learn New and in spaced-repetition queues. The skipped card keeps `ny` and returns in a later batch. Still to measure: whether a skip here also writes Practice All-style `finishedCards` progress.
- A per-card live check is too slow for a reveal mask: the first time a Rem appears, the tree walk plus the Card Cluster probe is 12–20 round trips (915 ms measured). `QueueLoadCard` carries only `{cardId}` (bundle: `emitPluginEvent(QueueLoadCard, void 0, {cardId})`), so one read per load is unavoidable. The rest is judged when the queue opens, from the scope the plugin's QueueEnter writes to `currentScopeRemIdsKey`. The host broadcasts every `setSession` as `StorageSessionChange` with the value as payload, to every realm, the writer's included.
- Cooling covers RemNote's hour-long bury without a rule of its own. Every rating in a 90-day sample of this KB scheduled the card's next repetition at least 60 min ahead: Forgot and Skip exactly an hour, Hard/Good/Easy a day or more. A just-rated sibling is therefore "not due", which is cooling's condition, for at least that hour.
- The clean fix is on RemNote's side: keep `bury_protection` on in this queue, and add `card.isNotYetLearned()` / `setNotYetLearned()` to the SDK.

## Launching a queue

The SDK has no `startQueue`, but `plugin.window.setURL(url)` is implemented as `FlowRouter.go(FlowRouter.coerce(url))`, and RemNote's own `rem.practice()` is `FlowRouter.go("Flashcards.subQueue", {id})`:

| Route | Mode |
|---|---|
| `/flashcards/:id` | normal practice |
| `/flashcards/:id/all` | Practice All |
| `/flashcards/:id/ordered` | in order |
| `/flashcards/:id/all_no_srs`, `/ordered_no_srs` | no-SRS variants |
| `/flashcards/:id/need_to_learn` | need to learn |

`plugin.window.setURL('/flashcards/' + docId)` launches practice for a document. The Priority Queue uses it.

**A queue over an arbitrary set of cards is out of reach.** RemNote's `openFilteredQueue(cardIds, …)` writes the ids to the **host window's** `localStorage` (`queueFilteredCardIds`) and routes to `/filtered_queue/:kb` (also `/all`, `/ordered`…). A plugin iframe has its own origin: `storage.setLocal` writes a namespaced `plugin|<id>|<key>` store, and no SDK method wraps `openFilteredQueue`. The workaround is a document of portals, with card-level filtering done by skipping.

## The SDK `<Queue>` embed

- It renders RemNote's queue with **`inArticle: true`** on every path, and `QueueProps` offers only `cardIds`/`folderId`. Every flashcard and queue widget slot is `enabled: !inArticle && …`, so **no plugin widget renders under a card inside it**: Flashcard, FlashcardAnswer, FlashcardAnswerButtons, FlashcardExtraDetail, FlashcardUnder, QueueToolbar and QueueBelowTopBar are all off.
- It is a **fake embed**: the plugin iframe holds only an empty `div.js-fake-embed` placeholder, and RemNote paints the real component in a layer **above** the iframe at that position. Plugin overlays, whatever their z-index, are hidden beneath it. The SDK re-sends the position on any attribute change in the plugin's DOM (a MutationObserver), so moving the wrapper off-screen (`position: fixed; top: 200vh`) hides the embed without unmounting it. Unmounting a `<Queue>` fires QueueEnter again and starts a new session.
- The `DocumentViewer` fake embed mounts the real `Document` component, where DocumentBelowTitle and DocumentAboveToolbar widgets **are** enabled. Not yet confirmed at runtime.

## Flashcard widget slots and the Beautiful queue's bottom

Read from the 1.28.19 bundle (`renderSR`, `SwipeQueueHOC`, the insight scroll layout `sQ`). Not yet tried at runtime.

- **FlashcardAnswerButtons replaces the native buttons.** The slot's `componentToRenderIfNoWidgets` holds the answer buttons, type-in answer, MCAT indicator and "Grade yourself" hint. Any matching widget swaps all of them out. It is only safe for Plugin queue items, which is how `answer_buttons` uses it.
- **FlashcardUnder** is the last child of the card content, inside the scroll surface. Its widget is part of the height RemNote measures for the card.
- **QueueBelowTopBar** is the only slot pinned in place, at the top of the box. Its wrapper (`widgetClassName: "rn-queue__widget-below-top-bar w-full"`, read from the 1.28.62 bundle) is a flex child of the box **without `shrink-0`**. When a revealed answer makes the card taller than the box, flexbox shrinks the wrapper, and its `overflow: hidden` clips the widget's lower part. Any widget there taller than one line needs `flex-shrink: 0` on that wrapper (QUEUE_VARIANT_CSS in `src/register/widgets.ts`).
- Every widget iframe sits in `div.fade-in-first-load.relative` with inline `transform: rotate(0); overflow: hidden`. That wrapper is a containing block and a stacking context, so a `position: fixed` iframe stays trapped inside it. To relocate a widget, move the wrapper.
- **Beautiful bottom controls** are `div.beautiful-queue-bottom-controls-overlay` (`absolute bottom-0`, `z-[10000]`, `pointer-events-none`) wrapping a transparent `.spaced-repetition__bottom`. The backdrop behind the buttons is `.beautiful-queue-bottom-fade-mask` (`z-[9998]`). A ResizeObserver reads the overlay's `offsetHeight` into `--beautiful-queue-bottom-controls-height` on the HOC root (`.spacedRepetition`), and also into `bottomControlsHeight`.
- **The AI insights panel ("Explanation") is not pinned.** It is in-flow after the card content. A computed spacer (`scroll height − controlsHeight − 16 − card height − 16 − min(insights, 100)`) lands it just above the controls, and the card content goes `--sticky` (`position: sticky`, so it is a stacking context) when there is room. If the controls get taller, the Explanation moves up with them. Padding on `.spaced-repetition__bottom` does this, because it grows the overlay's content box and the ResizeObserver fires. Padding on the overlay itself would not trigger the observer.
- **The insight scroll layout has its own filler (October 2026).** After the card stage and the insights anchor, RemNote added an empty `div.beautiful-queue-card-free-space.grow` before the bottom fade spacer. It was in the live DOM but not in the 1.28.45 `app.asar`. Any rule that makes the card stage `flex-grow: 1` to fill the box now shares the free space with that div, which shows as a blank band above the answer buttons. Set its `flex-grow` to 0 alongside.
- **Anything between the widget and the HOC root that becomes a stacking context hides a relocated widget.** Its z-index is then scoped below the mask (`z-[9998]`). An opacity animation on `.rn-queue__content` with a forwards fill (`both`) does this for the whole card, even though the final opacity is 1. Use `backwards` when the end value is the natural one.
- **On a phone the buttons leave the box.** When Beautiful + `Env.mobile.mode.isPhone` (and not showcase, preview or in-article), the answer buttons are portaled into `div.queue-beautiful-mobile-bottom-controls`, a sibling below the box (`relative min-h-[112px] w-full shrink-0 p-2`). The HOC gets no children, so it renders no overlay and no fade mask, and `--beautiful-queue-bottom-controls-height` stays `0px`. The Explanation spacer is computed from the scroll surface's `clientHeight` (ResizeObserver), so padding the bottom of `.spacedRepetition` shrinks the surface and moves the Explanation up. `.spacedRepetition` is `overflow-hidden`, which clips anything placed below its bottom edge.
- **The suggested-grade tab.** After a type-in answer is graded, RemNote highlights one button (`suggestedAnswerButton()`: Good or Easy if right, Again if wrong). It hangs an absolute "↵ Enter" tab above it (height 25, `top: -25px`; "Say 'Done'" while voice-listening). On desktop only that button gets `border-t-transparent rounded-t-none`, so `.rn-queue__answer-btn.border-t-transparent.rounded-t-none` detects it. With swipe gestures on (`tF.t()`), every button instead shows a 25px "← Left"/"→ Right" label above it, with no class hook.

## When the Beautiful queue draws a basic card with the divider

Read from the 1.29.6-beta bundle and the local database (2026-11-03). The helpers are module 552780 (predicates `ex` basic, `ET` concept, `VS` descriptor; divider `aQ`, `data-test="Beautiful Queue Card Answer Divider"`), and the row renderer is the QueueHierarchyRem subclass's `renderKey`/`renderValue`.

A basic card is drawn as question / short divider / answer only when **all** of these hold. Otherwise it is drawn as one "question → answer" line.

1. **It is the last Rem of the stack and has a back.** The `value` must be non-empty, or the Rem must be a multi-line card (`Zd`).
2. **`rem.type === RemType.DEFAULT_TYPE`, and DEFAULT_TYPE is `undefined`.** The check is strict, on the raw field.
   - Concept (`1`) gets the concept layout.
   - Descriptor (`2`) gets the descriptor layout, with the answer inline after the arrow or a "Recall the description" pill.
   - A stored `"type": null` matches neither predicate and falls through to the classic `super.renderKey()`/`renderValue()`.
3. **No child has the Card Item powerup** (`w`, multi-line items).
4. **The indentation mode is not `"complex"`.** The mode comes from `z(mode, remStack)`. `remStack` comes from `partitionQueueHierarchyTreeStack`: the Rems below the nearest document (findLastIndex of `isTaggedAsDocument`, or below a HideQueueAncestors Rem) down to the card, the card included.
   - Length 1 (the card sits directly under the document) → no mode → divider.
   - Length 2 (one parent line) → `"flat"` → divider. The card row is rendered as a detached leaf.
   - Length 3 or more → `"complex"` → a compact `queue-beautiful-basic-card-prompt-line--compact` line under the parent bullets, with the answer inline after the delimiter.

The partition counts Rems before `shouldSkipRenderingQueueHierarchyRem` drops hidden ones (tables, AI flashcard sections, empty-key table rows). So an invisible ancestor can push a card into `"complex"`.

**`null` types come from RemNote itself.** "Unset as Concept/Descriptor" (Opt+Cmd+Q, `SetTypeToQuestion`) saves `null`, while Rems that were never typed have no field. Rem `Am6k9j4o9cTmKU4fM` was still `null` after an unset (its `type,u` updated).

The main knowledge base has 845 `null` Rems, 152 of them with a back side. Rems with a back side break down as 36k with no type, 54k Descriptors and 11k Concepts. Children of Concept parents are mostly Descriptors, so they never get the divider either.

**A plugin cannot clear the `null`.** See PLUGIN_BRIDGE_AND_SDK.md: `rem.setType(DEFAULT_TYPE)` is rejected by the bridge. Reported in [support-reports/REMNOTE_SUPPORT_REPORT_beautiful_queue_null_rem_type.md](support-reports/REMNOTE_SUPPORT_REPORT_beautiful_queue_null_rem_type.md).

## "View Full Table" is phone-only on individual-cell table cards

Read from the 1.30.0-beta bundle (2026-11-10). The desktop app had no newer `build_overrides` build. Earlier builds and RemNote's own screenshots label the button "See Full Table".

The Beautiful queue draws table cards through two renderers. Both use the same button, module 16197 export `D` (`data-test="Beautiful Queue View Full Table"`). The button returns `null` only while rendering to static markup (`O` from module 247).

| Renderer | Used when | `data-test` prefix | Button |
|---|---|---|---|
| Table Preview | ordinary table cards | `Beautiful Queue Table Preview…` | always, in both the stacked and the two-column layout |
| Individual Cell Card (module 91581, `L`) | an ancestor table has `ttic` (`TABLE_TEST_INDIVIDUAL_CELLS`) | `Beautiful Queue Individual Cell…` | **only if `Env.mobile.mode.isPhone`** |

In the Individual Cell Card, `M = i.Env.mobile.mode.isPhone` and the stacked layout ends with `M ? <D onClick={() => k(true)}/> : null`. The two-column table layout has no button at all.

On desktop the card still uses the stacked layout, the one that looks like the phone, when any of these holds:

- the card has extra front or back columns,
- the card is 520 px wide or narrower,
- a cell would wrap past 3 lines in two columns.

The full-table view is the component's own `useState` (`P`/`k`), and the button is the only thing that sets it. So **on desktop an individual-cell table card cannot show its full table**. A plugin cannot set that state either. Asked of RemNote in [support-reports/REMNOTE_SUPPORT_REPORT_view_full_table_desktop.md](support-reports/REMNOTE_SUPPORT_REPORT_view_full_table_desktop.md).

## Images in the queue are drawn by the drawing canvas

Read from the 1.28.19 bundle and a real knowledge base (2026-09-30). The exact cause of the crop below was **not** proven; the data shapes are.

- **Every plain image on a queue card goes through the zoomable drawing canvas**, not an `<img>`. The test (`Uc`, module 322262) is `no blocks && currentQueueCard && url is not .gif/.webp/.bin`. The scrollbars seen around a cropped image are the canvas's own. The editor uses a plain `<img>`.
- **Canvas world** = `{width: element.width ?? 800, height: element.height ?? 800}` (module 29269), and the image is stretched to it. **Initial zoom** = `min(containerW / world.width, containerH / world.height)` (`hc`, module 246687), recomputed only when the canvas's `containerWidth` prop or the bounds type changes.
- **Box size** (`i1`, module 536824): with `percent`, `percent% × min(editor width − 10, 800)`, height from the stored aspect ratio; without, the stored size shrunk to fit.
- **What the UI writes.** A drag-resize: on-screen `width`/`height`, `percent` removed. Small / Medium / Large: `percent` 25 / 50 / 100, with `width`/`height` passed through `xD(w, h, editorClientWidth − 10)`, which shrinks and never enlarges. So anything sized in the UI has a stored width no wider than the editor. An image with no stored size gets its natural one written the first time it loads in an editable editor, never in the queue.
- **What imports leave.** Anki imports store `percent: 50` with the file's full pixel size, or no size at all. One such image (`{percent: 50, width: 1071, height: 1017}`) showed in the queue as a centred crop of about 78%.
- **`setText` accepts** fractional `width`/`height` and `percent` of 5, 25, 50 or 100 only; other percents make it throw, so `sanitizeRichTextForSetText` drops them.
- "Cycle Image Size" (`lib/image_sizing.ts`, `lib/image_size_cycle.ts`) rewrites unsized images into the UI's shapes.

## Cross-plugin side channel

`messaging.broadcast` reaches only the caller's own widgets, but plugin events are keyed by event and key, not by plugin. So `storage.setSession(k, v)` fires `StorageSessionChange` for **any** plugin listening on `k`. This is undocumented and may be closed.

## Why an editor inside the queue's card cannot keep the focus

Read in the bundle (queue chunk `2276`, 1.30.4, November 17, 2026). The float editor was seen working in the desktop app the same day.

The queue's shell has a click handler (`onShellClick`). About 20 ms after **any** click inside the shell it looks at the focus: an active element outside the queue's container is blurred, and unless the queue or one of its own children holds RemNote's focus (`isInFocusOrHasChildInFocus(queue.focusId)`), the queue takes it (`takeFocus()`). Interacting with the card does the same (`handleInteractWithCard`).

A plugin's fake embeds are mounted beside its iframe, so in the `Flashcard` location they are inside the shell. But their focus paths are their own: `DocumentViewer` uses `[]`, `RemHierarchyEditorTree` `[{type: RemHierarchyEditorTree}]`, `RemRichTextEditor` `[{type: PluginRemRichTextEditor}]`. None is a child of the queue's path, so every click into such an editor is followed by the queue taking the focus back: the caret goes and the keys reach the queue's shortcuts. This is what made the editable Extract Viewer unusable.

**A floating widget is outside the shell.** The floating layer is mounted in `RootAppContainer`, and each float's wrapper stops click propagation. An editor embedded in a float keeps the focus as one in the right sidebar does, and while it holds it the queue's commands are off (each is `enabled` only while the queue has the focus). `src/lib/extract_editor.ts` uses this: a `DocumentViewer` in a float laid over the Extract Viewer's card, placed from the queue frame's own rectangle (`plugin.widget.getDimensions`). Host popups (slash menu, reference search) open under a float; see "Host popups open below a floating widget" in [PLUGIN_BRIDGE_AND_SDK.md](PLUGIN_BRIDGE_AND_SDK.md).

The embeds a plugin can use (`fake_embed_definitions`): `RemViewer` and `RichTextViewer` are read-only; `RichTextEditor` discards what is typed (`setText` is a no-op); `RemRichTextEditor` edits one Rem's front text only; `RemHierarchyEditorTree` is the outline under a root Rem, without the root's own text; `DocumentViewer` is the document page, title included, and is the only one that edits a Rem and its children together.

**Two `DocumentViewer`s of one Rem steal the caret from each other** (seen in the app, November 17, 2026): both use the focus path `[]`. With the float editing a Rem, the notes sidebar must not show the same Rem's page (`src/widgets/increm_notes_sidebar.tsx` shows a placeholder instead).

**A queue widget cannot clean up after itself** (seen in the app, November 17, 2026). When the queue advances or closes, the host destroys the `Flashcard` widget's frame, and the bridge calls its React cleanup had started never finish: the float opened from the Extract Viewer stayed on screen after Next and after leaving the queue. Anything that must happen when a card goes belongs in the index widget, on `QueueLoadCard`, `QueueExit` and `URLChange` (`registerExtractEditorHost`). `QueueLoadCard` carries `{cardId}` only, and no id for a plugin's own item; the Incremental Rem on screen is in the `current-inc-rem` session key by then.

**On a phone, `DocumentViewer` draws RemNote's mobile page bar over the top of its float** (seen on an iPhone, November 17, 2026): a back arrow and the title, about 40 px, at the top of the float's wrapper rather than inside the embed's own box. A header the plugin puts there is covered. The Extract Editor keeps its bar (Done, drag) at the bottom on a narrow queue.

**Where queue widgets appear on a phone** (read in the 1.30.4 bundle, November 17, 2026). The Beautiful queue's chrome has two branches: on a computer it renders the QueueToolbar widgets (`toolbarWidgets`) among its top-right actions; on a phone (`Env.mobile.mode.isPhone`) it renders none of them. The Compact queue's top bar renders them on both. QueueBelowTopBar is rendered in every layout, in the flow of the card box, so a widget there costs a row of the card on a phone. The Statistics plugin (1.6.0) registers its button at QueueBelowTopBar on a touch screen under 780 px wide for that reason. Hiding a widget: each wrapper carries the location's class (`rn-queue__widget-toolbar`, `rn-queue__widget-below-top-bar`) around `iframe[data-plugin-id][src*="widgetName=…"]`.

**`currentIncRemKey` is written after `QueueLoadCard`.** `widgets/queue.tsx` sets it when it renders the item, so a listener on the event still reads the previous Incremental Rem. React to the key itself (a `plugin.track` on it), as `registerExtractEditorHost` does.

## What "Read aloud" and Remy's voice mode read: the card plus one ancestor

Read in the bundle (1.30.4 build override, chunk `89763`, components `BeautifulQueueTextToSpeech` and `TextToSpeech`; November 17, 2026).

Every way the queue speaks a card (the Read cards aloud setting, the Play question / Read again button, the shortcut, and the dock line and autoplay in Talk to Remy, which read the same `{playFront, playBack}` object and the same `readContentAloud` autoplay hook) uses one text builder. The **answer** is the answer rich text only. The **question** is built by walking up from the card's Rem:

```js
chain = [rem]; r = parent(rem)
while (r && !r.hasPowerup(CardCluster)) {      // Compact: stops instead at an Interactive Learn cluster
  if (!(r.type === DESCRIPTOR || r.getSlotThisRepresentsId())) {   // an ordinary parent
    if (r.type === CONCEPT && rem.type === CONCEPT) break;          // concept under concept: not read
    chain.unshift(r); break;                                        // read it, then stop
  }
  chain.unshift(r); r = parent(r)               // descriptor / property: read it and keep climbing
}
// top of the chain: skipped if it is a Document (unless the card's Rem is a descriptor);
// a Concept reads its front only; anything else reads its whole text (both sides)
```

So it reads **exactly one ordinary ancestor**: the parent, or, when the parent is a descriptor (or a property), every descriptor up to and including the first ordinary Rem above. It is not read when it is a Document, carries Card Cluster (Beautiful queue), or is a Concept above a Concept card, or when the card comes from a table column with column text-to-speech (`ctts`), which reads the question alone.

**Nothing in the walk looks at hiding.** Hide in Queue, Remove from Queue, Remove Parent and the rest are CSS on the rendered queue; the reader works from the Rem data, so a hidden parent is read anyway. A plugin cannot change the text: there is no SDK hook, the on-device voice is the host's `speechSynthesis`, and the natural voice is synthesised on RemNote's server.

What the text filter does drop, from the parent as from the card: URLs, the card delimiter, **pinned** Rem references (`i: 'q'` with `pin`), images, audio, and anything formatted as a card or cloze hint (the hint is read separately, after "Hint:", only for the card's own side). The read-aloud gate (`859326`) only ever enables text-to-speech per Rem (the text-to-speech powerup on the Rem, its document, or a column); there is no per-Rem "don't read".

## How RemNote itself hides an ancestor that gives the answer away

Read in the bundle, 1.30.5-beta, December 2, 2026. Not run. Three things, all in the queue's hierarchy rendering:

- **Hide Queue Ancestors** (built-in powerup `ha`, no slots, tag hidden by default). On a Rem of the card's ancestor chain, everything above it is cut from the queue and a "..." takes its place; clicking the "..." **removes the powerup**. The hover icon "Hide Ancestors in Queue" on an ancestor adds it. `partitionQueueHierarchyTreeStack` takes the last ancestor that has it (never the card's own Rem).
- **"This bullet matches the answer."** A parent whose text equals the answer is drawn as "..." until clicked. Both are compared lowercased, punctuation as spaces, and each word without one ending of `s, ing, y, ed, er, ly, ies, es`. No AI.
- **"This parent gives away the answer."** For the other parents an AI call (`checkAndStoreParentConcept__MAKES_AI_CALL__`, the *Queue formatting* AI feature) answers two scores; the parent is hidden when `givesAwayAnswer >= 0.75` and `neededForQuestion <= 0.2`. The verdict is stored on the card's Rem (`SHOULD_HIDE_PARENT_CONCEPT_ON_FLASHCARD`), keyed by a hash of `[1, parentConcept, question, answer]`, so it is asked once per text. It is skipped when the question, the answer or an ancestor holds a Rem reference, under a private powerup, with AI features off, in previews, and once the answer is shown.

None of it reaches Read aloud, which works from the Rem data (section above). The Corpus Reader's own test (`reader/cards.py`, `gives_away`) is the second one made a little wider, and it adds the plugin's Hide Parent / Hide Grandparent when it sends a card.
