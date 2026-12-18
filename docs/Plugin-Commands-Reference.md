# Plugin Commands Reference

This is a complete list of commands registered in RemNote by the **Incremental RemNote** plugin. You can access these via the Command Palette (`Cmd+/` / `Cmd+/` or `Cmd+K` / `Ctrl+K`) or their assigned keyboard shortcuts.

See the [Keyboard Shortcuts](Keyboard-Shortcuts.md) page for default bindings.

> [!NOTE]
> **Selection-Aware Behavior:** Most commands are now context-aware. If you are in the Flashcard Queue but have explicitly focused a different Rem in the **Preview Document** pane, the command will prioritize your active editor selection over the current flashcard. This allows you to adjust priorities or view history for surrounding material without losing your place in the queue.

## Core Incremental Commands

- **[Make Incremental (Extract)](Getting-Started.md#making-a-rem-incremental)** (`Opt+X` / `Alt+X`) — `quick: ext`
  Tags the focused Rem with the `#Incremental` powerup.
  **Text Selection:** If text is selected in the editor, it performs a **[Reviewing-Items-in-the-Editor#extracting-text](Reviewing-Items-in-the-Editor.md#extracting-text)** (see below). If no text is selected, it initializes the current Rem with inherited or default priority.

- **[Extract with Priority](Getting-Started.md#making-a-rem-incremental)** (`Opt+Shift+X` / `Alt+Shift+X`) — `quick: ep`
  Tags the target with the `#Incremental` powerup and immediately opens the **Priority & Interval Popup**.
  **Text Selection:** Performs a **[Reviewing-Items-in-the-Editor#extracting-text](Reviewing-Items-in-the-Editor.md#extracting-text)**, creating a new child Rem from the selected text. The source text is highlighted in **blue**, and a **reference pin** to the new extract is inserted immediately after. The new extract includes a back-reference to the parent. The source Rem is also hidden from queue display so its slot doesn't show redundantly during review of the extract — the mechanism depends on what's installed: **Remove from Queue** powerup on the parent (preferred, survives extract relocation) when the [Hide-in-Queue integration](Utilities-Queue-Display.md) is enabled or the standalone Hide in Queue plugin is installed; otherwise **Remove Parent** powerup on the extract itself (fallback — see [Create Extract behavior](Utilities-Queue-Display.md#create-extract-source-rem-hiding-behavior)). If you extract from a PDF highlight, the new sub-extract will also automatically inherit a reference pin bridging directly back to the original PDF source!
  **Multi-rem selection:** When multiple Rems are selected, all are initialized as Incremental and the popup opens in **batch mode**.

![Extract Selection Demo](assets/extract-selected-text.gif)


- **[Reschedule Incremental Rem](Reviewing-Items-in-the-Queue.md#reschedule)** (`Ctrl+J`) — `quick: res`
  Manually pick a new target date interval, overriding the standard scheduler algorithm.

- **[Set Read Point (Bookmark)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems)** (`Ctrl+F7`) — `quick: srp`
  Marks the **focused rem** — a descendant of a **Rem-type** Incremental Rem's outline — as that IncRem's current **reading position** (the rem-type analogue of a PDF/HTML highlight bookmark). The owning IncRem is resolved from the active review session (Editor Review Timer or queue) when its outline contains the focused rem; otherwise from the **nearest ancestor** tagged Incremental. Use it while reading a long note/outline extract to remember where you stopped. Saved positions are kept in a read-point history.

- **[View Read Points (History)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems)** (`Ctrl+Shift+F7`) — `quick: vrp`
  Opens the **[Read Points popup](Plugin-Widgets-Reference.md#68-read-points-popup)** listing the read-point history for the current Rem-type IncRem (resolved from the focused rem or the active session). The most recent entry is the current reading position; click any entry to jump to that descendant.

- **Create Cloze Deletion** (`Opt+Z` / `Alt+Z`)
  Applies the native RemNote **Cloze Deletion** formatting to the selected text. Mimics the SuperMemo workflow for rapid creation of flashcards during incremental reading. Requires a selection — which can be plain text, a **Rem reference** (`[...](....md)`), or a mix of both; references anywhere in the selection (including on the front or back of a two-sided card) are clozed too, and the selected span is highlighted on the source Rem. The new cloze child is automatically tagged with the **Remove Parent** powerup, so the source Rem is hidden from queue display *only* while reviewing this specific cloze — sibling and descendant flashcards are unaffected. See [Remove Parent](Utilities-Queue-Display.md#remove-parent-rp-new) in Queue Display Utilities.

- **Create Cloze Deletion with Priority** (`Opt+Shift+Z` / `Alt+Shift+Z`)
  Identical to **Create Cloze Deletion**, but immediately opens the **[Prioritization-&-Sorting#set-priority-popup](Prioritization-&-Sorting.md#light-priority-popup)** after creating the cloze child Rem. The popup is pre-filled with the auto-computed priority (see below) and shows a **parent extract context panel** — including the parent's text, its resolved priority with source label, the number of existing cloze children, and the suggested priority with its formula (e.g. `30 + 2×10`). Use this when you want to review and optionally override the computed value.

Both `Alt+Z` and `Alt+Shift+Z` apply **automatic Card Priority graduation**: each new cloze created from a parent extract inherits a priority derived from the parent's priority plus a per-cloze step increment, so that the most important fact (first cloze) gets the lowest priority number and subsequent, less critical clozes get progressively higher numbers. The formula is `clamp(parentPriority + min(existingCount, 10) × stepSize, 0, 100)`, where `existingCount` is the sum of (a) the parent's `#cloze-extract`-tagged children and (b) the cards the parent rem already owns itself (native clozes plus front/back-direction cards if it is a flashcard). The decrement is capped at 10 steps regardless of how many prior cards/clozes exist. `Alt+Z` applies this silently; `Alt+Shift+Z` shows it in the popup so you can adjust.

- **[Dismiss Incremental Rem](Getting-Started.md#dismissing-an-incremental-rem-dismiss-button)** (`Ctrl+D`) — `quick: dis`
  Equivalent to clicking the "[Dismiss](Reviewing-Items-in-the-Queue.md#dismiss)" button. Removes the Incremental and transfers its history to the Dismissed powerup.

- **[Transfer Incremental Data to Parent Rem](Create-Incremental-Rem-from-PDF-Highlights.md#transfer-to-parent)** — `quick: ttp`
  Hands everything that makes this Rem incremental to its **parent**: priority, next-repetition date, the date it was first made incremental, the **whole repetition history** and the PDF/read-point reading state. The data is *moved*, not recreated, so the interval progression continues instead of restarting; the source Rem stops being incremental and its text, children and flashcards are left alone. Use it when an extract ended up under the outline heading that should have been the incremental item. A **🔀 Transferred from …** marker closes the moved history, naming where it came from. Works in the editor (focused Rem) and in the queue (item under review), and asks for confirmation first, naming both Rems and counting what moves. It refuses when the parent is **already** an Incremental Rem — dismiss it first (`Ctrl+D`), and the transfer will revive and keep that dismissed history — or when the Rem is top-level. Run on the source of an [interrupted transfer](Create-Incremental-Rem-from-PDF-Highlights.md#finish-interrupted-transfer), it finishes that transfer instead.

- **[Open Repetition History](Repetition-History-and-Statistics.md)** (`Ctrl+Shift+H`) — `quick: his` — [routes](Plugin-Widgets-Reference.md#how-ctrlshifth-routes) to the IncRem, flashcard or aggregated view
  Displays a comprehensive history popup. For Incremental Rems, opens the [IncRem Repetition History](Repetition-History-and-Statistics.md). For regular flashcards, opens the [Flashcard Repetition History](Reviewing-Items-in-the-Queue.md#flashcard-repetition-history).

- **[Open Study Dashboard](Study-Dashboard.md)** — `quick: sdb`
  Opens the [Study Dashboard](Study-Dashboard.md): a filterable summary of Incremental, Dismissed, and Flashcard activity (Global or Document scope, with multiple period presets and a custom date range), plus an expandable hierarchy of every rem with activity showing total time, reps, retention, and speed, and a [Graphs tab](Study-Dashboard.md#graphs-tab) plotting reviews, time, retention, speed and the answer-grade split per day, week, month or year. Auto-detects the focused rem in the editor or the current card in the queue to use as the Document-mode root; falls back to Global mode otherwise. From the [Menu Hub](Plugin-Widgets-Reference.md#menu-hub) it opens in Document mode on the document or the queue's scope.

- **[Execute Incremental Rem Repetition (Review in Editor)](Reviewing-Items-in-the-Editor.md#1-execute-repetition-command)** (`Ctrl+Shift+J`) — `quick: er`
  Open the Editor Review Timer to log a spaced-repetition event directly from your document, without needing to enter the queue.

- **[Recover Interrupted Editor Review](Reviewing-Items-in-the-Editor.md#recover-interrupted-review)** — `quick: rer`
  Reopens the offer to resume, save or discard an Editor Review Timer that RemNote lost to a crash or a quit.

- **[Next Item in Queue](Reviewing-Items-in-the-Queue.md#next)** (`Cmd+Right` / `Ctrl+Right`) — `quick: next`
  Records a rep and advances to the next item. Equivalent of clicking the "Next" button. Also saves PDF page history before advancing.


## Prioritization Commands

- **[Set Priority](Prioritization-&-Sorting.md#main-priority-popup)** (`Opt+P` / `Alt+P`) — `quick: pri`
  Opens the Full Priority widget to deeply adjust absolute and relative rankings of the Rem.

- **[Quick Set Priority](Prioritization-&-Sorting.md#main-priority-popup)** (Light Widget) (`Ctrl+Opt+P` / `Ctrl+Alt+P`) — `quick: qpri`
  Opens the zero-lag Light Priority widget for immediate integer adjustments.

- **Quick Increase Priority Number (Less Important)** (`Ctrl+Opt+Up` / `Ctrl+Alt+Up`)
  Instantly increases the priority number (making the item *less* important) by the configured [Priority Step Size](Plugin-Settings-Reference.md#priority) (default: `5`). No popup is shown.

- **Quick Decrease Priority Number (More Important)** (`Ctrl+Opt+Down` / `Ctrl+Alt+Down`)
  Instantly decreases the priority number (making the item *more* important) by the configured [Priority Step Size](Plugin-Settings-Reference.md#priority) (default: `5`). No popup is shown.

- **[Batch Priority Change](Prioritization-&-Sorting.md#batch-priority-change-increms-flashcards)**
  A powerful widget for managing the priorities of multiple Incremental Rems at once, designed for large documents with many nested items. (No quick code)


  **Use Cases:** Batch decrease priority of a document/branch after a test, or adjust priorities when your interest in a given subject increases or decreases.

  **Access:**

  - Via the **Command Palette**: search for "Batch Priority Change".
  - From the [Menu Hub](Plugin-Widgets-Reference.md#menu-hub) (⋯ → **Incremental RemNote…** on a document) to act on it and its descendants.

  **Priority Operations:**

  - **Increase Priority**: Makes items more important by multiplying their priority value.
  - **Decrease Priority**: Makes items less important.
  - **Spread Evenly**: Distributes priorities linearly across a range you define.
  - **Adjust Proportionally**: Remaps priorities to a new range while maintaining relative spacing.

  **Advanced Features:** Interactive table with filtering by name/type/priority range, sorting by any column, "Preview Changes" mode, and CSV export.

  ![batch priority change widget](assets/batch-priority-change-widget-new.png){ width="900" }

- **[Batch Assign Card Priority for tagged rems](Prioritization-&-Sorting.md#batch-card-priority-flashcards)** (`Opt+Shift+C` / `Alt+Shift+C`)
  Assign `CardPriority` to hundreds of rems at once, based on a tag. 
  
  **Use Case:** If you previously used tags to prioritize your cards (e.g., `#important!`, `#P1`, `#P2`, `#P3`) before the Incremental RemNote prioritization system, you can convert your old tagging system to the new one in bulk.

  **Features:**

  - Assign random priorities within a specific range (e.g., 20–40).
  - Intelligently handles IncRems — use their existing IncRem priority as their Card Priority.
  - Safely updates rems with existing `manual` or `incremental` priorities by requiring explicit "Overwrite" confirmation, with color-coded badges distinguishing **Manual CP** (amber) from **Incremental CP** (green).

  **Access:** Focus a tag rem and run the command from the Command Palette, or use the [Menu Hub](Plugin-Widgets-Reference.md#menu-hub) on it.

  ![Batch Card Priority Assignment by Tag](assets/uploaded/b4fed324-d03d-4fb6-871f-2c643ed63467.png){ width="450" }

## Special Operations

- **[Priority Queue](Priority-Review-Document.md#the-priority-queue-popup)** (`Opt+Shift+L` / `Alt+Shift+L`) — `quick: prq`
  Opens the Priority Queue popup for the focused document or the whole knowledge base: the persistent review document that is topped up to a fill target with your highest-priority due items and drained as you review them — refresh, drain, refill, practise, and the Cooling list. Also in the [Menu Hub](Plugin-Widgets-Reference.md#menu-hub) of a document or of the queue, and on the **Priority Queue** button of the [Incremental RemNote panel](Getting-Started.md#the-incremental-plugin-panel).

- **[Learn - Practice Priority Queue (Full Knowledge Base)](Priority-Review-Document.md#practise-it)** (`Cmd+L` / `Ctrl+L`) — `quick: learn`
  The plugin's main action: opens the queue straight on the full-KB Priority Queue document, the same route as its Practice button and the **▶** button of the [Incremental RemNote panel](Getting-Started.md#the-incremental-plugin-panel).

- **[Clean Priority Review Documents](Priority-Review-Document.md#cleaning-up-leftovers)** — `quick: clean`
  Drains every document tagged *Priority Review Queue* at once: finds the entries whose Rem no longer has anything due — or is cooling — and removes them after you confirm, per document. Leftover snapshot documents from earlier versions with **no flashcards left due** are deleted outright; Priority Queue documents are never deleted. Entries you have written notes under, and documents holding them, are never touched.

- **[Recognition First: Release All Held Concepts](Priority-Review-Document.md#recognition-first)** — `quick: rfr`
  Sets every concept held by Recognition First back to practising both directions, and reports how many were released.

- **[Open Sorting Criteria](Prioritization-&-Sorting.md#sorting-criteria)** — `quick: sort`
  Brings up the Sorting dialog to manipulate the flashcard:increm ratio and queue randomization.

- **[Open Priority Shield Graph](Prioritization-&-Sorting.md#priority-shield)** — `quick: shi`
  Open your dynamic progress tracker graph.

- **[Open Weighted Shield Popup](Prioritization-&-Sorting.md#weighted-shield)** — `quick: wsh`
  Open the Weighted Shield breakdown popup for the current scope (sub-queue when in the queue, focused rem when in the editor).

- **[Open Incremental Rems Main View](IncRem-List-and-Main-View.md)** (`Opt+Shift+I` / `Alt+Shift+I`) — `quick: inc`
  Opens a full-page tracking list of every Incremental Rem in your Knowledge Base.

- **[PDF Control Panel](PDF-Incremental-Reading-Workflow.md#3-pdf-control-panel)** — `quick: pdf`
  Opens the advanced PDF Control Panel popup for the current PDF source. Allows you to set page ranges for chapters, view and manage all other Rems using the same PDF, track reading time per session and total, view reading history, and set priorities — all from a single interface.

  ![PDF Control Panel](assets/uploaded/b4efa027-aed6-4e1e-ac7c-f8d310af2f88.gif){ width="550" }

- **[Copy Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources)** (`Ctrl+Shift+F1`) — `quick: copy`
  Copies all sources from the **focused Rem** into a session clipboard. Use this to capture the PDF source rem from a template chapter before pasting it onto other chapters/sections.

- **[Paste Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources)** (`Opt+Shift+V` / `Alt+Shift+V`) — `quick: paste`
  Adds the previously copied sources to **all selected Rems** (multi-select supported), or to the focused Rem if nothing is selected. Sources already present are silently skipped (idempotent). Together with **Copy Rem Sources**, this automates the [PDF-Incremental-Reading-Workflow#2-copying-and-pasting-sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources).

- **[Confirm Pick in Editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor)** (`Opt+Shift+Enter` / `Alt+Shift+Enter`) — `quick: pph`
  Creates the Rem waiting for a parent (after **📍 Pick in editor** in the Select Parent popup) under the Rem that has the cursor; a target outside the IncRem under review needs a second press to confirm. After **↪** in Repetition History, it [moves the record's time](Plugin-Widgets-Reference.md#move-to-another-rem) to the Rem that has the cursor instead. *(Called Place Pending Rem Here before v1.0.255.)*

- **[Cancel Pick in Editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor)** — `quick: cpp`
  Drops the Rem waiting for a parent, or the history record waiting to be moved, and closes its card, like `Esc`. *(Called Cancel Parent Pick before v1.0.255.)*

### Queue Menu Actions { #queue-menu-actions }

In the [Menu Hub](Plugin-Widgets-Reference.md#menu-hub) opened from the queue's ⋮ menu → **Incremental RemNote…**.

<iframe src="../demos/menu-hub.html?view=queue" title="Queue menu and Menu Hub demo" loading="lazy" style="width:100%;height:440px;border:0;display:block"></iframe>

- **No Inc Rems for 15 min**
  Temporarily disables the injection of Incremental Rems into your queue for 15 minutes, allowing you to focus purely on flashcards. A timer countdown widget appears in the queue to show the remaining time.

- **Disable / Enable Inc Rems on this device**
  Permanently toggle whether Incremental Rems should appear in the queue on the current device (saved to local storage). Useful for devices with smaller screens where the reading interface is cluttered. A yellow banner will appear for 10 seconds whenever you enter the queue to remind you if they are disabled.


  ![Queue in Mobile showing No Inc Rem in this Device indicator](assets/queue-mobile-devicenoincrem-indicator.png){ width="400" }


### Video Commands { #video-commands }

- **[Add Video Transcript](Incremental-Video.md#transcripts)** — `quick: avt`
  Writes the transcript of a YouTube video, or of a Video Extract's range, from the video's captions — from its audio when it has none and Whisper is set up. Works on the queue item, the focused Rem, the Rem under review or an open pane's Rem, and from a note inside a video or extract. Needs the [helper](Incremental-Video.md#setup).

- **[Add Video Transcript from Audio](Incremental-Video.md#transcripts)** — `quick: avta`
  The same, transcribed from the audio with Whisper on your computer even when the video has captions.

- **[Import Local Videos](Incremental-Video.md#import-local-videos)** — `quick: ilv`
  Pick a folder of videos on your computer and import it as a document of Incremental Rems, one per video, all due today or one more every N days. Desktop on macOS, with the [helper](Incremental-Video.md#setup).

- **[Link Local Video](Incremental-Video.md#link-local-video)** — `quick: llv`
  Pick one video file for the focused Rem and make the Rem Incremental.

- **[Link Local Video as Card Extra](Incremental-Video.md#card-video)** — `quick: llce`
  Pick a video file that explains the focused flashcard. It shows under the answer after Show Answer, and under the Rem's title in the editor; nothing is made Incremental. Desktop on macOS, with the [helper](Incremental-Video.md#setup).

---

## Utilities

- **Mastery Drill** — `quick: dri`
  Opens the [Mastery Drill](Mastery-Drill.md) — a focused re-practice queue for cards rated *Forgot* or *Hard*. Cards are added automatically as you review; they leave the drill once rated *Good* or *Easy*. It opens in the popup or in RemNote's own queue, per [Where the Drill Runs](Mastery-Drill.md#where-the-drill-runs).

- **Mastery Drill (popup)** / **Mastery Drill (regular queue)**
  Open the drill in that place, whatever *Where the Drill Runs* says.

- <a id="convert-extracted-markup-to-rich-text"></a>**Convert extracted markup to rich text** (`Opt+Shift+M` / `Alt+Shift+M`) — `quick: cem`
  Turns markup left behind by PDF text-layer extraction into real RemNote rich text: `\[…\]` and `$$…$$` become a display formula, `\(…\)` and `$…$` an inline one, `**bold**` and `*italic*` become formatting, and `--` / `---` become an en dash (–) / em dash (—). Dashes are spelled out because a rebuilt text layer's font has no dash characters; a `--` inside a formula is left alone.
  RemNote's PDF highlight extraction copies the page's text layer **verbatim** — it runs no markdown or LaTeX parser — so highlights over a PDF whose text layer carries markup in source form arrive as literal characters. This command finishes the conversion afterwards.
  Focus a Rem and run it. If the Rem has descendants, the **whole subtree** is converted, so it can be pointed at a chapter or an entire Highlights document at once. Images, Rem references and formulas that are already rich text pass through untouched, and Rems with nothing to convert are never rewritten — so it is safe to re-run.

  A single `$` is matched conservatively, since a lone dollar is more often a price than a formula: the opening `$` may not be followed by a space, the closing one may not be preceded by a space or followed by a digit, the span may not contain another `$` or cross a line break, and `\$` is never a delimiter. So `It costs $5 and $10 more.` is left alone.

  > [!NOTE]
  > When you **author** a text layer, write `\[…\]` / `\(…\)`, not `$$…$$` / `$…$`. RemNote unescapes markdown inside dollar-delimited spans before the math parser sees them, which strips the backslash from `\,` `\;` `\{` `\}` `\%` `\\` — the formula still renders, just wrongly (a thin space becomes a literal comma). Dollar delimiters are recognised by this command for PDFs you did not author.

- **AI Transcribe PDF Highlight** — `quick: ait`
  Replaces the focused PDF highlight's raw text with an AI transcription of the highlighted region: clean text, formulas as LaTeX, list markers kept. Same as the **✨** button in the PDF highlight toolbar. Needs the [AI helper](Desktop-Helpers.md#ai-helper) and Claude Code — see [AI Transcription of PDF Highlights → Setup](AI-Transcription-of-PDF-Highlights.md#setup).

- **Open in Logos** — `quick: olg`
  Opens the focused extract at its passage in Logos, or the book's Incremental Rem at its Logos bookmark, looking up through the parents when the focused Rem has neither. Registered only while the **Logos Bible Software Bridge** setting is on; needs the LogosBridge helper — see [Logos Bible Software Integration](Logos-Bible-Software-Integration.md#review).

- **Restore PDF Highlight Text Before AI**
  Puts back the text that the last AI transcription replaced on the focused highlight. The previous text is kept on the device where you transcribed. See [Undoing a transcription](AI-Transcription-of-PDF-Highlights.md#restore).

- **[Pin Source Quote](Source-Pins.md#pin-source-quote)** (`Opt+Shift+Q` / `Alt+Shift+Q`) — `quick: psq`
  Pins the source of the focused or selected Rems' text (in the queue, the card on screen): finds the passage in the PDF or saved web article open in a pane and appends a pin to its highlight, reusing a highlight that already covers it or creating one. Works in a PDF's page view, a saved web article and a PDF's Text Reader view (asking which, when a PDF has both). Needs the local helper — see [Source Pins](Source-Pins.md).

- **[Pin Source Quote (Quote Rems in descendants)](Source-Pins.md#quote-rems-in-descendants)** (`Ctrl+Opt+Shift+Q` / `Ctrl+Alt+Shift+Q`) — `quick: psqd`
  Runs Pin Source Quote on every Rem formatted as a Quote in the focused Rem and all its descendants, or in each selected Rem's subtree; other Rems are left alone.

- **[Find Sources (by meaning)](Source-Pins.md#find-sources)** — `quick: fsq`
  Finds, in the background, the passages of your library that say what the focused or selected Rems say (summaries, paraphrases, translations), then a notice opens the review: accept passages and they are pinned, optionally with their quotes and AI notes as child Rems. Needs a [corpus provider](Corpus-Provider.md) with semantic search.

- **[Check Statement against Sources](Source-Pins.md#check-statement)** — `quick: cks`
  Find Sources, then Claude's verdict on each focused or selected Rem (✅ correct, ⚠️ partly, ❌ contradicted, ❔ not covered), judged only from the passages found, with an observation citing book and page; after review, written under the Rem as a dated Check Rem with the passages it rests on. Needs a [corpus provider](Corpus-Provider.md) with semantic search and the Claude CLI.

- **[Ask Your Sources](Source-Pins.md#ask-your-sources)** — `quick: ask`
  The focused Rem holds a question or a topic: Find Sources looks for the passages that answer it, then Claude answers only from them, with sections, quotes chosen per section and the sources' divergences; after review, written under the Rem as a dated answer. The review takes a [follow-up](Source-Pins.md#ask-follow-up) (`F`) to ask again with what to improve or add. Needs a corpus provider with semantic search and the Claude CLI.

- **[Find Interference](Source-Pins.md#find-interference)** — `quick: intf`
  What in your library the focused or selected note could be confused with (≈ similar but distinct: the same frame with another value or referent), and what contradicts it (≠, differences of scope included) or confirms it (=), sorted by Claude from the passages found; after review, written under the note as a dated Interference Check with pinned quotes, and `C` turns ≈ and ≠ rows into [discrimination cards](Source-Pins.md#discrimination-cards). Needs a corpus provider with semantic search and the Claude CLI.

- **[Open in Corpus Reader](Corpus-Provider.md#op-open-in-reader)** — `quick: oir`
- **[Follow the Queue in the Corpus Reader](Corpus-Provider.md#op-follow-queue)** — `quick: fqr`
- **[Play the Passage in the Corpus Reader](Corpus-Provider.md#op-follow-queue)** — `Alt`/`Opt` + `Shift` + `P`, `quick: ppr`
- **[Find Figure in Corpus](Corpus-Provider.md#op-find-figures)** — `quick: ffc`
- **[Send Image to Corpus](Corpus-Provider.md#op-add-figure)** — `quick: sic`
- **[Link Figure Mentions](Corpus-Provider.md#op-figure-mentions)** — `quick: lfm`
- **[Link Figure Mentions in descendants](Corpus-Provider.md#op-figure-mentions)** — `quick: lfmd`
- **[Suggest Figure Links when a document opens: on / off](Corpus-Provider.md#op-figure-mentions)** — `quick: sfl` (**s**uggest **f**igure **l**inks: the notice on opening a document and the panel while typing)
  Opens your corpus provider's reader, in the browser, on the passage the focused Rem comes from: a PDF highlight, a note under a book's notes, an extract the reader made. Appears only when the provider has a reader.

- **[Find Sources (by meaning) in descendants](Source-Pins.md#find-sources-in-descendants)** — `quick: fsqd`
  Find Sources on every statement under the focused or selected Rems (a summary or course document): lists read as one statement with their lead-in, headings and short labels left out, statements already pinned skipped; three at a time in the background, one review for the run.

- **[Check Statements against Sources in descendants](Source-Pins.md#find-sources-in-descendants)** — `quick: cksd`
  Check Statement on every statement under the focused or selected Rems, the same way.

- <a id="store-linked-images-audio-in-remnote"></a>**Store linked images & audio in RemNote** — `quick: slm`
  An image or audio added through **Embed Link** (or **Audio Search**) is saved as the bare web address: nothing is copied, so the Rem breaks the day that server moves or removes the file, and it does not play offline. This command fetches each such file, stores it in RemNote the way an uploaded file is stored, and points the Rem at the stored copy.
  Run it on the focused Rem or on a selection of Rems; front and back are both handled. The Rem itself is edited in place — only the address inside the image or audio changes — so its flashcards and their history are untouched. Files RemNote already stores, and video embeds such as YouTube, are left alone, so it is safe to re-run.
  Works best in the desktop app, which may fetch from any server. Storing audio leaves one empty top-level Rem behind per run.
  📖 See [Utilities → Store Linked Images & Audio in RemNote](Utilities-Cleaning-Up.md#store-linked-images-audio).

- **Store linked images & audio in RemNote (with descendants)**
  The same, over the focused or selected Rems and their whole subtree — point it at a document to store everything it links to.

- <a id="upscale-image-with-chatgpt"></a>**Upscale image with ChatGPT** — `quick: upi`
  Regenerates the focused Rem's image (each image in turn, front and back) at a higher resolution with ChatGPT's image model, then shows the original beside the result with an automatic check for changes. **Replace image** swaps the new image into the Rem in place; nothing changes until you press it. Keep the popup open while it works (about 45 seconds per image). Needs the **Local Media Bridge** setting, its helper and the Codex CLI signed in with a paid ChatGPT plan.
  📖 See [Local Media Bridge → Upscale an image with ChatGPT](Local-Media-Bridge.md#upscale).

- <a id="redraw-image-as-svg-with-claude"></a>**Redraw image as SVG with Claude** — `quick: rdi`
  Draws the focused Rem's diagram or graph (each image in turn, front and back) again as an SVG, sharp at any size, then shows the original beside the result with the same check as the upscale. It runs in the background (about a minute per image); **Replace image** swaps it into the Rem in place, and nothing changes until you press it. Not for photographs: Claude says so. Needs the **Local Media Bridge** setting, its helper (version 31), Claude Code signed in with your Claude account, and Google Chrome.
  📖 See [Local Media Bridge → Redraw a diagram as SVG with Claude](Local-Media-Bridge.md#redraw).

- <a id="read-aloud"></a>**Read aloud** — `quick: ra`
  Turns the focused Rem (or document) and everything under it into a spoken audio file and adds it as the Rem's first child, stored in RemNote. A popup shows the script to be spoken, editable, with three modes (**Literal**, **Adapted** by AI, or an AI **Summary** of the length you set), the engine and voice (Gemini TTS, Azure or ElevenLabs, with your own key) and the estimated duration and cost; nothing is paid for until **Generate**. Needs the **Local Media Bridge** setting and its helper (version 12).
  📖 See [Read Aloud](Read-Aloud.md).

- <a id="add-pronunciation"></a>**Add pronunciation (Extra Card Detail)** — `quick: pron`
  Reads the focused or selected Rems aloud, front and back only (in the queue, the card on screen), plays the audio, and adds it as each Rem's first child, captioned 🔊, with the **Extra Card Detail** powerup and the plugin's **Pronunciation** powerup (a speaking-head icon). No popup; the suggested engine and a random voice. Needs the same setup as Read aloud.
  📖 See [Read Aloud → Add pronunciation](Read-Aloud.md#pronunciation).

  *Upscale image with ChatGPT*, *Redraw image as SVG with Claude*, *Read aloud* and *Add pronunciation* are registered only while the **Local Media Bridge** setting is on.

- <a id="audio-playlist"></a>**Audio Playlist: Play This Branch** — `quick: apb`
  Plays every audio under the selected Rems, the Rem with the cursor or the open document, one after the other, in a floating player that remembers where you stopped. With nothing to play under the cursor, the whole document plays.

- **Audio Playlist: Play Rems Tagged With This Rem** — `quick: apt`
  Plays every audio in the Rems tagged with the focused Rem or the open document (a tag's own page), across the knowledge base.

- **Audio Playlist: Open Player** — `quick: apo`
  Opens the player on the playlist heard last, paused where it stopped.

  The first two are also in the document's [Menu Hub](Plugin-Widgets-Reference.md#menu-hub), which is how to start a playlist on a phone.
  📖 See [Audio Playlist](Audio-Playlist.md).

- <a id="cycle-image-size"></a>**Cycle Image Size (Fit / Large / Medium / Small / Original)** (`Opt+Shift+G` / `Alt+Shift+G`) — `quick: cis`
  Resizes the images of a card or Rem, including imported ones the queue can show zoomed in and cut off. Each press moves them one step along **Fit → Large → Medium → Small → Original**, and a small bar shows the size set.
  Acts on the current queue card (or the Rem selected in the previewer), or on the focused or selected Rems in the editor, and three levels below. It asks first before changing images you have sized, or more than 5 images. Image Occlusions and highlight images are left alone.
  📖 See [Utilities → Cycle Image Size](Utilities-Cleaning-Up.md#cycle-image-size).

### Queue Display Commands

These commands tag a Rem with one of the [Utilities#queue-display-utilities](Utilities-Queue-Display.md) powerups. The tagged Rem then renders differently (or is removed entirely) during queue review. All commands work both from the editor and directly inside the Queue. See the [Utilities](Utilities-Queue-Display.md) page for visual examples and full behavior of each powerup.

**Always available:**

- **Remove Parent** — `quick: rp`
  Hides the immediate parent of the tagged Rem from the queue, on **both front and back** of the card (no "Hidden in queue" placeholder). Used internally by **Create Cloze Deletion** above.

- **Remove Grandparent** — `quick: rgp`
  Same as Remove Parent, one level up.

- **Hide Front Extras (Table Properties)** — `quick: hfe`
  Hides the [table properties shown on the front](Utilities-Queue-Display.md#hide-front-extras) of the tagged flashcard — the ones a card-generating table column is configured to print on the question side. They still show on the back.

**Gated by the *Enable Hide-in-Queue powerups and commands* setting** (default off — see [Utilities → Activation](Utilities-Queue-Display.md#activation) for the standalone-plugin warning):

- **Hide in Queue** — `quick: hiq`
  Replaces the tagged Rem's content with a "Hidden in queue" placeholder on the front of descendant flashcards.

- **Remove from Queue** — `quick: rfq`
  Completely removes the tagged Rem from the queue's visual hierarchy. Used internally by **Extract with Priority** above when available.

- **No Hierarchy** — `quick: nh`
  Hides any ancestors on both front and back of the tagged flashcard.

- **Hide Parent** — `quick: hp`
  Hides the immediate parent on the front side of the tagged flashcard (revealed on the back).

- **Hide Grandparent** — `quick: hgp`
  Hides the grandparent on the front side of the tagged flashcard (revealed on the back).

### True or False Card Commands

Turn statements into [True or False cards](Utilities-True-or-False-Cards.md). All of them act on the focused Rem, a multi-Rem selection, or the current queue card.

- **True/False: Mark as True** (`Ctrl+Shift+T`) — `quick: tft`
  Tags the Rem `TFT` and makes sure its back says ✅, keeping whatever the back already holds. A Rem with no back becomes a forward-only card.

- **True/False: Mark as False** (`Ctrl+Shift+F`) — `quick: tff`
  The same with the `TFF` tag and ❌. Running it on a card marked true flips the verdict, swapping only the mark.

- **True/False: Judge by Emoji** (`Ctrl+Opt+Shift+J` / `Ctrl+Alt+Shift+J`) — `quick: tfj`
  [Marks question cards without clozes](Utilities-True-or-False-Cards.md#judge-by-emoji) as true or false from the mark on their back (✅ ✔️ ☑️ ✓ or ❌ ✖️), or else the words true, false, verdadeiro/a or falso/a, skipping everything else. On a single Rem it also covers its descendants, asking first with the counts; cards judged by a word are always listed for you to tick.

- **True/False: Convert Pasted Tags** — `quick: tfc`
  For cards [imported from text](Utilities-True-or-False-Cards.md#importing-from-text) with `#[[TFT]]` / `#[[TFF]]`: swaps those plain tags for the powerups, writes the mark where it is missing, and deletes the plain tag Rem once unused. Covers the selected Rems, or the focused Rem and everything under it.

- **True/False: Remove Marking** — `quick: tfx`
  Removes the tag and its styling. The card and its back text are left as they are.

### Other utilities

- **[Copy Rem ID](Utilities-Finding-and-Navigating.md#copy-rem-id)** (`Ctrl+Opt+I`) — `quick: id`
  Copies the ID of the focused Rem, or of each selected Rem (one per line), to the clipboard; in the queue, the current card's Rem; with only a PDF or web page open, that document. On a Rem with sources, or when another Rem is still focused behind an open PDF, a [picker](Utilities-Finding-and-Navigating.md#copy-rem-id-picker) lets you choose which ID to copy. Silent through the [Local Media Bridge](Local-Media-Bridge.md) helper when it runs, otherwise via a small popup where `Enter` or `⌘C` copies.

- **Toggle Ignore Tag** (`Ctrl+Shift+I`) — `quick: ign`
  Adds or removes the `#ignore` tag on the **focused editor Rem**, or on a **multi-rem selection** (select several rems in the outline and run it from the Omnibar). The plugin registers CSS so ignored rems and their descendants are rendered smaller and slightly dimmed (full opacity returns on hover/focus), and the `#ignore` chip itself is hidden from the editor tag bar to keep the document clean.
  **Multi-rem behavior:** if **every** selected rem is already tagged, the tag is **removed** from all; otherwise it is **added** to those that lack it (so a mixed selection becomes uniformly tagged).

  **Use Case:** During [Incremental Reading](IR-Flow--Reading-Extracting-and-Clozing.md), use this to signal that a snippet has already been read but wasn't important enough to make Incremental — it stays in place for archive or future consultation, and the de-emphasized styling tells you not to re-process it next time you're exposed to it.

- <a id="toggle-text-to-speech"></a>**Toggle Text to Speech** (`Opt+Shift+T` / `Alt+Shift+T`)
  Adds or removes RemNote's own **Text to Speech** powerup, the one behind the native `/tts` command, which works only in the editor and has no shortcut. This one also works **in the queue**, on the card or Incremental Rem on screen (or on the Rem selected in the previewer); in the editor it acts on the **selected Rems**, or on the focused Rem.
  **Multi-rem behavior:** if every target already has the powerup it is removed from all of them; otherwise it is added where it is missing.
  The powerup also covers everything below the Rem that carries it. When a Rem gets it from an ancestor, the command changes nothing and names that ancestor, so you can turn it off there.

- **Tag Rems With Images** — `quick: img`
  Scans for images and tags each Rem that holds one with **`HasImage`** — so RemNote's native document filter can isolate them. Checks **front text and back text**, so an image on the back of a flashcard counts.

  - **Popup first:** the [Image Scan popup](Plugin-Widgets-Reference.md#69-image-scan-popup) offers two scopes — the **focused Rem** (or the **open document**), named on the button so you can verify the target, or the **whole knowledge base**.
  - **Reports in place:** for a scoped run, the same popup shows live progress and then the result — scanned, holding images, tagged, cleared — alongside how to filter a document and how to build a Search Portal on the tag. It stays open until you close it.
  - **Whole KB in the background:** a whole-knowledge-base run closes the popup at once and reports its progress and result in a notice, so you can keep working ([details](Utilities-Finding-and-Navigating.md#whole-kb-background)).
  - **Self-correcting:** Rems inside the scanned scope that carry the tag but no longer hold an image lose it, so a re-run never leaves stale marks. Nothing outside the scope is touched.
  - **Invisible tag:** the `HasImage` chip is hidden from the editor tag bar (your own tags on the same Rem stay visible).

  **Use Case:** reviewing all the figures of a chapter, or finding the images you have not yet turned into occlusion cards — neither of which RemNote's search can do, because an image carries no indexed text.

  - **Cost:** reading Rems is fast; writing tags is not. The **first** whole-KB run is slow in proportion to the images it finds (~30 min for 23,000 tags on a 413k-Rem knowledge base), and every run after it takes seconds because there is nothing left to write.

  📖 See [Utilities → Filter a Document by Images](Utilities-Finding-and-Navigating.md#filter-a-document-by-images) for the full workflow.

- **Remove `HasImage` Tags** — `quick: rmimg`
  Takes the **`HasImage`** tag off every Rem that carries it, in the focused Rem's subtree (or open document) or across the **whole knowledge base**. Same popup, same scopes and keys as the scan above; the whole-KB cleanup runs in the background with a notice, too.

  - **Nothing is lost:** the tag is derived from the images themselves, so **Tag Rems With Images** rebuilds it exactly. Re-running the scan *is* the undo — which is why this command has none of its own.
  - **Cost:** the same per tag as applying them, so clearing a whole knowledge base takes as long as tagging it. Prefer the document scope unless you want the tag gone everywhere.

  **Use Case:** you ran a whole-KB scan, decided you would rather not carry the tag on tens of thousands of Rems, and want it gone — something RemNote itself cannot do in bulk.

  📖 See [Utilities → Clearing the tag](Utilities-Finding-and-Navigating.md#clearing-the-tag).

- **Bulletize Inline Selected Text** (`Shift+F8`) — `quick: bul`
  Toggles a `• ` prefix at the start of each line **within a single rem**, across a multi-line selection. Built for restoring bullets that a **PDF highlight flattened** into soft-wrapped text (lines joined by `Shift+Enter`) before turning the highlight into an IncRem.

  - **Toggle:** if every non-empty selected line already starts with `• `, all are stripped; otherwise the prefix is added only to the lines that lack it (no double bullets).
  - **Selection modes:** a multi-line text selection acts on every line it touches (partial selections expand back to each line's start); a collapsed cursor bulletizes the rem's entire front text.
  - **Formatting-safe:** preserves highlights, colors, references and other inline nodes; empty lines are skipped; the bullet is inserted as a plain node.

  📖 See [Utilities → Bulletize Inline Selected Text](Utilities-Text-and-Lists.md#bulletize-inline-selected-text) for full behavior and examples.

- **Inlinize Detected List** (`Ctrl+Shift+F8`) — `quick: inl`
  Detects a list flattened onto one line by a PDF highlight (`… evitá-las: 1 Aumentar… 2 Deixar… 3 O Oficial…`, or bullets run together like `… reconhecidas: • alvos…; • ocorrem…`) and inserts a line break + `• ` before each item, turning it into soft-wrapped bulleted lines **in the same rem**. Enumerated items and fill-in blanks keep their marker; existing `•`/`-`/`*` markers are normalized to `• `. Acts on the **focused rem** (no selection needed) and is `Ctrl+Z`-able — the review checkpoint before breaking to children.

  - **Press again:** on a list that is already split, it switches to a **blank line between items with no bullets**, and back on the next press.
  - **Detection:** enumerated lists follow an **ascending chain** (accepts only the next expected value at a word boundary, preferring markers after sentence punctuation), so stray numbers in prose aren't mistaken for markers. Supports decimal (`1`, `1.`, `1)`), lettered (`a)`, `b.`) and roman (`i.`, `ii.`) enumerators, also with a spaced dash (`I - `, `1 - `), **depth/compound markers** (`1.1`, `1.2`… and mixed `1.a`, `1.b`…, kept as flat siblings), **fill-in blanks** (`( )`, two or more), plus **bullet/dash lists** (`•`, `-`, `*`) — a marker must stand alone, and dash/compound lists need a clause boundary (`:`, `;`, `.`) before the first item to rule out parenthetical dashes and inline version numbers.

- **Break Inline List Into Children** — `quick: brl`
  Splits an inline-bulletized list rem into child rems: the caput/title stays on the parent, each item line becomes a child (order preserved, `• ` prefix stripped, blank lines skipped).

  - **PDF-highlight pin follows the caput:** if the rem has a pin to a PDF highlight (toolbar-created *or* pasted as text + pin; the `#pdfextract` tag is optional), it's moved to the end of the caput instead of the last item.
  - **Images & other pins survive:** a trailing image becomes its own **last child item**; other trailing references join the caput; a mid-list image stays with its item.
  - **Undoable:** snapshots the original text + created child IDs to synced storage first, so **Restore List Rem** can reverse it exactly.
  - **Flashcard-safe:** refuses rems that have back text (to avoid scrambling a card). Run **Inlinize Detected List** first.

- **Restore List Rem** — `quick: rlr`
  Reverses the most recent **Break Inline List Into Children** on the focused rem: deletes exactly the children it created (skipping any you re-parented), rewrites the original front text from the snapshot, and clears the snapshot.

  📖 See [Utilities → Inlinize & Break Lists](Utilities-Text-and-Lists.md#inlinize-break-lists-from-pdf-highlights) for the detection algorithm, the full workflow, and limitations.

- **Text Case Converter** (`Shift+F3`) — `quick: case`
  Cycles through **Title Case** → **UPPERCASE** → **lowercase**.

  - **Smart Detection:** Automatically detects the current case and moves to the next stage.
  - **Rich-Text Safe:** Preserves bold, italic, highlights, and other formatting even across element boundaries.
  - **Acronyms & numerals:** Title Case keeps acronyms and initialisms uppercase (`(ab)` → `(AB)`), from a built-in list plus your own in **IE Settings → Other → Title Case Acronyms**, and recognises Roman numerals used as numbering (`seção ii` → `Seção II`).
  - **Multi-Rem:** Select one or more whole rems in the outline and the cycle applies to each rem's text (and the back text of concept/descriptor rems) in one shot.
  - **Inspired by:** This feature was inspired by Toshi's ["Text Case Converter"](https://github.com/hitsu3r/remnote-text-case-converter) plugin.

  📖 See [Utilities](Utilities-Text-and-Lists.md#text-case-converter) for more details and Title Case rules, and [Acronyms and initialisms](Utilities-Text-and-Lists.md#acronyms-and-initialisms).

  ![Text Case Converter demo](assets/text-case-converter.gif)

- **Restructure Outline by Headings** — `quick: roh`
  Re-nests a flat or mis-pasted document so that paragraphs and lower-level headings sit under their preceding higher-level heading. Opens a side-by-side **Before | After** preview with per-rem **Preserve / Flatten** toggles for non-heading rems with existing children.

  - **Scope:** single rem selected → operates on its descendants; multi-rem selected → operates on those rems plus their descendants, slotting the result back into the selection's original position so unselected siblings keep their relative order.
  - **Headings:** supports **H1 through H6**. Heading-level skips (e.g. `H1 → H3` with no `H2` between) are handled — the `H3` nests directly under the `H1`.
  - **Undo:** after applying, an **Outline Restructured** banner appears in the sidebar with an **Undo Restructure** button; also available as the `Revert Last Outline Restructure` command (below). Single-slot, session-scoped.

  📖 See [Utilities → Restructure Outline by Headings](Utilities-Outline-and-Headings.md#restructure-outline-by-headings) for the full algorithm and preview UI details.

- **Revert Last Outline Restructure** — `quick: rolr`
  Reverts the most recent Restructure Outline by Headings operation in this session. Same effect as the **Undo Restructure** button on the sidebar banner. Restores every moved rem to its exact prior parent and position.

- **Set Next Heading Level** — `quick: hn`
  Styles the selected rem(s) as **one heading level deeper than their parent** — e.g. under an `H3` parent the rem becomes `H4`. Reuses the same H1–H6 detection/application as Restructure Outline by Headings, so H4/H5/H6 (stored in the Header powerup's `Size` slot) work too.

  - **Direct case:** parent is a heading `Hn` → rem set to `H(n+1)` (clamped at `H6`).
  - **Grandparent fallback:** parent isn't a heading but the grandparent is `Hn` → a confirmation dialog offers to set the **parent** to `H(n+1)` and the **rem** to `H(n+2)` (e.g. grandparent `H2` → parent `H3`, rem `H4`); Cancel leaves both unchanged.
  - **Multi-rem:** select several rems → each is styled relative to its own parent; all grandparent-fallback cases are covered by a **single** confirmation, and a shared parent is promoted only once. Rems with no ancestor heading are skipped (reported in a summary toast).

  📖 See [Utilities → Set Next Heading Level](Utilities-Outline-and-Headings.md#set-next-heading-level).

- **Apply Heading Levels by Hierarchy (Table of Contents)** — `quick: htoc`
  Assigns heading levels (H1–H6) to the selected outline **by each rem's depth in the hierarchy**, to a level range you choose — a one-shot "table of contents". Never moves rems; only changes their level. Reuses the same H1–H6 detection/application as Restructure Outline by Headings.

  - **Selection → forest:** the selection is reduced to its topmost rems (forest roots) = the top level; everything beneath is leveled by depth. Selecting a parent and its descendants together is fine (no double-counting).
  - **Mapping:** pick a **Top level** and **Deepest level** in the preview. Top rems get the Top level, each level deeper adds one up to the Deepest level; rems deeper than the range **keep their current level** (left unchanged).
  - **Preview & undo:** opens a Before | After popup with live Top/Deepest dropdowns and `old → new` badges; after Apply a sidebar **Heading Levels Applied** banner offers undo (own snapshot slot, separate from the restructure banner).
  - Quick code is `htoc`, not `toc` (RemNote's built-in Table-of-Contents reference owns `toc`).

  📖 See [Utilities → Apply Heading Levels by Hierarchy](Utilities-Outline-and-Headings.md#apply-heading-levels-by-hierarchy-table-of-contents).

- **Demote Heading Level (one level deeper)** — `quick: hdmt`
  Shifts the **selected subtree's** existing headings one level deeper (`H2 → H3`). RemNote's outline selection reports only the top-level rems, so this walks the whole selected subtree (like the ToC command) and shifts every heading within it; non-heading rems are left untouched. Clamped at `H6`. Opens the same Before | After preview as the ToC command and is undoable via the same banner.

- **Promote Heading Level (one level shallower)** — `quick: hpmt`
  Mirror of Demote: shifts the selected rems' headings one level shallower (`H2 → H1`), clamped at `H1`.

- **Revert Last Heading Level Change** — `quick: rlh`
  Reverts the most recent heading-level change (ToC or promote/demote) in this session, restoring each rem's prior level (including back to a plain paragraph). Same effect as the **Undo Heading Changes** button on the sidebar banner. Single-slot, session-scoped.

- **Find Rem (insert reference / open in pane)** (`Opt+Shift+F` / `Alt+Shift+F`) — `quick: fir`
  Opens a floating picker that finds Rems **RemNote's `[[` reference search can't surface** — Rems whose name is made entirely of high-frequency words (e.g. `Navegação Interior`) get out-ranked off RemNote's per-token candidate list, so typing the name never returns them. The picker searches each word separately, unions the results, keeps Rems containing all words, and floats exact-name matches to the top.

  - **Enter / click** inserts a reference at the cursor; **Ctrl/Cmd+Enter** (or Ctrl/Cmd+click) inserts it as a **pin** (link chip without text — one keystroke vs. RemNote's right-click → Edit Alias → clear-text trick); **Opt/Alt+Enter** (or Opt/Alt+click) inserts the Rem's **text then a pin** ("Text with Pin" — preserves formatting/images, brings a card's back text after a practice-direction arrow, and marks the source's clozes rather than re-clozing them); **Shift+Enter / Shift+click** opens the Rem in a new pane (to reach "invisible" Rems).
  - **Alias-aware:** also matches a Rem by its **aliases** (`ALIAS` badge); picking one inserts a reference to the owning Rem that renders the alias text.
  - **Cloze-aware:** inserting inside a cloze keeps the reference inside it instead of breaking it.
  - **Accent-insensitive** (`navegacao interior` → `Navegação Interior`); **selection-aware** (selected text seeds the search and is replaced by the reference on insert).

  📖 See [Utilities → Find Rem — Reference or Open](Utilities-Finding-and-Navigating.md#find-rem-reference-or-open).

- **Search & Browse** — `quick: sb`
  Opens a table of everything a [Search Engine](Search-Engine.md) query finds, like Anki's Browser: Rems or cards, sortable columns (priority, due date, interval, reps, lapses, FSRS stability, difficulty and retrievability…), searches written in plain language by **✨ AI**, bulk card priority, switching cards back on, copying ids, saved searches and a practice document per saved search. It floats over the editor and collapses to a bar at the bottom right when you open a Rem; running `sb` again brings it back where you left it. **Desktop app on a Mac only**, with the AI helper running.

  📖 See [Search Engine → Search & Browse](Search-Engine.md#browse).

- **Open Hovered Source in Popup** (`Opt+O` / `Alt+O`)
  Opens the **PDF or web article behind a hovered reference pin in a centered modal popup — without leaving the queue.** Clicking a pin directly navigates away and tears down the queue (losing your position and rating ability); this command shows the source on top of the queue instead. **Hover** the pin, then press the shortcut.

  - **Source-only:** acts on PDF/HTML **highlights** (auto-scrolls to the highlight), **PDF source docs**, and **HTML sources**. A plain Rem with no PDF/HTML source does nothing (just a toast) — default behavior is untouched.
  - **Why hover, not right-click:** RemNote exposes a *hover* event for references but **no right-click event**, and the navigating left-click can't be intercepted — so the queue-safe path is hover-to-identify + a shortcut you own.
  - **Scroll to Highlight:** the header has a **🔖 Scroll to Highlight** button to re-center on the highlight after scrolling around.

  📖 See [Utilities → Open Source in Popup](Utilities-Finding-and-Navigating.md#open-source-in-popup).

- **Open Hovered Source in Floating Window** (`Opt+Shift+O` / `Alt+Shift+O`)
  Same source viewer as above, but opened as a **non-blocking floating window on the right (40% width)** instead of a centered modal — so the **card/editor stays visible beside it** for peeking back and forth without close/reopen. **Hover** the pin, then press the shortcut.

  - **Stays open while you use the PDF:** highlighting, selecting, or clicking highlights in the reader does **not** dismiss it (outside-click-to-close is disabled).
  - **Auto-closes on card advance**, so a previous card's source never lingers over the next.
  - **Esc closes it without closing the queue:** the float "steals" the Esc key while open. (Inside the PDF iframe, use `✕`.)
  - Same source-detection and 🔖 Scroll to Highlight behavior as the modal variant.

  📖 See [Utilities → Open Source in Popup](Utilities-Finding-and-Navigating.md#open-source-in-popup).

- **Send Pane to Another Window**
  Opens the focused pane's document in another RemNote window (press `⌘⇧N` / `Ctrl+Shift+N` if none is open), then closes that pane here. Also in the document's [Menu Hub](Plugin-Widgets-Reference.md#menu-hub). Desktop app only.

  📖 See [Utilities → Send to another window](Utilities-Finding-and-Navigating.md#send-to-another-window).

- **Follow the Queue's Sources in This Window**
  Makes this window show the sources pinned on the cards you practice in another window, up to 4 at a time. Run it again, or press **Stop** on its bar, to stop. Desktop app only.

  📖 See [Utilities → Follow the queue](Utilities-Finding-and-Navigating.md#follow-the-queue).

- **Incremental Rems by Website** — `quick: irw`
  Lists your Incremental and Dismissed Rems grouped by the website of their source, starting at the website of the focused Rem when it has one.

  📖 See [Utilities → Incremental Rems by Website](Utilities-Finding-and-Navigating.md#incremental-rems-by-website).

- **Jump to Rem by ID**
  Utility to navigate quickly based on raw IDs.

- **Delete Empty Extra Card Detail Rems** — `quick: decd`
  Finds Rems tagged **Extra Card Detail** that hold **nothing at all** and deletes them after you confirm the count. Two scopes, as above: the focused Rem (or open document), or the whole knowledge base.

  - **Scan first, delete second:** the scan writes nothing. It reports the full funnel (Rems walked → blank → blank *and* ECD → deletable), how many it kept and **why**, and a sample of what will go listed by the Rem each blank sits under. Only then is the delete button offered — and `Enter` deliberately does not trigger it.
  - **A high bar for "empty":** must be a **plain Rem** — not a **portal** (which has no text of its own but displays other Rems), Concept, Descriptor, slot or property — with no text or back text (an image, Rem reference, LaTeX, audio or annotation counts as content; cosmetic formatting on nothing does not), **no children**, nothing displayed portal-style, no tag or powerup beyond Extra Card Detail, nothing referencing it, no cards, no source, no alias. Anything failing a check is kept and counted with its reason.
  - **Backed up first:** a JSON manifest of every Rem id and the Rem it sits under is saved to the device and offered as a file download **before** anything is deleted; if it cannot be written, the run stops. Every id is also logged to the developer console.
  - **Cost:** the scan is quick even whole-KB (reading every Rem takes seconds, and only blank Rems are questioned further); deleting is ~0.1s per Rem because RemNote applies deletions one at a time. The review screen estimates it before you commit.

  **Use Case:** after an **Anki import**. Anki's *Extra* field is HTML, so every paragraph break becomes its own child Rem — and the empty ones appear as **Unnamed** items in the queue. RemNote's search cannot find them, because search indexes text and these have none.

  ![Two empty Extra Card Detail Rems, boxed in red, between real ECD content under a flashcard](assets/empty-ecd-rems.png){ width="800" }

  📖 See [Utilities → Delete Empty Extra Card Detail Rems](Utilities-Cleaning-Up.md#delete-empty-extra-card-detail-rems).

- **Audit Card Enablement (tagged / referencing / descendants)**
  Takes one anchor Rem, asks every Rem in its orbit whether it actually generates flashcards, and switches the broken ones back on in bulk.

  - **Four combinable scopes:** Rems **tagged with** the anchor, Rems **referencing** it, its **descendants**, and *expand each match* to add every match's own subtree — the one that reaches an imported deck, where the tag sits on the container and the cards belong to its children.
  - **One verdict per Rem,** as clickable filter chips: `dir=none`, `practice off`, `table`, `ancestor off`, `paused deck`, `clozes off`, `some clozes off`, `not surfaced`, `no material`, `OK`. Each row shows the cards currently **surfaced** and the card **records** that exist, which is what separates a Rem whose cards were switched off from one that never had any.
  - **Two bulk fixes:** set the **flashcard direction** (`forward` by default, or `both` / `backward` / `none`), and switch **Enable Cards** on or off. Rows a switch cannot fix — a disabling ancestor, a paused deck, a switched-off cloze — are labelled as such rather than offered a button that would change the flag and nothing else.
  - **Undoable:** every Rem's prior flag and direction is captured before the first write, downloaded as JSON, and restorable from the panel.
  - **Optional card priority** on whatever the run enables, so the new cards enter the queue where you chose.

  **Use Case:** after an **Anki import** that lands hundreds of Rems at `direction=none`. They read as ordinary flashcards and are never scheduled — and because they own **no card records at all**, no card-driven tool can see them and RemNote's search cannot express the question.

  📖 See [Utilities → Card Enablement Audit](Utilities-Cleaning-Up.md#card-enablement-audit).

## System & Maintenance Commands

- **Show Incremental RemNote Panel**
  Brings back the [Incremental RemNote panel](Getting-Started.md#the-incremental-plugin-panel) in the sidebar after you have closed it with its **✕**. The **✕** only lasts the session — the panel returns on its own next time you open RemNote — so this is for getting it back sooner.

- **Incremental RemNote: Settings** (`is`)
  Opens the plugin's own settings popup — every setting the plugin owns, grouped by area, with the ones that do not currently apply hidden and a **?** beside each entry linking to the section of this manual that explains it. See [Plugin Settings Reference](Plugin-Settings-Reference.md#where-the-settings-are) for what lives here and what stays in RemNote's own panel.

- **Import RemNote Scheduler Data**
  Imports a file created by `scripts/export_scheduler_cards.py`. It can fill **FSRS Global Weights** and **Requested Retention** for this knowledge base from your Global Default Scheduler, and it stores the list of cards on other schedulers. That list labels those cards and adds an **Exclude other schedulers** checkbox to Card Analytics and FSRS Calibration. The popup shows what would change and warns you if your Global Default Scheduler isn't FSRS-6. It also shows the current list and can remove it. See [Import your scheduler data](Reviewing-Items-in-the-Queue.md#import-scheduler-data).

- **Import Incremental Rems with History**
  Bulk-imports Incremental Rems from a **JSON payload** — including each rem's **full repetition history**, priority and next-repetition date. Built for migrating an external study log (e.g. a spreadsheet with years of study sessions) into the plugin's native history format.

  - **Input:** a version-1 JSON file following the format documented below. What matters is the JSON contract — how you produce the file is up to you. The repository ships `scripts/convert_study_log.py` **only as a sample** (an Excel → JSON converter tailored to one specific spreadsheet layout, with source-specific adjustments hardcoded); use it as a starting point, not as the reference.
  - **Structure created:** a root document (name configurable in the popup) → one document per book → one child rem per chapter. A book with a top-level `history` becomes Incremental itself; chapters are always Incremental.
  - **History entries** carry date, review time (`reviewTimeSeconds`, feeding the total-time-spent stats), interval, and free-form notes — displayed in the Repetition History popup like natively-recorded reps. A `madeIncremental` marker is appended **after** the imported reps, so the scheduler restarts interval counting at the import (counting hundreds of historical reps would explode the classic exponential scheduler's next interval).
  - **Preview before import:** the popup validates the payload and shows books/rems/entries counts plus a warning list of histories **over 50 KB** (worth verifying for sync after import).
  - **Resume-safe:** rems already created (matched by text under the same parent) that already carry the Incremental powerup are skipped, so an interrupted import can simply be re-run with the same file. Large imports can take a few minutes; keep the popup open.

  <a id="import-json-format-version-1"></a>

  #### Import JSON format (version 1)

  ```jsonc
  {
    "version": 1,            // required — must be exactly 1
    "defaultPriority": 90,   // optional, 0–100 (default 90) — priority given to every imported rem
    "nextRepDays": 10,       // optional, ≥ 0 (default 10) — next repetition = import day + N days
    "books": [               // required, at least one
      {
        "item": "2.01",                     // required — identifier (not displayed; used for bookkeeping)
        "title": "2.01 - Arte Naval",       // required — text of the book document
        "history": [ /* entries */ ],       // optional or null — if present, the book rem itself becomes Incremental with this history
        "chapters": [                       // required (may be empty)
          {
            "chapter": "1",                 // required — raw grouping key (not displayed)
            "title": "Chapter 1",           // required — text of the chapter rem
            "history": [ /* entries */ ]    // required, at least one entry
          }
        ]
      }
    ]
  }
  ```

  Each **history entry** follows the plugin's `IncrementalRep` interface. Fields used by an import:

  | Field | Required | Meaning |
  |---|---|---|
  | `date` | ✅ | Timestamp in **milliseconds** of when the session/review happened |
  | `scheduled` | ✅ | Scheduled timestamp (ms) — for external logs, usually the same as `date` |
  | `eventType` | recommended | Use `"rep"` for imported sessions (omitted also counts as a rep) |
  | `reviewTimeSeconds` | optional | Session duration in **seconds** — feeds the total-time-spent stats |
  | `interval` | optional | Interval in days set at this rep (for external logs: days until the next session) |
  | `notes` | optional | Free-form note shown in the Repetition History views for this entry |

  Entries must be sorted by `date` ascending. Do **not** include a `madeIncremental` marker — the importer appends one automatically (stamped with the next-rep date). Unknown fields are ignored; keep the payload minimal.

- **Update all inherited Card Priorities** — `quick: ucp`
  Crucial maintenance task. Recursively processes every flashcard and tagged Rem in your knowledge base, pre-computing and propagating `cardPriority` tags so that the queue loads instantly on startup.

  If it finds `inherited` priorities that have **lost their anchor** (no ancestor holds a manual or incremental card priority or is an Incremental Rem anymore), it asks once what to do with all of them: **OK** resets them to the default value with source `default`, **Cancel** leaves them as they are. See [Inherited priorities that lost their anchor](Priorities-for-Flashcards.md#orphaned-inherited).

  After the update completes, if any **"Rem not found"** errors were detected, the command automatically offers to **remove orphan cards** — flashcards whose parent Rem has since been deleted. The cleanup flow:

  - Shows a summary of all orphan cards found (count + affected Rem IDs)
  - **Offers to preserve cards with review history.** Orphan cards are split by whether they carry a `repetitionHistory` (past reviews and time-spent records, which still feed some RemNote statistics even after the parent Rem is gone). When any orphan has history, you choose:
  - **Delete only cards without history** — keep the reviewed ones so their stats remain retrievable, or
  - **Delete all** — remove everything, including reviewed cards (a second confirmation warns that their review/time-spent records will be lost).

    If no orphan has any history, this prompt is skipped and all are removed.

  - **Every dialog states what would be lost:** the number of reviews and the total time spent — for the whole batch in the overview, and per Rem (and per card, when one Rem has several) in the detail pages. Cards with nothing recorded read `no review history`. Time is summed from each rep's `responseTime`, capped at your **Flashcard Response Time Limit** setting so one walked-away review can't inflate the figure — the same convention the [Study Dashboard](Study-Dashboard.md) uses.
  - Presents the list in pages of **12 Rems at a time** so the dialog always fits on screen
  - Double-checks each candidate live before removal (transient errors are skipped)
  - Removes the chosen set in batches of 25 with progress toasts; the final summary reports how many were removed and how many were **preserved**, each with its review count and time spent (the removed figures count only the cards that were actually deleted, so a partial failure doesn't overstate the loss)
  - You can cancel at any page without affecting already-confirmed removals

  Orphan cards are also flagged at **startup**: when the Card Priority cache finishes its background pass, any Rem whose cards exist but whose Rem cannot be found is counted and surfaced via a toast suggesting you run this command — **nothing is deleted automatically at startup**, since a Rem can transiently appear missing before sync finishes hydrating.

  📖 See [Troubleshooting](Troubleshooting.md) for more details.

- **Refresh Card Priority Cache**
  Forces a manual recalculation of the queue caching system.

- **Refresh IncRem Cache**
  Re-reads every Incremental Rem from the database, ignoring the copy saved for fast startup, and rebuilds both. 📖 [How the IncRem cache is loaded](IncRem-Scheduler.md#increm-startup-cache)

- **Preserve history & remove** — `quick: phr`
  Deletes a rem's content the way native delete does (the rem **and its whole subtree**), but first **rescues all repetition history** in that subtree so your study stats survive. Normally, deleting a flashcard / Incremental / Dismissed rem discards its reviews and time-spent — and the [Study Dashboard](Study-Dashboard.md) total silently drops. This command prevents that.

  Works both in the **editor** (on the focused rem) and in the **queue** (on the rem/card currently under review). It will:

  - **Consolidate every review in the subtree** — flashcard `repetitionHistory`, Incremental powerup history, and Dismissed powerup history — onto the rem's own **Dismissed** powerup, chronologically. Flashcard reviews are converted to history entries (review time preserved and capped like the Dashboard's flashcard limit; the grade is kept). Reviews with no response time are skipped.
  - **Delete the descendants and remove the flashcards**, then **scrub the rem's content** to a `🪦 Preserved history — content removed` tombstone and hide it from the editor and queue (via the always-on `Preserved History` powerup) so the stale text stops polluting your documents and search.
  - **Clean up the tombstone's tags:** its **Incremental** and **CardPriority** powerups are removed (it holds no cards and is no longer an inheritance anchor), leaving just **Dismissed** + **Preserved History**.
  - If **no history** is found to preserve, it just fully deletes the rem and its subtree (like `Cmd+Opt+Shift+Backspace`).

  A confirmation summarises the impact first, **led by the name of the rem** (so you can be sure of the target — important in the queue, where a previewer or sidebar widget can hold a different rem than the one under review): descendants to be deleted, flashcards to be removed, reviews/study-time to be preserved, and **how many references from outside the subtree will break**. The action **cannot be undone**. In the queue, the current card is advanced past before deletion so the queue never tries to render a rem you just removed.

  > [!NOTE]
  > Preserved flashcard reviews (`importedRep`) **count toward the Study Dashboard's time and rep totals** but are **ignored by the scheduler** — they never influence the rem's next-interval calculations, even if it's later re-incrementalized. In the repetition-history views they show a 🃏 marker with the source card's name and grade. For **cloze** cards, the preserved name wraps the clozed span in `{{…}}` (e.g. `flashcard {{inside}} that rem`) so multiple clozes from the same rem stay distinguishable.

- **Migrate Card Priorities to Hidden Slot…** { #migrate-card-priority-hidden-slot }
  Moves every card priority out of the **visible** `Priority` slot into a hidden one, and deletes the `Priority — 31` rows it leaves behind. Those rows are what make RemNote render a flashcard's priority *in place of* a table cell's own content, in simple and advanced tables alike.

  Every priority is backed up first — to your device and to a JSON file — and the run **refuses to start if no backup could be written**. Each value is read back from the hidden slot before its old row is deleted, so a Rem whose write failed keeps its row and its value; re-running the command retries exactly those. Nothing else changes: numbers, sources, inheritance, the Card Shield, percentiles and badges are untouched.

  The plugin also offers this automatically on startup while any visible rows remain. Afterwards, priorities can no longer be typed straight into the outline — use the Priority widget, Quick Priority or the batch tools.

  📖 See [Where a priority is stored](Priorities-for-Flashcards.md#hidden-slot).

- **Undo Card Priority Hidden-Slot Migration…**
  Restores every priority from the backup the migration took, which puts the visible `Priority` rows back — and with them the table-rendering problem. Reads the copy stored on this device; if that is gone, restore the downloaded JSON from the Debug popup instead.

  **Two steps once the old slot has been retired.** A slot the plugin no longer registers cannot be written, so the first run only un-retires it and asks you to reload; the second actually restores the values. Priorities stay readable in the hidden slot in between.

- **Remove CardPriority Tags…** { #remove-cardpriority-tags }
  Strips the `cardPriority` powerup and its slots from **the knowledge base you currently have open** — named in every dialog, and the only one touched. It asks which tags to remove first:

  - **OK — inherited & default only (recommended).** Removes just the tags the plugin wrote by itself. `manual` priorities, the `incremental` anchors left by dismissed Incremental Rems, tags whose source is unreadable, and your shield history are all kept. **Reversible:** those priorities are computed from your document tree, so *Update all inherited Card Priorities* rebuilds them exactly. This is the option to use after turning [Enable Flashcard Prioritisation](Priorities-for-Flashcards.md#switching-it-off) off.
  - **Cancel — remove everything.** Wipes every `cardPriority` tag, **including the priorities you set by hand**, and clears this KB's [Priority Shield](Prioritization-&-Sorting.md#priority-shield) history (a dated backup of the history is saved first; the tags are not backed up). It cannot be undone, so it takes you through three further confirmations — and when manual priorities are at stake, the last-but-one offers to switch to the reversible scope instead.

  Both scopes report what they found before touching anything: how many tags are inherited/default, how many are manual/incremental, and how many carry no recognisable source.

- **Refresh Priority Badges (Tables and PDF Highlights)**
  Recomputes the band tags behind both the [table-cell badges](Prioritization-&-Sorting.md#priorities-in-tables) and the [PDF highlight badges](Prioritization-&-Sorting.md#priorities-on-pdf-highlights). Bands are kept current by every priority write, so this is for the **first run after enabling the feature** and for repairing drift.

  Runs in two phases, reported separately in the developer console:

  1. **Table badges** — walks every IncRem and every Rem with a card priority. Only Rems that can appear as a table row (tagged with a non-powerup tag that defines slots) are banded. Links are harvested along the way for phase 2.
  2. **Highlight badges** — takes each highlight and pulls from every Rem referencing it, averaging where several link to one highlight and falling back to dismissed Rems only when nothing live does.

  The summary distinguishes badges *updated* from those *already correct* and those that *resolved to no priority*, so a `0 updated` run is unambiguous.

- **Remove All Priority Band Tags**
  Strips every `PriorityBand0-9` tag. **Destroys no data** — unlike *Remove All CardPriority Tags*, bands are a derived mirror of priorities that still live in the Incremental and CardPriority slots, so *Refresh Priority Badges (Tables)* rebuilds them exactly. Useful for shedding bands applied before the eligibility filter existed, or to fully disable the feature's footprint.

- **Sanitize Rogue CardPriority Tags**
  Scans the whole knowledge base and removes "rogue" `cardPriority` tags — the powerup sitting on rems that own **no flashcards** with an `inherited`/`default` source (cascade artifacts on tag slots, property values, list items, etc.). Legitimate inheritance anchors (`manual`/`incremental` source, no cards) are preserved and never offered for deletion. Removals are confirmed in batches. 📖 See [Troubleshooting](Troubleshooting.md).

- **Cancel No Inc Rem Timer**
  Stops system checks when queues are temporarily empty.

- **Debug Incremental RemNote**
  Opens the Debug Widget popup for the focused Rem (now on **any** Rem, not just IncRem/CardPriority/Dismissed ones), or, from a document's [Menu Hub](Plugin-Widgets-Reference.md#menu-hub) → **Debug**, for that document when no Rem in it can be focused (a PDF, say) and outputs specialized state logs to your developer console to diagnose edge cases. The Debug Widget includes the **[Search / Linkage Diagnostics](Troubleshooting.md#search-linkage-diagnostics-debug-widget)** section for investigating why a Rem is invisible in reference search, and **[Repoint references](Utilities-Cleaning-Up.md#repair-broken-references)** for repairing references that show "Loading".

- **Toggle Priority Band Colour Logging**
  Prints the band → percentile → colour mapping each priority badge stylesheet is built from, to your developer console. Off by default; the setting is per device and survives a reload, so the mapping can be inspected on the next start. Use it if a badge's colour looks out of step with the **[Priority Editor](Prioritization-&-Sorting.md#priority-editor-widget)** for the same Rem.

- **Debug: Clear Flashcard History**
  Clears the Flashcard History sidebar's entries **for the knowledge base you are currently in** — since v1.0.37 each KB keeps its own list. Use this if you encounter sync errors with the flashcard history data (e.g., after a corrupted sync). A confirmation toast is shown on completion. See [How the history lists are stored](History-Queue-Dashboard-and-Mastery-Drill.md#how-the-history-lists-are-stored).