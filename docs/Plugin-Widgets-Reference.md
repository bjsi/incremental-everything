# Plugin Widgets Reference
This page serves as a comprehensive visual and functional guide to every widget in the **Incremental RemNote** plugin.

---

## 1. In-Queue Widgets

### 1.1. Card Info Bar
*(Flashcards only)*

*(Formerly **Card Priority Display** — renamed as its scope grew beyond priority to full review, memory, and scheduling stats. Older Changelog entries refer to it by the old name.)*

Displayed below flashcards in the queue (and, in the Beautiful queue variant, [docked above the answer buttons](#card-info-bar-beautiful)), this widget shows the card's priority, review statistics, and FSRS memory state.

![Card Stats with FSRS DSR](assets/DSR-stats.png){ width="900" }

**Features:**

- **(1) Priority Indicator**: Shows the card's priority value (explicit, inherited, or default) with a color-coded badge.
- **(2) Card Priority Shield**: A real-time counter showing how many of your highest-priority cards are still due. See [Priority Shield](Prioritization-&-Sorting.md#priority-shield) for details.
- **(3) Weighted Shield**: An exponential priority-weighted metric (if enabled in settings) showing the fraction of your total learning workload that has been processed. Clicking it opens a detailed percentile bucket breakdown. See [Weighted Shield](Prioritization-&-Sorting.md#weighted-shield) for details.
- **(4) Reps & Time**: Total number of reviews (with **lapses** in red parentheses), cumulative time spent on this card, the **card age** (time since first review), and the **cost** (time spent per year of age or coverage). Hover over it for an explanatory tooltip.
- **(5) FSRS DSR Analytics**: Difficulty (D), Stability (S), and Retrievability (R) computed by the plugin's embedded FSRS v6 engine. The exact time passed since the last review is shown next to Stability, and an arrow points to the **stability a Good rating would leave the card with** (`S: 2.5y (1.3y passed) → 4.2y`) — followed by the interval that stability really converts to (`(int. 1.7y)`) whenever your [Requested Retention](Reviewing-Items-in-the-Queue.md#requested-retention) is not the 90% default. Hovering over this section reveals the projected **Next Difficulty** for all four grading options (Again, Hard, Good, Easy).
- **(6) SInc (Stability Increase)**: The multiplier showing how much stability will grow after a successful review. Hover to see projections for Hard / Good / Easy.
- **(7) U-Factor (Used-Interval Increase)**: The multiplier showing how much bigger your **next** interval would be than the interval you *actually just used* — the real time elapsed since your last review — if you press **Good**. Where **SInc** compares the new stability to the *current* stability (`S_new / S_old`), the **U-Factor** compares the newly-scheduled interval to the gap you just cleared (`new interval / used interval`), answering the more grounded question *"how much longer can I wait now than I waited this time?"* This mirrors the **U-Factor** metric from the companion [Flashcard Repetition History](https://github.com/hugomarins/flashcard-repetition-history) plugin. A **high U-Factor** (e.g. 3×+) means recall went well and the algorithm is comfortable pushing the next review much further out; a **low U-Factor** (e.g. 1.2×) means the interval is barely growing. Hover to see the U-Factor for Hard / Good / Easy alongside the interval each would schedule. Hidden when there's no usable elapsed interval (e.g. a card reviewed moments ago). The interval it divides by is the one you will **really** get, which depends on your [Requested Retention](Reviewing-Items-in-the-Queue.md#requested-retention): at anything other than the 90% default a second value appears in parentheses — `U-Factor: 3.11× (3.30×)` — the first being what your scheduler gives you, the second what it would be at 90%, where the interval equals the stability.
- **(8) 🔬**: Opens the Flashcard Repetition History popup
- **(9) Incremental Rem Status Indicator**: An icon displayed on the right border whenever the current card is also an Incremental Rem, providing instant visual feedback of its dual-status.

![Card Info Bar](assets/card-info-bar.png){ width="900" }

![Card Toolbar in the Queue](assets/card-priority-display-full-queue.png){ width="900" }

In [Super Light Mode](Full-Mode-x-Light-Mode.md#super-light-mode) (phones) the bar is a slim one: the card's absolute priority, its repetitions (lapses in red), the time spent on it and its age. A tap on it opens the priority popup, as on the full bar. It is docked in the Beautiful queue in the same way.

#### In the Beautiful queue variant { #card-info-bar-beautiful }

In RemNote's **Beautiful** queue variant the bar no longer follows the end of the card. It stays docked just above the answer buttons, so it is always in the same place, however long the card is. RemNote's AI **Explanation** panel moves up to make room: the order from top to bottom is Explanation → Card Info Bar → answer buttons. When a typed answer has been graded, the bar also moves up to leave room for RemNote's **↵ Enter** tab over the suggested button. In the *Compact* variant the bar stays under the card, as before.

On a **phone**, RemNote puts the answer buttons below the card instead of inside it, so the bar docks at the bottom of the card itself, right above them. The order is the same.

![The answer side of a card in the Beautiful queue: the AI Explanation panel, then the Card Info Bar with priority, shields and FSRS figures, then the four answer buttons](assets/card-info-bar-docked-answer.png){ width="900" }

![The question side of a card in the Beautiful queue: the Card Info Bar docked just above the Reveal Answer button, well below the card text](assets/card-info-bar-docked-question.png){ width="900" }

![The Card Info Bar on an iPhone in dark mode, docked at the bottom of the card, just above the Forgot, Hard, Got it and Instant buttons](assets/card-info-bar-docked-phone.jpg){ width="320" }

### 1.2. Queue Toolbar Priority
Installed directly into the native RemNote Queue Toolbar, this widget guarantees that the **absolute priority** of the current item (both Flashcards and Incremental Rems) is persistently visible during review.

Unlike the *Card Info Bar*, which in the Compact queue lives at the bottom of flashcards and can be easily scrolled out of view on long documents, the Queue Toolbar Priority widget is anchored to the top toolbar, making it accessible instantly. 

- **Supports both types**: Shows absolute priorities for both Incremental Rems (e.g. `P10`) and Flashcards (percentile rank - relative priority - is shown on hover and also indicated by the badge color).
- **Opt-in setting**: Controlled via the `Display Queue Toolbar Priority` plugin setting (enabled by default).

![Priority shown above Queue](assets/queue-toolbar-priority-widget.png){ width="600" }

#### In the Beautiful queue variant { #beautiful-queue-variant }

In RemNote's **Beautiful** queue variant (Queue Menu → *Queue Variant*) the badge sits in the **top-right corner of the window**, among the queue's own buttons, with the *No Inc Rem* countdown beside it while a timer runs. It is the same widget as in the *Compact* top bar.

**On a phone** RemNote's Beautiful queue has no room for toolbar widgets and shows none, so the badge is not there; the [Card Info Bar](#11-card-info-bar) shows a flashcard's priority, and the answer bar an Incremental Rem's. In the Compact queue on a phone the badge stays in the top bar for flashcards and is left out for Incremental Rems.


### 1.3. Answer Buttons Info Bar
*(Incremental Rems only)*
An info bar shown below the answer buttons when reviewing an Incremental Rem in the queue. It displays the priority, the [Priority Shield](Prioritization-&-Sorting.md#priority-shield) and Weighted Shield, and the repetitions and time spent; click those (or the bars icon beside them) to open the [IncRem Repetition History](Repetition-History-and-Statistics.md).

![The answer buttons and, below them, the info bar: priority, Priority Shield, Weighted Shield, repetitions](assets/answer-bar-desktop.png#only-light){ width="900" }
![The answer buttons and, below them, the info bar: priority, Priority Shield, Weighted Shield, repetitions](assets/answer-bar-desktop-dark.png#only-dark){ width="900" }

On a phone, or in a pane narrower than 520 px, the bar and the answer buttons above it take a [compact form](Reviewing-Items-in-the-Queue.md#the-answer-buttons): one row of icon buttons and one line of figures.

### 1.4. Document Notes Sidebar
*(PDF and HTML Incremental Rems, including PDF/HTML Highlights)*

> A plain Rem-type Incremental Rem (a text extract) is edited over its queue card with **✎ Edit**, not here: see [the editor over the card](Reviewing-Items-in-the-Queue.md#extract-editor). **Sidebar →** on that card opens it in this sidebar when you prefer; while the editor over the card is open on a Rem, this sidebar shows a note instead of a second copy of the same page.

When reviewing a PDF or HTML Incremental Rem, you can click the **📝 Document Notes** icon in the document's top bar (next to the breadcrumbs) to open the current document's Rem in the Right Sidebar. 

This dedicated widget allows you to seamlessly view and edit the document's notes, add child rems, and organize your thoughts side-by-side with the reading material without losing your place in the queue. It intelligently synchronizes with your queue state, showing the document notes only when an applicable IncRem is being reviewed, and gracefully displaying an empty state during flashcard turns.

**Highlight Support:** When reviewing a **PDF Highlight** or **HTML Highlight** Incremental Rem in the queue, the sidebar automatically discovers all Incremental Rems associated with the same source document (using the same discovery mechanism as the Bookmark Popup). If only one IncRem is found, its notes are shown directly. If multiple IncRems share the same source PDF/HTML, a **selector** is presented so you can pick which IncRem's notes to view. A "← Switch" button lets you return to the selector at any time.

![PDF Side Notes](assets/pdf-side-notes.gif)

![Document Notes Sidebar — Highlight IncRem Selector](assets/side-notes-highlights.png){ width="800" }

### 1.5. PDF Switcher
*(Reader top bar — only when the Inc Rem has 2+ PDF sources)*

A compact PDF dropdown that appears in the Reader's top bar, just to the right of the **📝 Document Notes** icon. It lists every PDF source attached to the current Inc Rem, with `★` marking any source tagged `#preferthispdf`.

**Behaviour:** selecting a different PDF **pins it as the active PDF** for this Inc Rem (synced storage under `active_pdf_for_<remId>`) and re-renders the Reader against the new PDF immediately — the queue card stays put, only the PDF view swaps. Bookmark auto-scroll, page controls, and any subsequent reading-time records all follow the new pin. The pin is persistent across sessions and is honoured by the queue, the Editor Review Timer, the PDF Control Panel, and the Priority Editor.

**When hidden:** for single-PDF Inc Rems (selector is unnecessary), and for `pdf-highlight` / `html-highlight` action types (the highlight is tied to a specific PDF; switching would orphan the queue card).

📖 **Full documentation:** [Multiple PDF Sources](PDF-Incremental-Reading-Workflow.md#multiple-pdf-sources-active-pdf-switcher-and-preferthispdf) — covers the full resolution chain (pin → `#preferthispdf` → first PDF) and every surface that exposes the switcher (queue Reader, Editor Review Timer, Execute Repetition popup, PDF Control Panel, Priority Editor).

### 1.6. Card Cluster Extra Details { #cluster-extra-details }
*(Flashcards in a [Card Cluster](https://help.remnote.com/en/articles/10104223-card-clusters), after Show Answer)*

In a Card Cluster, RemNote shows the **Extra details** of the member the queue happened to load, not of the member you are answering. The cluster starts on its first due member and steps through the others, so most members show another member's explanation. Every member keeps showing it, too.

The plugin fixes this without any setup. When the member on screen isn't the one the queue loaded, it hides RemNote's block and shows the Extra Card Details of the member you are answering, under the same **Extra details** heading. A member without Extra Card Details shows none. RemNote's block may appear for a moment before it is replaced.

- Put the Extra Card Details as usual, as children of each member. Nothing changes in your notes.
- Children of an Extra Card Detail are shown below it, in RemNote's editor, so they can be edited from the queue.
- In [Super Light Mode](Full-Mode-x-Light-Mode.md#super-light-mode) (phones) this works when the member RemNote loaded has a card priority: the bar under the card is what notices the mismatch.
- Video explanations ([Link Local Video as Card Extra](Incremental-Video.md#card-video)) still follow the member the queue loaded.

This is a RemNote bug and has been reported to RemNote. Once it is fixed there, this widget will simply stop appearing.

---

## 2. History & Progress Tracking

### 2.1. Review History popups (for individual items/branches)

#### 2.1.1. Flashcard Repetition History
*(Flashcards only)*

A detailed popup covering **every card of one Rem**, enriched with FSRS analytics. Open it via the 🔬 button on the [Card Info Bar](#11-card-info-bar), or press `Ctrl+Shift+H` on the Rem — in the queue *or* in the editor. Press `Esc` to close.

![Flashcard Repetition History Popup](assets/flashcard-rep-history-2.png){ width="900" }

On a list or set card, the section also has an [Items panel](Reviewing-Items-in-the-Queue.md#multi-line-items-panel) explaining why the card is due and what it tests next.

Each card's section also carries its [Forgetting Curve](Reviewing-Items-in-the-Queue.md#forgetting-curve) — the card's history replayed into the retrievability FSRS predicts, with a forecast per answer button and the stability each repetition bought. It follows the **Display FSRS DSR Stats** setting.

**Rem-wide totals** *(header)* — four tiles summing every card: **Cards** (with how many are new, or stale — overdue by more than twice their last interval), **Repetitions** (with total lapses in red parentheses), **Time Spent**, and **Retention** in the [Practiced Queues colours](Colour-Coding-Reference.md#retention). Retention is pooled — remembered ÷ graded across all cards — not an average of the per-card figures, so a two-answer card cannot swing it as hard as a forty-answer one.

**One collapsible section per card.** A Rem with five clozes plus forward and backward is seven histories, so each card is a section you open and close, named the way RemNote's own *Bullet Information* panel names it:

- **Card identifiers** — `Forward Card (…)` and `Backward Card (…)` show the side the card asks; `Cloze (…)` shows the clozed words themselves. Rem references inside the text resolve to `[the referenced Rem]` and reference pins to 📌, so a cloze over a reference reads `Cloze (a [Carena])` rather than losing the word that identifies it.
- **Collapsed** — the four tiles from RemNote's panel: **Next Practice**, **Last Practiced**, **Repetitions** (lapses in red, retention underneath) and **Time Spent**.
- **Expanded** — the full analytics below.
- Sections start **collapsed** when the Rem has more than one card, except the card you were reviewing (badged `IN QUEUE`); a single-card Rem opens straight into its table.
- **Badges** — `NEW` on a card never practised, or with nothing graded since its last reset; `STALE` on a card overdue by more than twice its last interval. **Expand all / Collapse all** is in the header, and `↑`/`↓` walk the sections with `Enter` to open the selected one.

**Per-card analytics** *(expanded)*:

- **Total Reviews & Time**: review count, lapses, retention, cumulative time spent, **card age**, **coverage** (time from first to next scheduled review), and **cost** (ignoring any reviews that occurred before a manual Date Reset).
- **Date Summaries**: Next repetition scheduled, optimum next repetition (Last practice + Stability), date the card becomes stale (Last practice + 2× Interval), and current interval with stability ratio.
- **Retrievability Gradient**: R is displayed with a dynamic color gradient — red (≤ 70%) through green (100%).
- **SInc per grade**: Color-coded Stability Increase projections for 🟠 Hard / 🟢 Good / 🔵 Easy with hover tooltips showing projected stability.
- **History Table**: Every review with rating (color-coded), response time, practice date, next interval, per-step D & S, SInc ratio — and **two target dates side by side**, in tinted column groups:
    - **Scheduled** *(sky)* — the date RemNote actually scheduled the review for, and how far off you were.
    - **FSRS Optimum** *(violet)* — where FSRS would have put it: the *previous* review's date plus the stability computed then, i.e. the day recall was predicted to reach 90%. Blank for the first review, and after a RESET.

    Comparing the two **Delay** columns is the point of the pairing: green in the FSRS column means you reviewed sooner than the model needed, red that recall had already decayed past the target. Delays are written compactly (`+3d`, `−2w`, `+1.4y`) in the [early/late colours](Colour-Coding-Reference.md#queue), with the full phrasing on hover.
- **Color-Coded Markers**: Visual markers distinguish standard reviews, queue reschedules (📅), editor command reviews (⌨️), and manual date resets.

**➕ Repetition** *(inside each open card section)* — records a review of that card done **outside the queue**: you tested yourself aloud, on paper, or in conversation, and the only way to tell RemNote used to be to find the card in a queue and answer it there. Press it and the four grade buttons appear, each carrying the interval **FSRS projects** that grade would buy — including **Again**, whose projection uses the post-lapse formula, so you can see what a lapse would actually cost before pressing it. **Sample use case**: while in the Editor, you realize you forgot the answer of a card that has a large interval and is not yet due. Tell it to RemNote, so that it can be rescheduled appropriately.

Three things to know about the figures:

- **It cannot be backdated.** Unlike the IncRem popup's [➕ Session](#recording-and-correcting-records), the SDK takes a grade and nothing else, so the repetition is dated *now*. The panel says so.
- **The intervals are a projection, not a promise.** They come from this plugin's FSRS model and your configured weights; RemNote's own scheduler decides the date it writes, and the two can differ for the same reasons the *Optimum Next repetition date* line above already lists — a non-FSRS scheduler, different weights, fuzz, load balancing.
- **Again † is where FSRS *resumes*, not what you will see next.** If your scheduler has **Relearning Phase Steps** set (Settings → Schedulers → Relearning Phase, e.g. `1h`), RemNote walks those steps first. They are extra repetitions that confirm you have relearnt the card, and the scheduler does not count them — so a card whose Again projection reads `6w` is shown by RemNote's own **Forgot** button as `1 hour`. Both are right, a relearning step apart.

##### Reset one card { #reset-srs }

**⟲ Reset SRS** *(beside ➕ Repetition)*: restarts **this card only** as a new card. Click once to arm it, then click again to confirm (Esc or clicking elsewhere cancels). Past repetitions stay in the table; the schedule restarts from the reset, and the card shows the `NEW` badge.

Use it when only one cloze of a bullet needs relearning. RemNote's own reset (`/srs` → **Reset SRS Data**, or **Reset Flashcards for Bullet**) always resets **every** card of the bullet, even if you tick a single cloze in the `/srs` dialog.

**🎚 Card Priority History** *(footer)* — every priority this Rem has held, newest first, with the change (`60 → 45`), the gesture behind it and the source recorded alongside. Rem-level rather than per-card, because the `cardPriority` powerup tags the Rem and all its cards share the value. See [Priority history](Priorities-for-Flashcards.md#priority-history) for what is recorded and how bursts are collapsed.

**♾ Incremental History** *(header button)* — appears when the Rem is also an Incremental Rem (or a dismissed one), and switches to [its history](#212-increm-repetition-history-aggregated-view). The reverse button lives there.

📖 **Full documentation:** [Card Stats & FSRS Integration](Reviewing-Items-in-the-Queue.md#card-stats-fsrs-integration)

#### 2.1.2. IncRem Repetition History & Aggregated View
*(Incremental Rems only)*

Two interconnected popups for Incremental Rems, both accessed via `Ctrl+Shift+H`:

- **Single History** — triggered on an individual IncRem (in the queue via the 📊 button, or in the editor via `Ctrl+Shift+H`). Shows the Rem's full repetition log: date, time spent, scheduled interval, priority at the time of review, and event type markers (📅 reschedule, ⌨️ editor review, etc.). The line under the totals names the [scheduler](IncRem-Scheduler.md#scheduler-indicator) the Rem uses and where that choice comes from. Repetition rows carry the wall-clock time under the date, and the event banners (▶ Made Incremental, ⏸ Dismissed, 📅 Rescheduled in Editor, ✏️ Manual Date Reset) show theirs next to it — several lifecycle events on one day stay distinguishable.
  - **📝 Notes & context sub-lines** — entries carrying a [review note](Reviewing-Items-in-the-Queue.md#the-answer-buttons) show it under the row (📝, full text); entries with an automatic **reading-context snapshot** show a compact line like `p.57 of 40–80 · Book.pdf · 🔖 "bookmark…"` — the page you were on **at that rep**, so your reading trajectory across sessions is visible. Event banners (Dismissed, Rescheduled in Editor, …) show their note the same way — a dismissal reason lives right on the dismissal marker.
  - **PDF reading-progress footer** — when the Rem (active *or* dismissed) reads from a PDF with a **page range** set, a footer shows the PDF name, the page range, your current page, the **degree of processing** (`% read`, with a progress bar), and an **estimated remaining time** (extrapolated from the total time spent and the degree of processing reached). The percentage and estimate are omitted for open-ended ranges (`start–∞`), where there's no finite end to measure against.
  - **🔖 Read-point footer** — when the Rem has a [read point](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) set, a footer shows the path from the Rem itself down to the bookmarked descendant (`Chapter › Section › Read point`), with the date it was set. Every segment is clickable and navigates to that Rem. It works for dismissed Rems too, and if the read point has since been moved out of the outline the footer says so and shows its nearest ancestors instead.
  - **🎚 Priority change banners** — a priority changed *without* a review or a reschedule (the [`Alt+P`](Prioritization-&-Sorting.md#main-priority-popup) popup, [`Ctrl+Opt+↑/↓`](Prioritization-&-Sorting.md#quick-priority-shortcuts), an inline edit in a list view) files its own blue banner reading `⚡ Priority 60 → 45 · Quick priority change — Sep 4, 2026 · 14:30`. Hover it for whether that made the item more or less important. It counts for neither your statistics nor the scheduler — it is a marker, like ▶ Made Incremental. A reschedule or a review that *also* set a priority does **not** produce one: the entry it already writes records the new priority itself. Nor does a priority chosen within a minute of creating the Rem — that goes *into* the ▶ Made Incremental marker.
  - **🔀 Transferred banners** — a Rem whose incremental data was [transferred from another Rem](Create-Incremental-Rem-from-PDF-Highlights.md#transfer-to-parent) shows a teal banner reading `🔀 Transferred from "…" — Sep 5, 2026 · 14:42`. Everything **above** it was reviewed on the Rem it names, not on this one; hover it for the full name when it is long. Like ▶ Made Incremental it is a marker — it counts for neither your statistics nor the scheduler.
  - **🃏 Cards History** *(header button)* — appears when the Rem also generates flashcards, and switches to the [Flashcard Repetition History](#211-flashcard-repetition-history) for all of them. The reverse button lives there.
  - **➕ Session — recording study done outside RemNote** — see [Recording and correcting records](#recording-and-correcting-records) below.
  - **✏️ / 🗑 per record** — hover a **review** row to edit or delete it; see the same section.
  - **↪ per record** — move a review's study time to the Rem you actually studied; see [Moving a record's time to another Rem](#move-to-another-rem).

![IncRem Repetition History Popup](assets/repetition-history-popup.png){ width="400" }

![IncRem Repetition History Popup PDF Progress section](assets/repetition-history-popup-pdf.png){ width="400" }

- **Aggregated History** — triggered on a Document or Folder that contains incremental descendants. Displays a hierarchical tree of all child IncRems with aggregated metrics (total reps, total time, item count) for each node and its subtree. Nodes whose history carries review notes show a **📝 indicator** (with a count when more than one) — hover to read them, dated, newest first. A toggle button in the header lets you switch between Single and Aggregated views.

![Aggregated Repetition History](assets/aggregated-repetition-history.gif){ width="600" }

##### How `Ctrl+Shift+H` routes

The command picks the view from what the Rem actually is, in this order:

1. **An active Incremental Rem** → its own history, cards or not. When it also has cards, the **🃏 Cards History** button carries you across.
2. **Any Rem with flashcards** → the [Flashcard Repetition History](#211-flashcard-repetition-history), covering every card of the Rem. This works **in the editor** as well as the queue — pressing the shortcut on an ordinary flashcard in your outline used to report that there was no history to show.
3. **A dismissed Rem with no cards** → its preserved history.
4. **A Document or Folder with incremental descendants** → the Aggregated view.

Both single-Rem popups link to each other, so a Rem that qualifies for two of these is never a dead end whichever one it opens.

##### Recording and correcting records

The Single History view is not read-only: a repetition log is only as useful as it is complete, and a good deal of studying happens away from RemNote — a paper read on a train, a chapter in the physical book, a lecture watched elsewhere. Both actions below work on active Incremental Rems *and* on dismissed Rems (where the history lives on the Dismissed powerup).

**➕ Session** *(header button)* — records a study session after the fact. You give it a **date**, the **end time** of the session and the **total time** spent (hours + minutes), plus an optional note. The entry appears in the log with a **📖** indicator as an *external session*, and counts towards the Rem's **reps**, its **total time**, the [Study Dashboard](Study-Dashboard.md) and the scheduler's repetition count — exactly as an in-app editor review (⌨️) does. The popup grows to show the whole form, however short the Rem's history is.

![Add external session button](assets/repetition-history-add-session-button.png){ width="400" }

Whether the schedule moves depends on where the session lands in the log:

- **The session is the newest record** (or the Rem has no records yet) — the dialog offers **Reschedule next repetition**, prefilled with the interval the scheduler would give this Rem right now, counted from the session's date. This mirrors [Review in Editor](Reviewing-Items-in-the-Editor.md) (`Ctrl+Shift+J`): you studied it, so it gets scheduled forward. Untick the box to record the time without moving the date.
- **The session predates the newest record** — the schedule is left untouched and the dialog says so. A backdated entry is bookkeeping; it must not overwrite a due date that later reviews have already set.

![Add external session dialog](assets/repetition-history-add-session.png){ width="400" }

The session's end time cannot be in the future. Its **early/late status** is computed against what was actually due at that moment — taken from the next-repetition date stamped by the last record preceding it — so a backdated entry reads correctly rather than being measured against today's due date.

**✏️ Edit / 🗑 Delete** *(hover a review record)* — the two buttons appear at the right edge of a row when you hover it, on **reviews only**: queue reps, editor reviews (⌨️), queue reschedules (📅), imported flashcard reps (🃏) and external sessions (📖) — the same set that counts towards your study time.

Event banners (▶ Made Incremental, ⏸ Dismissed, 📅 Rescheduled in Editor, ✏️ Manual Date Reset, 🎚 Priority change, 🔀 Transferred) are **read-only**. The dialog behind those buttons edits a date, an end time and a duration, which says nothing about a marker; and the markers are exactly the entries the plugin reads *by position* — the scheduler counts repetitions since the last ▶ Made Incremental, and 🔀 Transferred records where a history came from — so hand-editing one would quietly rewrite an interval progression or the provenance of the log.

![Edit and delete buttons on a hovered record](assets/repetition-history-edit-record-button.png){ width="400" }

**Edit** changes the **date**, **end time**, **total time** and note of an existing record; early/late status is recomputed, and the log is kept in chronological order. Editing never changes the schedule. **Delete** asks for confirmation first, reporting the study time that will disappear from the Rem's totals. Deletion cannot be undone.

![Edit record dialog](assets/repetition-history-edit-record.png){ width="400" }

##### Moving a record's time to another Rem { #move-to-another-rem }

Sometimes a session comes up as one Rem but is spent on another. You open a new version of a regulation from the queue, and what you actually read is one of its sections, which lives elsewhere in your notes. **↪ Move** gives the time to the Rem you studied, so the per-Rem statistics show where the time really went.

1. Hover the record and press **↪**. The popup closes and a card appears at the top right.
2. **Click into the Rem you studied.** The card follows the cursor and shows the target with its last three parents. It must be an Incremental Rem (or a dismissed one); the Rem the record is on can't be chosen. Expanding, collapsing and navigating are free.
3. To move only part of the session, type the minutes in the **Move** field (`20`, `1h 5`, `1:05`). Left as it is, the whole session moves, to the second.
4. Press **`Opt+Shift+Enter`** (`Alt+Shift+Enter` on Windows), or click **Move here**. **Back to history** reopens the popup, and **`Esc`** cancels.

**Neither Rem's schedule changes.** The record stays where it was on the first Rem, with its interval and due date: that Rem *was* the one in the queue. Only its time leaves, and a line under it reads `↪ 41m moved to …`. The other Rem gets a **↪ … moved in** record, which counts for its time, its reps, the [Study Dashboard](Study-Dashboard.md) and the Aggregated view, but never for its scheduler. A session moved whole is counted once, on the Rem that received it; a split one counts on both.

**↩ move back** on either line undoes a move: the time returns to the original record, and the moved-in record disappears. Moved-in records have no ✏️ or 🗑, so the two sides can't drift apart.

The move is refused while a review of either Rem is still being saved, while the [Editor Review Timer](Reviewing-Items-in-the-Editor.md) runs on either of them, or while the [Chrome Companion](Chrome-Companion-Extension.md) still has to report a reading handed to it from the queue (for up to a day).

> **Note:** On a Rem that reads a PDF, moving time away also raises the **pages/h** and lowers the **estimated remaining time** in the PDF footer, since less time now stands against the same pages.

---

### 2.2. Last seen items history in Right-Sidebar

#### 2.2.1. Incremental Rem History
*(Right Sidebar)*

A distinct widget that serves as a **chronological log** of all your Incremental activity — unlike the popups above which show *per-item review details*, this widget tracks *what you saw and when*, now including creation and dismissal events.

- Tracks up to 200 items, filtered by the current Knowledge Base.
- Shows a unified timeline of **review sessions**, **creation events**, and **dismissals** sorted chronologically (most recent first).
- Each entry shows a color-coded pill badge: 🟢 **Created** (the Rem was first made Incremental), 🟣 **Reviewed** (a review session), or 🔴 **Dismissed** (the Rem was dismissed).
- When a Rem is dismissed *during* a review (queue / editor timer **Dismiss** button, or `Ctrl+D` in the queue), the entry shows **both** the 🟣 **Reviewed** and 🔴 **Dismissed** badges side by side. A standalone dismissal (e.g. `Ctrl+D` in the editor with no review) shows only the 🔴 **Dismissed** badge.
- Each entry also shows an **item-type badge** — 📄 PDF, 🖍️ PDF Extract, 📑 PDF Note, 🌐 Web, 🔖 Web Extract, ▶️ YouTube, ✂️ Video Extract, 🎬 Video or 📝 Rem — the same labels the [IncRem List & Main View](#51-increm-list-main-view) uses, so you can tell at a glance whether a line in the log was a PDF page you read or a note you extracted. It is resolved in the background for the rows on screen and appears a moment after the list does; entries whose Rem no longer exists simply have none.
- Each entry also shows a **priority badge** (colored by KB-wide percentile) — click it to edit the IncRem's priority with an inline slider, without leaving the sidebar.
- Searchable by text content; shows "seen X ago" (reviews), "created X ago" (creation events), or "dismissed X ago" (standalone dismissals).
- Click an entry to open the Rem; **Shift+click** (anywhere on the entry, its text included) opens it in a new pane beside your current document. The entry text can't be selected; expand the entry to select or copy from it.
- Useful companion to the [History and Final Drill](https://www.remnote.com/plugins/final_drill_and_history) plugin.

![Incremental Rem History Widget showing Created and Reviewed badges](assets/incremental-history-created.png){ width="400" }

---

#### 2.2.2. Visited Rem History
*(Right Sidebar)*

A chronological log of the Rems you have navigated to in the Editor. Helps you quickly jump back to documents you were just working on.

- Tracks up to 200 items, filtered by the current Knowledge Base.
- Searchable by text content with multi-word query support.
- Each entry can be expanded and edited inline in the sidebar.
- Click an entry to open the Rem; **Shift+click** opens it in a new pane beside your current document.
- An Incremental Rem, or a Rem with its own card priority, shows a **priority badge**. Click it to edit the priority with an inline slider.

📖 **Full documentation:** [Visited Rem History](History-Queue-Dashboard-and-Mastery-Drill.md#visited-rem-history)

![Visited Rem History](assets/uploaded/5d52f2_rem-history-editing.gif){ width="500" }

---

#### 2.2.3. Flashcard History Sidebar
*(Right Sidebar)*

Records the chronological history of every flashcard reviewed in the queue (cluster-aware: each sibling in a card cluster is logged individually as it becomes visible).

- Searchable by both front and back text of cards.
- Click any entry to open the Rem in the Editor; **Shift+click** opens it in a new pane beside your current document.
- Holds up to 999 entries, filtered by current Knowledge Base.
- Each entry shows a **priority badge** next to the rating badge — click it to edit the card's priority with an inline slider, without leaving the sidebar.

📖 **Full documentation:** [Flashcard History](History-Queue-Dashboard-and-Mastery-Drill.md#flashcard-history)

![Flashcard History](assets/uploaded/206c21_flashcard-history.png){ width="600" }

![Flashcard History Filter](assets/uploaded/3edb13_filter.gif){ width="500" }

---

## 3. Prioritization & Sorting Widgets

### 3.1. Full Priority Widget
**Shortcut:** `Opt+P` (or `/Prioritize`, or the Change Priority button in the queue)

The comprehensive priority interface. Context-aware: the sections it displays adapt to what the focused Rem is.

**Sections (shown based on Rem type):**

| Section | When shown | What it controls |
|---|---|---|
| 📖 **Incremental Rem** | Rem has the `incremental` powerup | The IncRem's reading queue priority (0–100) |
| 🎴 **Flashcard Priority** | Rem has its own flashcards | The `cardPriority` powerup value for those cards |
| 🌿 **Inheritance Priority** | Rem has neither (or IncRem + no cards) | A `cardPriority` anchor for descendant flashcards to inherit |

Each section includes an absolute slider (0–100), a color-coded relative percentile rank within the current scope (KB-wide or document), and an ancestor context chip showing the nearest ancestor with a priority.

**Conflict handling:** When a Rem is both an IncRem and has flashcards with different priorities, the widget warns you and offers one-click sync options ("Use IncRem priority for both", "Use Card priority for both", or "Save both as-is").

**Clear Card Priority button:** When only the **Inheritance Priority** section is shown and the Rem has **no flashcards of its own**, a **Clear Card Priority** button appears. This removes the `cardPriority` inheritance anchor from the Rem in a single click — the only in-widget path to do so without manually deleting the tag in the editor. The popup closes instantly (fire-and-forget); the actual powerup removal runs in the background tracker.

![Main priority dialog](assets/uploaded/457026b6-0e93-44c4-be9c-84c230ee8b4a.png){ width="500" }

### 3.2. Light Priority Widget
**Shortcut:** `Ctrl+Opt+P`

A zero-lag alternative that opens instantly by skipping expensive KB-wide calculations. Provides absolute-priority sliders for both Incremental Rem and Flashcard priorities, with keyboard arrows and acceleration for rapid adjustment. Ideal for routine adjustments on mobile, web, or during fast review sessions.

![Light Priority Widget](assets/light-priority-widget.png){ width="400" }

### 3.3. Priority & Interval Popup
**Triggered by:** Extract with Priority (`Opt+Shift+X`), Create Incremental Rem (PDF/web highlight menu), Make Incremental Rem ([Menu Hub](#menu-hub))

A combined popup that appears automatically when a new Incremental Rem is created, letting you set both its **priority** and its **first review interval** in a single step.

**Features:**

- **Rem Name Header**: Confirms which rem you just created (truncated, with full tooltip on hover).
- **Priority Slider** (auto-focused): Same color-coded gradient slider as the Light Priority Widget; supports ↑/↓ arrow acceleration.
- **Interval Input**: Orange number field (same style as the Reschedule widget) specifying how many days until the first queue appearance. Defaults to your configured **Initial Interval** setting and shows a live "Next review: [date]" preview.
- **Scheduler row**: Shows the [scheduler](IncRem-Scheduler.md#per-rem-scheduler) the Rem will use and lets you change it for this Rem — `←`/`→` switch between **× Multiplier** and **Saturating Curve**, `↑`/`↓` set its own multiplier. In batch mode it is applied to the selected Rems only if you change it.
- **Tab Cycling**: Tab moves focus through all interactive elements — priority → interval → scheduler → **Save** → **Next 7 Days** → **Next 30 Days** → priority (wraps). Shift+Tab reverses the direction.
- **Preset Buttons**:
  - **Next 7 Days** — saves priority and schedules in 7 days.
  - **Next 30 Days** — saves priority and schedules in 30 days.
- **Batch Mode**: When triggered via `Alt+Shift+X` with multiple Rems selected, the popup shows a blue "📋 N rems selected" banner instead of a single Rem name. On save, the chosen priority and interval are applied to all selected Rems at once.
- **Enter** saves; **Esc** cancels without saving.

![The Priority & Interval popup with its Scheduler row under the priority slider and the interval field](assets/priority-interval-widget-with-scheduler.png){ width="400" }

![Extract with Priority - Multi-Rem Batch Mode](assets/extract-multiple-rems-with-priority.gif){ width="800" }

### 3.4. Sorting Criteria Menu

**Access:** [Menu Hub](#menu-hub) from the queue's ⋮ menu → **Incremental RemNote…** (or the `Sorting Criteria` command)

Controls three aspects of your queue algorithm: **IncRem Randomness** (how strictly the queue follows priority order), **Flashcard Randomness** (used when the [Priority Queue](Priority-Review-Document.md) is refilled), and **Flashcard Ratio** (the balance between flashcards and IncRems per session).

![Screenshot of the ](assets/sorting-criteria.png){ width="350" }

📖 **Full documentation:** [Prioritization & Sorting](Prioritization-&-Sorting.md) — covers the priority system, inheritance, all priority tools, sorting criteria, and the Priority Shield.

---

## 4. Analysis & Visualization

### 4.1. Practiced Queues History & Live Dashboard
*(Right Sidebar)*

Tracks every practice session with a real-time live view and a full history table.

**Live Dashboard** (active during a queue session):

- Current speed (CPM and s/card), retention rate, card age, cost, and interval for the card on screen.
- Separate breakdowns for Flashcards and Incremental Rems.

**History Table** (completed sessions):

- Aggregated stats for Today, Yesterday, This Week, Last Week, and custom ranges.
- Per-session detail: total time, card count, flashcard/IncRem split, speed, retention.
- Click a session to reopen the queue on its document (editor reviews and ad-hoc sessions have none, and are not clickable).
- Export/Import session history to a local JSON file for backup.

📖 **Full documentation:** [Practiced Queues History & Live Dashboard](History-Queue-Dashboard-and-Mastery-Drill.md#practiced-queues-history-live-dashboard)

![Practiced Queue History Live](assets/uploaded/da7c68_queue-history-live.png){ width="500" }

![Practiced Queue History](assets/uploaded/b6f15b_queue-history.png){ width="700" }

---

### 4.2. Study Dashboard
*(Popup — Command Palette: `Open Study Dashboard`, quick code `sdb`)*

A filterable popup that summarizes your **Incremental, Dismissed, and Flashcard activity** across the whole knowledge base or scoped to a single document, with an expandable hierarchy view showing time, reps, retention, and speed at every level of the rem tree, and a tab that plots the same period as timeline graphs.

**Tabs:** *Summary & Hierarchy* and *Graphs*. The filters sit above the tabs, so the context and period apply to both.

**Filters:**

- **Context:** *Global* (whole KB) or *Document* (rem-rooted).
- **Scope** (Document only): *Descendants Only* or *Comprehensive* (matches the plugin's standard comprehensive scope — descendants, portals, folder queue, sources recursively, referencing rems, PDF extracts).
- **Period:** Today / Yesterday / Week / This Week / Last Week / Month / This Month / Last Month / Year / This Year / Last Year / All, plus explicit Start/End date inputs for custom ranges.

**Summary:** Three rows (Incremental / Dismissed / Flashcards) plus a bold Total row, with columns for Items, Items with reps in the period, Reps, Time, and (for Flashcards) average Retention and Speed. The Speed heading toggles between cards-per-minute and seconds-per-card, sharing that preference with the Practiced Queues summary table and the Speed chart.

**Hierarchy:** Lists every top-level rem with activity in the period, sorted by total time descending. Expandable into the full ancestor tree, with structural-only ancestor nodes (italic, no own data) keeping the tree connected when the *Comprehensive* scope pulls rems from outside the document. Each row shows Total Time, Cards (reps + time), Inc. Rems (reps + time, summing Incremental and Dismissed histories), Retention %, and Speed.

**Graphs:** Five timeline charts over the selected period, bucketed *Daily / Weekly / Monthly / Yearly*. **Reviews** puts flashcard reps on the left axis and IncRem reps on the right (the counts differ by an order of magnitude); **Time** keeps one scale and stacks flashcard and IncRem time, so the bar height is the bucket total — uncheck *Stacked* to put them side by side instead. **Retention** and **Speed** draw the Summary's own `Ret.` and `Speed` columns as lines over the rep counts behind them, and **Answer breakdown** splits each bucket into Forgot / Hard / Good / Easy shares, Good on its own axis. A *Trend lines* checkbox adds a reps-weighted fit and its slope to the three rate charts. Drag across any chart to zoom them all, with a *Reset Data Range* button; every axis fits itself to what's on screen — counts from zero, rates to a band around their own values. Numbers come from the same histories the Summary uses, so the tabs always agree.

**Performance:** Bulk-fetches *Incremental*, *Dismissed*, and *cardPriority* `taggedRem()` sets plus a single `card.getAll()`. Because `cardPriority` typically covers every card-bearing rem, ancestor chain walks need almost no per-rem `findOne` calls. Loaded data is cached per session, so changing the **period** re-aggregates in memory only (instant) — only changing the **context** or **scope** triggers a reload. Global mode pre-builds every top-level rem's subtree at load time, so expanding any top-level row is also instant.

📖 **Full documentation:** [Study Dashboard](Study-Dashboard.md)

![Study Dashboard](assets/study-dashboard.png){ width="900" }

![Study Dashboard — Graphs tab](assets/study-dashboard-graphs.png){ width="800" }

---

### 4.3. Priority Distribution Graphs
**Access:** 📊 button on the [IncRem Counter widget](#) (document-level) or the [All Inc Rems main view](IncRem-List-and-Main-View.md) (KB-wide)

Visualize how your items are distributed across the priority scale. Two views are available:

- **Absolute Priority View**: Shows item counts per priority bucket (0–100).
- **KB Percentile View**: Shows how items in the current scope rank relative to the entire Knowledge Base.

**Document Level:**

![Document Priority Graph](assets/priority-graph-doc.png){ width="800" }

**Knowledge Base Wide:**

![Knowledge Base Priority Graph](assets/priority-graph-KB.png){ width="800" }

The same graph sits at the top of every [Priority Queue](Priority-Review-Document.md#the-status-block-and-the-graph) document and is regenerated at every refresh, so you can verify the effect of your randomness and shield-slice settings on each fill.

![Priority Review Doc Graph](assets/priority-review-doc-graph.png){ width="800" }

📖 **Full documentation:** [IncRem List & Main View — Priority Distribution Graphs](IncRem-List-and-Main-View.md#priority-distribution-graphs)

### 4.4. Priority Shield Graph
**Access:** [Menu Hub](#menu-hub) (the queue's ⋮ menu or a document's ⋯ menu → **Incremental RemNote…**) → "Priority Shield History", or the `Open Priority Shield Graph` command

Plots your daily [Priority Shield](Prioritization-&-Sorting.md#priority-shield) values over time, helping you identify trends in your capacity to process high-priority material.

**Features:**

- **Three charts per scope**, each titled by who it counts:
    - **Priority Shield — IncRems + Cards:** absolute, relative and weighted values, over stacked universe bands (Cards, IncRems, and Dismissed Rems on top). Days before v1.0.193 are rebuilt from the other two charts: the lower of their absolute values and their summed universes, drawn as a thinner dashed line.
    - **Card Shield — Cards only:** absolute, relative and weighted values, and the card universe (each card counts as one item).
    - **IncRem Shield — IncRems only:** the absolute value, over the IncRem universe with Dismissed Rems stacked on top.
- **Scope tabs**: In a document queue, the popup opens with two tabs, Knowledge Base and the document, on the document tab; **←** / **→** switch between them.
- **Interactive Drag-to-Zoom**: Click and drag horizontally on any graph to zoom into a specific date range. A **Reset Data Range** button appears in the top-right corner to return to the full view.
- **Optimize Priorities Zoom**: A dedicated button scales the absolute and relative priority Y-axes to frame the visible data in your current zoom window.
- **Scoped Scaling**: The Universe Size axis of each chart scales to the visible data range.
- **Detailed Tooltips**: Hover over any chart for that day's values in the colours of their lines, including the two sides behind the Priority Shield and a **Processing Percentage** on the IncRem chart.

Try it with example data in the [interactive demo](Prioritization-&-Sorting.md#priority-shield-history).

📖 **Full documentation:** [Priority Shield History](Prioritization-&-Sorting.md#priority-shield-history)

---

## 5. List & Overview Views

### 5.1. IncRem List & Main View
**Access:** IncRem Counter widget → list icon (document-scoped) or `View All` button (KB-wide)

A feature-rich table of all your Incremental Rems with two entry points:

- **IncRem List** — scoped to the current document and its descendants.
- **All Inc Rems (Main View)** — shows every IncRem across your entire Knowledge Base.

**Features:**

- Filter by Rem type (PDF, PDF Highlight, HTML, YouTube, Video, Rem), status (All / Due / Scheduled), priority range, and text search.
- **Date filter bar**: Three independent date fields (Due, Last Review, Created) each with six comparison operators (*is*, *is before*, *is after*, *is on/before*, *is on/after*, *is between*). Inputs accept `MM/DD/YYYY`, `MM/DD` (current year), or `N` (days ago). A calendar button (📅) opens the native date picker. Invalid values show a red border.
- Sort by **Priority**, **Next Rep Date**, **Last Review Date**, **Created At**, **Total Time**, or **Review Count**.
- **Inline priority editing**: Click any priority badge to adjust it with ↑/↓ arrow key acceleration.
- **Created At** is shown on each row below the last-reviewed date.
- **Review in Editor** (🔗): Launch a timed review session directly from a row — the list reopens with your exact filter/sort state after you finish.

![IncRem List Workflow](assets/increm-list-priority-and-review.gif){ width="800" }

![IncRem List Date Filters](assets/increm-list-date-filters.png){ width="800" }

📖 **Full documentation:** [IncRem List & Main View](IncRem-List-and-Main-View.md)

---

## 6. Utility Popups

### 6.0. IE Settings
**Command:** `Incremental RemNote: Settings` (quick code `is`)

The plugin's own settings window: every setting it owns, grouped by area rather than listed flat, with a search box, a *Reset* on anything changed from its default, and a **?** beside entries that opens the section of this manual explaining them. Settings whose parent switch is off are hidden — the Beta Scheduler's parameters, the Mastery Drill's — and the switch that governs them says so. The five settings that stay in RemNote's own panel are shown here read-only, with a pointer to where they are changed.

![The Incremental RemNote settings popup, open on the Scheduling group](assets/settings-popup-scheduler.png){ width="900" }

📖 **Full documentation:** [Plugin Settings Reference](Plugin-Settings-Reference.md#where-the-settings-are)

### 6.1. Reschedule Widget
**Shortcut:** `Ctrl+J` (works in both queue and editor)

Lets you manually override the next review date, adjust priority and choose the item's [scheduler](IncRem-Scheduler.md#per-rem-scheduler) in one popup. Use `↑`/`↓` arrows with acceleration to adjust days and priority, `←`/`→` on the Scheduler row to switch between **× Multiplier** and **Saturating Curve**, `Tab` to cycle between fields, and `Esc` to cancel.

![The Reschedule popup with its Scheduler row: × Multiplier selected, the multiplier at 1.5 and the preview "After that: 36 → 54 → 81 days"](assets/reschedule-with-scheduler.png){ width="400" }

📖 **Full documentation:** [Reschedule](Reviewing-Items-in-the-Queue.md#reschedule)

### 6.2. Parent Selector
**Access:** Highlight text in a PDF or web page → click the puzzle piece icon → "Create Incremental Rem"

A hierarchical tree selector that lets you choose where to place a new extract. Supports keyboard navigation (arrow keys, Enter to select), inline child creation via the `+` button, and automatic priority inheritance from the chosen parent. Expanded branches show **H1–H6 badges** and can list headings first or filter down to headings only; `L` reselects the last/suggested destination, and with a [corpus provider](Corpus-Provider.md) the section of your notes the highlight comes from is suggested (📚, `S` to go to it). `E` (**📍 Pick in editor**) closes the list and opens a small floating card instead, so you can [pick the parent in the editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor) and confirm with `Opt+Shift+Enter`. The popup's height follows your screen size.

![Creat Inc Rem parent selection](assets/uploaded/9cbcdd80-b782-4dcc-b033-cda82fc91be8.gif)

📖 **Full documentation:** [Create Incremental Rem from PDF Highlights](Create-Incremental-Rem-from-PDF-Highlights.md)

### 6.3. Execute Repetition Popup
**Shortcut:** `Ctrl+Shift+J` (or slash command `Execute Incremental Rem Repetition`, quick code `er`)

Allows you to register a review of an Incremental Rem directly from the editor, featuring manual time tracking or timer mode, integrated PDF page controls, priority sliders, and safety warning overlays.

![Execute Repetition Popup](assets/review-in-editor.png){ width="500" }

**Features:**

- **Modernized Interface**: Features a clean card-based layout with a header bar showing the document name and a footer bar displaying keyboard shortcut tips. It integrates the shared priority slider and ancestor badges.
- **Ahead-of-Schedule Info Banner**: Displays an amber warning banner if you review an item before its due date.
- **Scheduling Conflict Warning**: Shows a dialog if confirming would schedule a date earlier than currently planned, with options to Keep Current Date, Use New Date, or Custom Interval.
- **Timer Integration**: Start the timer directly from the popup. The conflict resolution selected is preserved for the timer session.

📖 **Full documentation:** [Reviewing Items in the Editor](Reviewing-Items-in-the-Editor.md#1-execute-repetition-command)

### 6.4. Find Rem (Reference or Open)
**Shortcut:** `Opt+Shift+F` / `Alt+Shift+F` (command: `Find Rem (insert reference / open in pane)`, quick code `fir`)

A **floating** picker (it doesn't cover the editor like a popup) that finds Rems by name **even when RemNote's `[[` reference search can't surface them** — the case where every word in a Rem's name is high-frequency, so the exact-name Concept gets out-ranked off the candidate list. It opens at your cursor and searches each word separately, then floats exact-name matches to the top.

![The Find Rem — Reference or Open picker](assets/find-rem-widget.png)

**Features:**

- **Insert a reference** (Enter / click) at the cursor, **insert it as a pin** — link chip without text — (Ctrl/Cmd+Enter or Ctrl/Cmd+click), or **open the Rem in a new pane** (Shift+Enter / Shift+click) to reach Rems the normal search buries.
- **Alias-aware:** matches a Rem by its **aliases** too (shown with an `ALIAS` badge); picking one inserts a reference to the owning Rem that renders the alias text — like native `[[`.
- **Cloze-aware insertion:** a reference inserted while the cursor/selection is inside a cloze stays *inside* the cloze instead of breaking it.
- **Accent-insensitive** (`navegacao interior` → `Navegação Interior`) and **selection-aware** (selected text seeds the box and is replaced by the reference on insert, like native `[[`).
- Each result row shows a **type badge**, the Rem's **back text**, and a short **`root / … / parent` breadcrumb**; a **Concepts only** toggle narrows the list.
- **Movable:** drag the title row to move the box; it opens at the cursor again next time.

📖 **Full documentation:** [Find Rem — Reference or Open](Utilities-Finding-and-Navigating.md#find-rem-reference-or-open) · root-cause explainer: [Search / Linkage Diagnostics](Troubleshooting.md#search-linkage-diagnostics-debug-widget)

### 6.5. Source Popup (modal, queue-safe PDF/HTML viewer)
**Trigger:** **Hover** a reference pin → press `Opt+O` / `Alt+O` (command: `Open Hovered Source in Popup`)

A centered **modal** popup that renders the **PDF or web article behind a hovered reference pin** inside RemNote's own reader — *without navigating away*. It's built for review: clicking a pin directly opens the source in the editor and **kills the queue** (losing your position and rating ability), whereas this popup floats the source on top of the live queue. Close it (`✕` / Esc / click outside) to return exactly where you were.

**Features:**

- **Source-aware:** only opens for **PDF/HTML highlights**, **PDF source documents**, and **HTML article sources**. Hovering a plain Rem and pressing the key does nothing (just a toast), so it's always safe to trigger.
- **Auto-scroll to highlight:** for highlights, the embedded reader scrolls to the highlighted passage once it mounts (retried a few times while the PDF engine initializes).
- **🔖 Scroll to Highlight button** in the header re-centers on the highlight after you've scrolled around the document.
- **🪟 Open in Another Window button** in the header shows the source in another RemNote window ([details](Utilities-Finding-and-Navigating.md#open-in-another-window)). Desktop app only.
- **🧭 Follow the Queue in another window button** in the header makes another RemNote window show the sources of the queue's cards ([details](Utilities-Finding-and-Navigating.md#follow-the-queue)). Desktop app only, and only while a queue is open.
- **Queue-safe:** uses a modal overlay (not a pane), so the queue, your position, and the rating buttons stay intact underneath.
- **Screen-fitted height:** 80% of the display's height (600–1500 px), measured when the plugin loads.

📖 **Full documentation:** [Open Source in Popup](Utilities-Finding-and-Navigating.md#open-source-in-popup)

### 6.6. Source Popup (floating, non-blocking)
**Trigger:** **Hover** a reference pin → press `Opt+Shift+O` / `Alt+Shift+O` (command: `Open Hovered Source in Floating Window`)

The **non-blocking** sibling of 6.5: the *same* reader, but opened as a **floating window on the right portion of the screen (40% width)** instead of a centered modal. Because it has no backdrop, the **card/editor stays visible beside it** — built for the case where you want to glance back and forth between the source and the card without the close/reopen churn a modal forces.

**Differences from the modal (6.5):**

- **Stays open while you use the PDF:** clicking into the reader to **highlight, select text, or click existing highlights** does **not** dismiss it (the click-outside-to-close behavior is disabled — clicks land in the reader's iframe).
- **Auto-closes on card advance:** when the queue loads the next card, the floating window closes itself so a previous source never lingers.
- **Esc closes it without closing the queue:** the plugin "steals" the Esc key while the float is open, so RemNote's queue doesn't act on it. (When focus is inside the PDF iframe, the reader handles Esc itself; use `✕` there.)
- **Movable:** drag the header (not its buttons) to move the window; the next one opens at the last position, for the rest of the session.
- **Fixed size:** RemNote floating widgets aren't user-resizable; the window opens at 40% viewport width and 80% of the display's height, anchored top-right.

Shares the source-detection and 🔖 Scroll to Highlight behaviors with 6.5.

📖 **Full documentation:** [Open Source in Popup → Floating window](Utilities-Finding-and-Navigating.md#floating-window-interaction-closing)

### 6.7. Restructure Outline Preview Popup
**Command:** `Restructure Outline by Headings` (quick code `roh`)

A side-by-side popup that opens before any restructure change is applied. It re-nests a flat or mis-pasted document so that paragraphs and lower-level headings sit under their preceding higher-level heading.

![Restructure Outline by Headings demo](assets/restructure-outline-by-headings.png)

**Features:**

- **Left panel (Before):** the current state of the selected subtree.
- **Right panel (After):** the proposed restructured tree. Rows that would move are highlighted.
- **⏷ Preserve / ⏵ Flatten toggle:** opt in/out of pulling each non-heading subtree into the candidate flow.

📖 **Full documentation:** [Restructure Outline by Headings](Utilities-Outline-and-Headings.md#restructure-outline-by-headings)

### 6.8. Read Points Popup
**Trigger:** `View Read Points (History)` command (`Ctrl+Shift+F7`, quick code `vrp`)

The Rem-type analogue of the PDF/HTML Bookmark popup. It lists the **read-point history** of a Rem-type Incremental Rem — each saved reading position (a descendant rem of the outline), most recent first. The owning IncRem's name is shown under the title (resolved with the pin-aware breadcrumb resolver, so a reference *pin* collapses to 📌 instead of expanding to the full referenced text).

- Click any entry to **navigate to that descendant** rem; **Shift+click** opens it in a new pane beside your current document.
- The top entry is the **current reading position** — also reachable via the **🔖 Go to Read Point** button on the [Editor Review Timer](Reviewing-Items-in-the-Editor.md#jumping-to-the-read-point) and emphasized (blue box + auto-scroll) in the [in-queue read-only card](Reviewing-Items-in-the-Queue.md#read-point-and-status-emphasis-in-rem-type-cards).
- Read points are created with the **Set Read Point (Bookmark)** command (`Ctrl+F7`, `srp`).
- The popup is also reachable **without a command**: the **Read Point History ↗** button in the [Priority Editor](Prioritization-&-Sorting.md#priority-editor-widget)'s Read Point panel opens it for the Rem you are on.

> The same underlying popup, opened on a PDF/HTML highlight, is the **Bookmark popup**; it now also shows the owning Incremental Rem's name under its title.

📖 **Full documentation:** [Read Points for Rem-type Incremental Rems](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems)

### 6.9. Image Scan Popup
**Trigger:** `Tag Rems With Images` command (quick code `img`)

The confirmation *and* the report for the image scan, in one popup that stays open until you close it.

![The Image Scan popup showing both scope options and the keyboard hints](assets/tag-rems-with-images-popup.png){ width="600" }

- **Two scopes.** The first button names the Rem it would scan — the **focused Rem**, or the **open document** when nothing is focused — so you can see the target before committing. The second scans the **whole knowledge base** (slow on a large one). If there was no focused Rem or open document, the first button is disabled and the whole-KB option still works.
- **Live progress** while a scoped run works (`Scanning 1,400 / 5,200 Rems…`). A **whole-KB** run closes the popup at once instead and reports its progress and result in a [notice](Utilities-Finding-and-Navigating.md#whole-kb-background), so it never holds the popup open.
- **The report stays on screen**: Rems scanned, how many hold an image, how many were newly tagged, and how many had the tag cleared. Under it sit the two ways to use the tag — the document **Filter** and a **Search Portal** — so you don't have to remember the shortcut.
- **Scan again** returns to the scope choice without reopening the command; **?** in the header opens this feature's documentation.
- **Keyboard-driven:** `↑`/`↓` move between the scopes, `Enter` runs the selected one (and closes the popup from the report), `Esc` cancels — ignored while a scan is running so a reflex press can't abort it.

📖 **Full documentation:** [Filter a Document by Images](Utilities-Finding-and-Navigating.md#filter-a-document-by-images)

### 6.10. Incremental RemNote Panel
*(Left Sidebar)*

The plugin's hub, at the bottom of the left sidebar. Header controls: **⌨** ([Keyboard Shortcuts](Keyboard-Shortcuts.md)), **⚙** opens the [IE Settings](Plugin-Settings-Reference.md) popup, **?** opens this documentation, **✕** hides the panel for the session — it returns on the next start, and the **Show Incremental RemNote Panel** command brings it back sooner.

Two action buttons: **Sorting** ([Sorting Criteria](Prioritization-&-Sorting.md#sorting-criteria)), and a **Priority Queue** group of three — the label opens the [Priority Queue popup](#614-priority-queue-popup) with the document you currently have open as the offered scope (naming it under the button), **👁** opens the **Priority Review Queue** Rem that lists every Priority Queue document, and **▶** (**Learn**, `Cmd/Ctrl+L`) opens the queue on the full-KB Priority Queue, building it first if needed — `Shift`- or `Cmd`/`Ctrl`-clicking it practises the named scope instead, or opens the popup with that scope filled in when it has no queue yet. **▶** starts pulsing once the plugin's startup work has finished; hover it to see what is still running — see [When ▶ starts pulsing](Getting-Started.md#when-learn-starts-pulsing).

![The Incremental RemNote panel in the sidebar](assets/panel-hub-expanded.png){ width="500" }

![The Incremental RemNote panel in the sidebar - Tip expanded](assets/panel-hub-expanded-with-tip.png){ width="500" }

Below the shortcuts it shows **one onboarding tip per session**, with **I Got It** (retires the tip permanently, per knowledge base), **✕** (returns it to the pile), **Learn More** (opens the tip's documentation section) and **All Tips** (opens the full list). Either answer closes the tip area until the next start and leaves the panel quiet for two hours, per knowledge base — it never chains into a second tip, and never swaps the tip for another one mid-session. Tips still in the pile are offered in rotation, least recently seen first, so none repeats until the others have had their turn.

**Collapsed:** the 🌐 globe collapses the panel to one row of icons — globe (expands again, and carries a blue dot when a tip is waiting), **🎯** Mastery Drill with a badge of the cards ready, **⌨**, **⚙**, **👁** and **▶** — and expands it again. The choice is stored per device and survives a restart; there is no setting for it. While collapsed, the [Mastery Drill notification](#72-mastery-drill-notification) does not render as its own card, and tips are drawn but not counted as shown.

![The Incremental RemNote panel collapsed to a row of icons](assets/panel-hub-collapsed.png){ width="500" }

📖 **Full documentation:** [The Incremental RemNote Panel](Getting-Started.md#the-incremental-plugin-panel)

### 6.10.1. All Tips Popup
**Trigger:** the **All Tips** button on a tip, or the **💡 All tips** link the panel shows when no tip is on screen

The whole tip pile in one list: acknowledged tips first with the date you answered them (newest at the top), then the ones still to come, in the order the panel will offer them. Each row carries its own **Learn More**, and unacknowledged rows carry their own **I Got It** — which retires the tip exactly as the panel's button does.

`↑`/`↓` move, `Home`/`End` jump to either end, `Enter` acknowledges, `Space` opens the documentation, `Esc` closes.

📖 **Full documentation:** [All Tips](Getting-Started.md#all-tips)

### 6.11. Empty Extra Card Detail Popup
**Trigger:** `Delete Empty Extra Card Detail Rems` command (quick code `decd`)

Scan, review and delete in one popup — but deliberately in **two stages**, because unlike the image scan this one removes Rems and cannot be undone by re-running.

- **Stage one — scope.** The same two buttons as the Image Scan popup: the **focused Rem** (or open document), named on the button, or the **whole knowledge base**. `↑`/`↓` move, `Enter` scans, `Esc` cancels. **Nothing is written** by this stage.
- **Stage two — review.** How many Extra Card Detail Rems were checked, how many are completely empty and safe to delete, how many were **kept and why** (children, other tags, references, cards, sources, aliases), a **sample of what will go** listed by the Rem each blank sits under, and an estimate of how long deleting will take.
- **`Enter` is inert here.** It ran the scan on the previous screen; the red **Delete N Rems** button has to be clicked. **Back** returns to the scope choice, **Cancel** closes without touching anything.
- **Live progress** during the delete, and `Esc` is ignored while it runs so a reflex press can't abort it.
- **The report stays on screen**: how many were deleted, how many failed, and how long it took. **Scan again** starts over; **?** in the header opens this feature's documentation.

📖 **Full documentation:** [Delete Empty Extra Card Detail Rems](Utilities-Cleaning-Up.md#delete-empty-extra-card-detail-rems)

### 6.12. Clean Priority Review Documents Popup
**Trigger:** `Clean Priority Review Documents` command (quick code `clean`)

Two stages, like the Empty Extra Card Detail popup and for the same reason: the scan writes nothing, and you confirm against real counts before any Rem is deleted.

- **Stage one — the scan** runs as soon as the popup opens and is read-only. It reads every document tagged *Priority Review Queue* and works out which of its entries still have something due.
- **Stage two — review.** One row per document, most recently built first: **flashcards due / incremental entries held / reviewed / total entries**, the date it was built, and a note of anything being kept back. **Show** expands the row into the entries themselves, by name and with their `INC` / `FC` tag, split into *To remove*, *Reviewed, but kept*, and *Still due, staying*.
- **Tick the documents to clean.** Every document with work to do starts ticked; untick to leave one alone. The button counts what you have selected and estimates how long it will take.
- **Delete the documents with no flashcards left due** — a checkbox above the buttons, ticked by default. A review document with no flashcard due in it is finished, so the document itself goes, taking any still-due `INC` entries with it (counted in the checkbox line first — the Rems themselves are untouched). One holding writing of your own never goes, and the row says why. Doomed documents are struck through in the list.
- **`Enter` is inert here** — the red button has to be clicked. `Esc` is ignored while the scan or the deletion runs.
- **The report stays on screen**: how many entries were removed, which documents were deleted (and how many still-due incremental entries went with them), and which have no flashcards due but were kept.
- **The console holds the full readout**: a table per document with every entry's status, kind, name and Rem ID, which is the quickest way to see what a review document is still carrying.

📖 **Full documentation:** [Cleaning up leftovers](Priority-Review-Document.md#cleaning-up-leftovers)

---

### 6.13. Card Enablement Audit Popup
**Trigger:** `Audit Card Enablement (tagged / referencing / descendants)` command, or the [Menu Hub](#menu-hub) of any document

Finds the Rems in an anchor's orbit that generate no flashcards, and fixes the two states a flag can fix.

- **Scope checkboxes** at the top — tagged / referencing / descendants / expand each match — with a **Rescan** button. Scope changes are explicit, since the walk can cover thousands of Rems.
- **Verdict chips** with counts, click to show or hide. Opens on the two worth hunting (`dir=none`, `practice off`) and pre-selects exactly the rows a bulk write can actually change.
- **One row per Rem** — front → back, breadcrumb, **Practice** flag, **Direction**, and `surfaced/records` (plus `(n off)` when clozes are switched off) — clicking the text opens the Rem in a browser tab.
- **Says what it cannot fix.** Rems whose clozes are switched off get a banner and a verdict tooltip pointing at RemNote's `/Enable All Cloze Cards`, because that list is not writable from a plugin and switching cards on does not clear it.
- **Action bar:** set flashcard direction, switch cards on or off, an optional **card priority** for whatever the run enables, **Apply**, and **Undo last apply** once a run has happened.
- **Reports what actually happened:** how many Rems changed and how many cards **appeared**, read back from the Rems rather than predicted.
- **Keyboard-driven:** `↑`/`↓` move, `Space` selects, `A` selects everything shown, `Enter` applies, `Esc` closes — ignored mid-write so a reflex press cannot lose the undo snapshot.

📖 **Full documentation:** [Card Enablement Audit](Utilities-Cleaning-Up.md#card-enablement-audit)

### 6.14. Priority Queue Popup
**Trigger:** `Priority Queue` command (quick code `prq`, `Opt+Shift+L` / `Alt+Shift+L`), the [Menu Hub](#menu-hub) of a document or of the queue, or the **Priority Queue** button of the panel

The front door to the persistent review document, one per scope.

- **Scope** — the document you came from, or the whole knowledge base. Opens on the document only if it already has its own Priority Queue, otherwise on the whole knowledge base. A review document is never offered.
- **Status card** — what the document holds, what is still due, what a refresh would drain (and how much of it is cooling), the last refresh, and the **card shield now → after this document** for that scope, cooling Rems excluded.
- **Fill target** (25 / 50 / 100 or any number), **shield slice** (% of each fill filled strictly by priority; 0 follows the Sorting Criteria exactly), and **Skip paused documents** with its always-keep priority, all stored on the document.
- **Build / Refresh**, **Drain**, **Refill**, **▶ Practice** (the same route as the document's Practice button), **Open document**, **Cooling**, **Sorting…** — none of which runs while a queue is open.
- **Result panels** after an action: the Rems left out as cooling, held back by a due ancestor (and what happened to the ancestor), or skipped as paused — the paused panel in amber, with high-priority Rems in red — each with its priority.
- **Cooling tab** — every Rem currently cooling with its reason, the day it returns and its window; **Release**, **+7d**, **Never** per row; **Rescan** for the top 200 due.
- **Keyboard-driven:** `←`/`→` move the selection ring, `Enter` activates, `Esc` closes; in the Cooling tab `↑`/`↓` choose, `R`/`E`/`N` act, `Enter` opens the Rem.

📖 **Full documentation:** [Priority Queue](Priority-Review-Document.md#the-priority-queue-popup)

### 6.15. Cycle Image Size Confirmation and Size Bar
**Trigger:** `Opt+Shift+G` / `Alt+Shift+G` (command: `Cycle Image Size`, quick code `cis`).

- **Confirmation popup:** appears before a press that would change images you have sized, or more images than the *Cycle Image Size: Ask Above* setting. It shows thumbnails of the images with their current sizes.
- **Size bar:** a floating bar at the bottom-right showing the size just set, the number of images changed and any skipped. Click a size to go straight to it. It hides 4 seconds after the last press.

📖 **Full documentation:** [Cycle Image Size](Utilities-Cleaning-Up.md#cycle-image-size)

### 6.16. Duplicate Web Page Warning
**Trigger:** making a Rem Incremental when another Incremental or Dismissed Rem has the same web page as a source.

Offers to open the existing Rem, make the Rem Incremental anyway, or cancel. With several Rems selected, it can also skip the duplicates.

📖 **Full documentation:** [Duplicate web page warning](Getting-Started.md#duplicate-web-page-warning)

### 6.17. Incremental Rems by Website Popup
**Trigger:** command `Incremental Rems by Website` (quick code `irw`).

Lists websites with their Incremental and Dismissed counts, then the Rems of the chosen website, with a filter box at both levels.

📖 **Full documentation:** [Incremental Rems by Website](Utilities-Finding-and-Navigating.md#incremental-rems-by-website)

### 6.18. Menu Hub { #menu-hub }
**Trigger:** **Incremental RemNote…** in a document's ⋯ menu (top right of the document), or in the queue's ⋮ menu.

RemNote can't group a plugin's entries under one submenu, so the plugin puts a single **Incremental RemNote…** entry in each menu. It opens this panel just below the menu's button, listing all the plugin's actions for that menu.

Try it below: switch between the two menus, open one, and pick **Incremental RemNote…**; then use the mouse or the keys. *(A mock: a line under it says what each action would open.)*

<iframe src="../demos/menu-hub.html" title="Menu Hub demo" loading="lazy" style="width:100%;height:670px;border:0;display:block"></iframe>

**From a document's ⋯ menu**, the header names the document, and the actions act on it:

| Group | Actions |
|---|---|
| Incremental Rem | Make Incremental Rem / Remove Incremental Rem tag |
| Priority | Set Priority, [Batch Priority Change](Prioritization-&-Sorting.md#batch-priority-change-increms-flashcards), [Batch Card Priority (tagged / referencing)](Prioritization-&-Sorting.md#batch-card-priority-flashcards) |
| Queue | [Priority Queue](#614-priority-queue-popup) |
| PDF | [PDF Control Panel](PDF-Incremental-Reading-Workflow.md#3-pdf-control-panel) |
| Statistics | [Priority Shield History](#44-priority-shield-graph), [Study Dashboard](Study-Dashboard.md#opening-it) (opens in Document mode on this document) |
| Flashcards | [Audit Card Enablement](#613-card-enablement-audit-popup) |
| Audio | [Audio Playlist (this document)](Audio-Playlist.md), [Audio Playlist (rems tagged with this)](Audio-Playlist.md#start) |
| Window | [Send to Another Window](Utilities-Finding-and-Navigating.md#send-to-another-window) (desktop app only) |
| Debug | Debug (Incremental RemNote): the [Debug Widget](Plugin-Commands-Reference.md#system-maintenance-commands) on this document, e.g. for [Repair PDF](Troubleshooting.md#repairing-with-repair-pdf) |

**From the queue's ⋮ menu**, the header names the queue's scope, and the actions act on that queue:

| Group | Actions |
|---|---|
| This queue | [Priority Queue](#614-priority-queue-popup), [Sorting Criteria](Prioritization-&-Sorting.md#sorting-criteria) |
| Statistics | [Priority Shield History](#44-priority-shield-graph), [Study Dashboard](Study-Dashboard.md#opening-it) (opens in Document mode on the queue's document or folder) |
| Incremental Rems | [No Inc Rems for 15 min](Plugin-Commands-Reference.md#queue-menu-actions), [Disable / Enable Inc Rems on this device](Plugin-Commands-Reference.md#queue-menu-actions) |

**Using it:**

- `↑`/`↓` move, `Enter` runs the selected action, a number key runs that action directly (the first nine), `Esc` closes. A click works too.
- The panel closes once the action has run.
- While open, it follows you: it switches to the queue actions when you enter the queue, and to the document actions for the focused pane's document when you leave it.
- Drag it by its header to move it.

## 7. Mastery Drill

### 7.1. Mastery Drill Popup
*(Popup)*

A focused sub-queue of flashcards rated *Forgot* or *Hard*, designed for deliberate re-practice until cards are mastered. Inspired by SuperMemo's Final Drill.

- Cards enter the drill automatically when rated **Again** or **Hard**; leave when rated **Good** or **Easy**.
- Reviews are recorded in your repetition history just like regular reviews.
- Includes a built-in editor UI: **Edit Later** (defers editing via the Edit Later powerup), **Go to Rem**, and **Edit Previous** buttons.
- **Old Items Warning**: cards lingering past the configured threshold (default 7 days) are flagged; clear them with a single click.
- **Clear Queue**: empty the entire drill at any time.
- **List Cards**: lists every card in the drill with a status saying whether RemNote can still show it, and removes the ones it cannot. See [Card List](Mastery-Drill.md#card-list).
- **In the regular queue**, the drill bar under the queue's top bar carries the same queue tools (counts, List Cards, Clear Queue, Clear Low Priority, Clear Old, Remove from Drill), without the per-card editing buttons. See [The regular-queue drill](Mastery-Drill.md#regular-queue-drill).

📖 **Full documentation:** [Mastery Drill](Mastery-Drill.md)

![Mastery Drill](assets/uploaded/f69a4d_final-drill.png){ width="900" }

---

### 7.2. Mastery Drill Notification
*(Left Sidebar)*

A periodic notification widget that appears in the Left Sidebar End when ≥ 10 cards are pending in the Mastery Drill queue.

- Shows the count of pending cards with a rotating motivational phrase.
- **Start Drill** button opens the Mastery Drill, in the popup or the regular queue per [Where the Drill Runs](Mastery-Drill.md#where-the-drill-runs).
- Dismiss button hides the notification; it reappears automatically every 2 hours.
- Can be disabled entirely via the `Disable Mastery Drill Notification` setting.
- Not rendered while the [Incremental RemNote Panel](Getting-Started.md#collapsed-panel) is collapsed — the panel's 🎯 icon carries the drill and its count instead.

📖 **Full documentation:** [Mastery Drill](Mastery-Drill.md)

![Mastery Drill Notification](assets/drill-notification.png){ width="350" }

---

### 7.3. Mastery Drill Bar
*(Queue, below the top bar)*

Shown only while the Mastery Drill runs in the regular queue. **Remove from Drill** takes the card on screen out of the drill; **Card List** opens the card list below. When RemNote hides drill cards ("Time to Take a Break"), the drill presses **Keep Practicing** itself; if that fails, the bar says to press it (or **Esc**).

📖 **Full documentation:** [Where the Drill Runs](Mastery-Drill.md#where-the-drill-runs)

![The Mastery Drill running in the regular queue: the queue titled "Mastery Drill" with 12 cards left, the drill bar above the card with Remove from Drill, Card List and the note that RemNote hid some drill cards, the card info bar with priority and FSRS figures under the cloze, and the Queue Dashboard on the right recording a Mastery Drill session with the card's forgetting curve](assets/native-drill.png){ width="900" }

---

### 7.4. Mastery Drill Card List
*(Popup)*

The [Card List](Mastery-Drill.md#card-list) of the popup drill, in a popup of its own, for the regular-queue drill.

