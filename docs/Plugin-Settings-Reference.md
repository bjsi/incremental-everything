# Plugin Settings Reference

This page documents every configurable setting in the **Incremental RemNote** plugin.

Every setting lives in **one place**: the plugin's own settings popup.

## Where the settings are { #where-the-settings-are }

Open the popup with the command **`Incremental RemNote: Settings`** (quick code `is`). It groups the settings by area, hides the ones that do not apply — the Mastery Drill's parameters stay out of sight until you switch the drill on — and links each entry to the section of this manual that explains it.

![The Incremental RemNote settings popup, open on the Scheduling group](assets/settings-popup-scheduler.png){ width="900" }

*Above: the Scheduling group. The **?** opens this manual at the matching section; **Reset** appears on anything changed from its default, next to a **modified** badge.*

**RemNote's own plugin settings panel is empty for this plugin.** Up to v1.0.44, five of them stayed behind there — *Enable Flashcard Prioritisation*, *Performance Mode*, the two *Always Use Light Mode* switches and *Enable Hide-in-Queue Powerups and Commands* — on the theory that RemNote's panel is where you would look first if the plugin ever felt heavy. It never was: there was no performance problem to chase, and the split only gave you a second place to look. Since **v1.0.45** they are in the popup with everything else, and editable there.

!!! note "Upgrading from an earlier version"
    Your existing settings are carried over automatically the first time you load a version that moves them — nothing to re-enter, and nothing you have changed in the popup is overwritten. A setting appears in **Settings → Plugins → Incremental RemNote** for the single session in which it is being read across, carrying a note that says so, and is gone after the next reload. Editing it there in the meantime has no effect.

---

## Flashcard Prioritisation { #flashcard-prioritisation }

*In the IE Settings popup.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Enable Flashcard Prioritisation** | Boolean | `false` | Master switch for per-flashcard priorities. Off by default. See [Priorities for Flashcards](Priorities-for-Flashcards.md#the-opt-in) for what it turns on, what keeps working without it, and why it is opt-in. Requires a reload. |

---

## Performance

*In the IE Settings popup.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **[Performance Mode](Full-Mode-x-Light-Mode.md)** | Dropdown | `Light` | Choose between *Full* (all features, high resource use — best on Desktop App) and *Light* (faster, no relative priority/shield). The background pretagging and caching pass this used to start now also requires *Enable Flashcard Prioritisation*; with that off, Full mode no longer tags anything across your knowledge base. |
| **Always Use Light Mode on Mobile** | Boolean | `true` | Auto-switches to Light mode on iOS/Android to prevent crashes and improve performance. |
| **Always Use Light Mode on Web Browser** | Boolean | `true` | Auto-switches to Light mode on web browsers where Full mode can be slow or unstable. |
| **[Super Light Mode on Phones](Full-Mode-x-Light-Mode.md#super-light-mode)** | Boolean | `false` | On a phone: no cache of any kind, no work when a queue opens or closes, and no Incremental Rems in the queue, which is then for flashcards only. The editor works as before and priorities show as absolute values. For a large knowledge base whose phone app restarts in the queue. Needs a reload. Tablets and computers are not affected. |
| **[Super Light Mode on This Device](Full-Mode-x-Light-Mode.md#super-light-mode)** | Dropdown | `Auto (phones only)` | Stored on the device, not synced. *Always* uses the mode here whatever the device (to try it on a computer); *Never* keeps this device out of it. Shows whether the mode is on now and what a reload would change. Needs a reload. |

---

## Scheduling

*In the IE Settings popup.*

![The Scheduling group of the settings popup: Initial Interval and its four per-type settings, Default Scheduler, Multiplier, the two Saturating Curve settings and the four per-type schedulers](assets/settings-popup-all-scheduling-options.png){ width="600" }

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Initial Interval** | Number | `1` | Number of days until the first repetition of a new Incremental Rem, whichever scheduler it uses. On the **Multiplier** scheduler it is also the interval the following ones grow from (10 with a multiplier of 1.5 gives 10, 15, 23…); the Saturating Curve ignores it after the first repetition. The per-type settings below prevail over it. |
| **Initial Interval for Documents / Videos / Highlights and Video Extracts / Regular Rems** | Text | *(empty)* | Four settings giving a kind of Incremental Rem its own Initial Interval, in days. Leave one empty to use the general Initial Interval; `0` means due today. The types are the same as for the per-type schedulers — see [Per-type defaults](IncRem-Scheduler.md#per-type-defaults). |
| **Default Scheduler** | Multiplier / Saturating Curve | `Multiplier` | How Next calculates the following interval when neither the Rem nor its type says otherwise. **Multiplier**: the interval the item is on × its multiplier, so an interval you choose in Reschedule is carried forward. **Saturating Curve**: intervals depend only on the number of reviews. Formerly *Use Beta Scheduler*. See [IncRem Scheduler](IncRem-Scheduler.md#two-schedulers). |
| **Multiplier** | Number | `1.5` | Multiplier scheduler: `next interval = ⌈current interval × multiplier⌉`. This is the value suggested for every Incremental Rem; a different one can be set per Rem in the Reschedule and Priority & Interval popups. `1` keeps the interval constant. See [Multiplier scheduler](IncRem-Scheduler.md#multiplier-scheduler). |
| **First Review Interval (Saturating Curve)** | Number | `5` | Saturating Curve: interval in days assigned after completing the first review. Different from *Initial Interval* above, which controls when a new IncRem first appears in the queue. |
| **Max Interval (Saturating Curve)** | Number | `30` | Saturating Curve: upper bound in days the interval gradually approaches. The interval will never exceed this value. |
| **Ignore Same-Day Reviews in Scheduling** | Toggle | On | A review on the same day as an earlier one, before the item is due again (an Editor Review, a Companion session, a second look), keeps the next review date and counts once. Its time is still recorded. See [Same-day reviews](IncRem-Scheduler.md#same-day-reviews). |
| **Scheduler for Documents (PDF / web page)** | Dropdown | `Use the Default Scheduler` | Scheduler for Incremental Rems that open a whole PDF or web page. Prevails over the Default Scheduler. See [Per-type defaults](IncRem-Scheduler.md#per-type-defaults). |
| **Scheduler for Videos** | Dropdown | `Use the Default Scheduler` | Scheduler for Incremental Rems that open a whole video. |
| **Scheduler for Highlights and Video Extracts** | Dropdown | `Use the Default Scheduler` | Scheduler for highlights that are themselves Incremental Rems (the toolbar toggle) and for video extracts. A Rem made with the toolbar's **Create Incremental Rem** button is a regular Rem and follows the next setting instead. |
| **Scheduler for Regular Rems** | Dropdown | `Use the Default Scheduler` | Scheduler for every other Incremental Rem — a paragraph, a sentence, a note — including Rems made from a highlight with **Create Incremental Rem**. |

---

## Priority

*In the IE Settings popup.*

| Setting | Type | Default | Range | Description |
|---------|------|---------|-------|-------------|
| **Default IncRem Priority** | Number | `50` | 0–100 | Priority assigned to new Incremental Rems. Lower = more important. |
| **Default Card Priority** | Number | `50` | 0–100 | Priority assigned to flashcards without inherited priority. Lower = more important. |
| **Priority Step Size** | Number | `5` | 1–50 | What "one step" of priority means throughout the plugin. It is the amount the priority number changes with the [Quick Increase/Decrease Priority](Plugin-Commands-Reference.md#prioritization-commands) shortcuts (`Ctrl+Opt+Up/Down`), **and** the amount each new cloze's number is raised above the previous one by [Auto-Priority Graduation](IR-Flow--Reading-Extracting-and-Clozing.md#auto-priority-graduation). |
| **Priority Widget in Editor** | Dropdown | `Show for IncRem and Cards` | — | Controls when the priority widget appears in the right-hand margin of the editor. Options: *Show for IncRem and Cards*, *Show only for IncRem*, or *Disable*. |

---

## Queue Display

*In the IE Settings popup, under **Queue Display**.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Collapse Queue Top Bar (IncRem only)** | Boolean | `false` | Frees vertical space during Incremental Rem review by collapsing the queue top bar to a thin strip; hover it to reveal the full bar. Regular flashcard turns are unaffected. |
| **Display Priority Shield in Queue** | Boolean | `true` | Shows a real-time count of your highest-priority due items in the queue. Shows the Priority Shield (IncRems + cards) below the Answer Buttons for IncRems, and one shield in the card priority widget for flashcards. 📖 [Priority Shield](Prioritization-&-Sorting.md#priority-shield). |
| **Shield Shown on Flashcards** | Dropdown | Card Shield | Which shield the flashcard bar opens with: **Card Shield** (flashcards only) or **Priority Shield** (IncRems + cards). Clicking the shield in the bar switches it until the queue is closed. 📖 [Switching shields on flashcards](Prioritization-&-Sorting.md#flashcard-bar-shield). |
| **Display Weighted Priority Shield in Queue** | Boolean | `true` | Shows what fraction of your total priority-weighted workload has been processed. High-priority items carry exponentially more weight (~10× at the top vs bottom), so processing them gives a bigger boost. Always increases as you review items. 📖 [Weighted Shield](Prioritization-&-Sorting.md#weighted-shield). |
| **Hold Back Spoiler IncRems** | Boolean | `true` | Holds an Incremental Rem back while a flashcard it would give away is still due — either a card on the Rem itself, or a cloze extracted from it with `Alt+Z` and filed directly underneath it — so reading the extract cannot hand you the answer before you grade the card. Released as soon as those cards are graded, and released anyway once nothing else is due. Normal queue only — *Practice All* and *In Order* are unaffected. 📖 [Spoiler Protection](Reviewing-Items-in-the-Queue.md#spoiler-protection). |
| **Statistics Plugin Button in the Queue** | Dropdown | Shown | The [Statistics plugin](https://github.com/Justtolook/RemNote-Statistics-Plugin), if you use it, adds a button to the queue. On a phone it takes a whole row at the top of the card. **Hidden on phones** or **Hidden everywhere** removes it; its *Open Statistics* command still works. Takes effect after a reload. |
| **Display Priority in Queue Toolbar** | Boolean | `true` | Shows the priority badge of the current flashcard or IncRem at the top right of the queue — in the top bar (Compact) or among the queue's buttons at the top right (Beautiful). Not shown on a phone in the Beautiful queue, nor for Incremental Rems on a phone. 📖 [Queue Toolbar Priority](Plugin-Widgets-Reference.md#12-queue-toolbar-priority). |
| **Use Isolated Card View in Queue for** | Dropdown | `Highlights (PDF/HTML)` | Chooses which incremental items use the [Isolated Card Viewer](Plugin-Widgets-Reference.md) as their default view in the queue. Options: *Highlights (PDF/HTML)*, *Regular Rems*, *Both*, *None*. Highlights that do **not** use the isolated card view are shown inside the PDF/HTML reader; regular Rems that do **not** use it are shown in the full document context. The toggle button in the queue is **always** available regardless of this setting — it determines only the *initial* view for each item. |
| **Auto-focus Queue Dashboard** | Boolean | `false` | Opens the **Practiced Queues** dashboard in the Right Sidebar automatically every time you enter a queue, **and restores it after you press Next or Dismiss on an Incremental Rem** (returning you to the live session metrics once the sidebar was used for editing a Rem, or after RemNote auto-focused its own Summary pane for a PDF/HTML). Useful if you always want the live session metrics visible without opening the sidebar manually. Does not apply to mobile, where it would be annoying and counterproductive, nor to the popup Mastery Drill (the regular-queue drill does open it). 📖 [Practiced Queues History & Live Dashboard](History-Queue-Dashboard-and-Mastery-Drill.md#practiced-queues-history-live-dashboard). |
| **Scissors on Multiple-Choice Cards** | Boolean | `true` | Shows a ✂ beside each option of a native multiple-choice card in the queue. Click it to strike the option through and rule it out before answering; click again to restore it. Struck options are not saved and clear with the next card. Takes effect from the next card. 📖 [Scissors](Utilities-Multiple-Choice-Cards.md#scissors). |
| **True/False Answer Sheet on Multiple-Choice Cards** | Boolean | `true` | When a multiple-choice question lists statements numbered `I.`, `II.`, `III.` on their own lines, shows a column beside it with a box per statement. Click a box to mark it T, again for F, again to clear it. Marks are not saved and clear with the next card. Takes effect from the next card. 📖 [True/False answer sheet](Utilities-Multiple-Choice-Cards.md#answer-sheet). |

---

## Incremental Video { #incremental-video }

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| **Default Player for RemNote Videos** | Dropdown | `The plugin's player` | Which player a video added with RemNote's **Upload File › YouTube URL** opens in, in the queue: the plugin's (resume, speed, extracts that stop at their end, screenshots) or RemNote's (transcript, Highlight Moment, AI Tutor, Summary). The card's switch overrides it for that card. Videos saved with the Clipper always use the plugin's player. 📖 [Two players](Incremental-Video.md#two-players). |
| **Tidy Automatic Captions with Claude** | Boolean | `true` | When a transcript comes from YouTube's automatic captions, Claude adds punctuation, fixes words the recognition clearly got wrong and puts key terms in bold, through the local helper. The raw text is written first and replaced as it is tidied. 📖 [Transcripts](Incremental-Video.md#transcripts). |
| **Title Video Extracts with Claude** | Boolean | `true` | When a Video Extract gets its transcript, Claude adds a short title after its range, in the language of the video. An extract you have renamed is left as it is. 📖 [Titles from the transcript](Incremental-Video.md#extract-titles). |

## Priority Queue

*In the IE Settings popup, under **Priority Queue**.* How the [Priority Queue](Priority-Review-Document.md) document refreshes, and how long [cooling](Priority-Review-Document.md#cooling-spoiler-protection-across-sessions) keeps a spoiled Rem out of it.

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Refresh the Priority Queues at startup and after each session** | Boolean | `true` | When RemNote starts, once the caches are loaded, refreshes the full-KB [Priority Queue](Priority-Review-Document.md) (document queues wait for their own sessions); when you leave the queue after practising one, drains what you reviewed and tops that document back up to its fill target a couple of seconds later, so it is ready before the next Practice. Never runs while a queue is open, and not in Light Mode, where you refresh from the popup instead. 📖 [Refresh at startup and after every session](Priority-Review-Document.md#refresh-after-every-session). |
| **Cooling: share of the interval** | Number | `5` % | How long a Rem stays out of the Priority Queue after a card that gives its answer away was reviewed, as a share of the cooled card's own interval, rounded up to whole days — a 100-day card cools for 5 days. 📖 [How long](Priority-Review-Document.md#how-long). |
| **Cooling: minimum** | Number | `1` day | The shortest cooling window — what a brand-new card gets when its sibling was just reviewed. |
| **Cooling: maximum** | Number | `15` days | The longest cooling window, reached by cards with intervals of a year or more at the default share. |
| **Cooling: new cards** | Number | `1` day | How long a card you just created stays out of the Priority Queue (and, with **Cooling: where new cards cool**, RemNote's own queues) before its first review, counted from the card's own creation time — SuperMemo counts creating an item as its first repetition. `0` turns it off; at most 10 days. 📖 [What counts as a spoiler](Priority-Review-Document.md#what-counts-as-a-spoiler). |
| **Cooling in RemNote's queues** | Boolean | `All queues` | Where a card of a cooling Rem is skipped: *All queues* or *Learn New only*. **Learn New Cards** is always covered. *All queues* adds RemNote's spaced-repetition queues (a document, the daily queue), with a toast saying why. Practice All Flashcards (shuffled or in order), Card Clusters and Light Mode are left alone. Cards you just created are not skipped there unless the next setting is on. 📖 [Cooling in RemNote's own queues](Priority-Review-Document.md#cooling-in-remnotes-own-queues). |
| **Cooling: where new cards cool** | Boolean | `Priority Queue only` | Where a card you just created is held back for the days set in **Cooling: new cards**: *Priority Queue only* or *RemNote's queues too*. *RemNote's queues too* also skips it in the spaced-repetition queues (a document, the daily queue) — the queue of a document you wrote today then opens empty. Needs **Cooling in RemNote's queues** set to *All queues*; **Learn New Cards** is never affected. 📖 [Cooling in RemNote's own queues](Priority-Review-Document.md#cooling-in-remnotes-own-queues). |
| **Recognition First for new concepts** | Boolean | `Off` | A new bidirectional concept practises back → front only until you pass that card, then both directions. Card Clusters are left alone. Turning it off releases every held concept the next time you open a queue. 📖 [Recognition First](Priority-Review-Document.md#recognition-first). |
| **Recognition First: release after** | Number | `3` days | How long the back → front card's interval must be before front → back is released. `0` releases it on the first Good or Easy. Shown when **Recognition First for new concepts** is on. |

---

## Editor Indicators

*In the IE Settings popup. All of these require a RemNote reload after changing.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Green Left Border for IncRems** | Boolean | `true` | Adds a green left border to IncRems in the editor, making your "extracts" easy to spot. The border spans the Rem and its descendants; the document you are currently inside is marked on its title only. |
| **Enable Pin Reference Colour Rings** | Boolean | `false` | Rings reference **pins** by where they lead — blue for a Rem holding an image, yellow for a text highlight on a PDF page, purple for a text highlight in a web article or a PDF's Text Reader view, yellow and blue for a PDF area highlight. Needs [Tag Rems With Images](Utilities-Finding-and-Navigating.md#filter-a-document-by-images) to have been run for the image states. With this **off**, pins are left unmarked, including the priority-band border the highlight styling would otherwise draw on them. 📖 [Colour Coding Reference](Colour-Coding-Reference.md#reference-pin-rings) |
| **Mark Audio That Is Only Linked** | Boolean | `false` | Draws a dashed orange outline and a 🔗 on an audio player whose file lives on an outside server rather than in RemNote, so it would break if that server moved the file. [Store linked images & audio in RemNote](Utilities-Cleaning-Up.md#store-linked-images-audio) stores it, and the outline goes. Editor only; audio only. |
| **Mark Extra Card Detail Subtrees for Custom CSS** | Boolean | `false` | For your own Custom CSS: marks every Extra Card Detail Rem and the Rems under it in the editor with `--in-extra-card-detail: 1`, which CSS alone cannot reach. Changes nothing by itself; takes effect on the next navigation, no reload. 📖 [Quieter Extra Card Details](Colour-Coding-Reference.md#quieter-extra-card-details) |
| **Yellow Left Border for Dismissed Rems** | Boolean | `true` | Rems dismissed from Incremental learning (via the Dismiss button/command) display a yellow left border to indicate they have been already processed (and preserved history). The border spans the Rem and its descendants. |
| **Hide CardPriority Tag in Editor** | Boolean | `true` | Hides the `CardPriority` powerup tag in the editor to reduce visual clutter. Priority can still be set with `Alt+P`. |
| **Hide Dismissed Tag in Editor** | Boolean | `true` | Hides the `Dismissed` powerup tag in the editor to reduce clutter. |
| **Show Priority Badges in Table Cells** | Boolean | `true` | Draws a coloured band badge (e.g. `50s`) at the top-right of each table row's first cell — the one place the Priority Editor widget cannot render. Run **Refresh Priority Badges (Tables)** once to fill in existing Rems. Governs **tables only** — [PDF highlight badges](Prioritization-&-Sorting.md#priorities-on-pdf-highlights) are not affected by it. 📖 [Priorities in Tables](Prioritization-&-Sorting.md#priorities-in-tables). |

---

## FSRS

*In the IE Settings popup.*

!!! warning "Display and statistics only — these do not schedule anything"
    Nothing in this group can move a due date. Your scheduling is **RemNote's**, and is configured in **RemNote Settings → Schedulers**. These settings tell the plugin *what your scheduler is doing*, so that the numbers it shows you describe your real reviews — set them to **match** what you use there. Changing them here alone does not change your scheduling; it only makes the readouts wrong.

**FSRS Global Weights**, **Requested Retention** and **FSRS Comparison Weights** are saved for each knowledge base, and show a *this knowledge base* badge in the popup. You can [fill them with a script](Reviewing-Items-in-the-Queue.md#import-scheduler-data).

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Display FSRS DSR Stats (Flashcards)** | Boolean | `true` | Shows calculated FSRS Difficulty (D), Stability (S), and Retrievability (R) for flashcards in the [Card Info Bar](Plugin-Widgets-Reference.md#11-card-info-bar) widget. Requires FSRS v6 scheduler. 📖 [Card Stats & FSRS Integration](Reviewing-Items-in-the-Queue.md#card-stats-fsrs-integration). |
| **FSRS Global Weights** | String | *(empty)* | Comma-separated list of 21 FSRS v6 weights (w0–w20). Paste them from **RemNote Settings → Schedulers** so the plugin computes the same D/S/R your scheduler does. If left blank, the official FSRS v6.1.1 defaults are used. Editing them here does not retrain or change your scheduler. See [FSRS Configuration](Reviewing-Items-in-the-Queue.md#fsrs-configuration) for details. |
| **Requested Retention** | Number | `90` % | The recall probability your RemNote scheduler aims for at review time — copy the value from **RemNote Settings → Schedulers**; setting it here does not change what your scheduler asks for. Stability equals the scheduled interval only at the 90% default; off it, the plugin converts stability to the interval you will actually get and computes the **U-Factor** from that, showing the 90% figure alongside in parentheses. D, S and R are unaffected. 📖 [Requested Retention](Reviewing-Items-in-the-Queue.md#requested-retention). |
| **FSRS Comparison Weights** | String | *(empty)* | A second set of 19 or 21 weights you are considering, such as a fresh optimizer result. Forgetting curves draw it as faint magenta lines over the real ones, and Memory Analytics and FSRS Calibration gain a **Use comparison weights** checkbox. Nothing else uses it. Leave blank to hide the comparison. 📖 [Comparing two weight sets](Reviewing-Items-in-the-Queue.md#comparison-weights). |

---

## Mastery Drill

*In the IE Settings popup. The other settings appear only while the drill is enabled.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Enable Mastery Drill** | Boolean | `false` | Master switch for the [Mastery Drill](Mastery-Drill.md). Off by default: while it is on, the plugin watches every flashcard rating and keeps a list of the ones to drill, and registers the drill popup, its command and the sidebar notification. Leave it off if you do not use the workflow and none of that work happens. Flashcard and Practiced Queue history are unaffected either way. Requires a reload. *(Replaces the former "Skip Mastery Drill", whose value is inverted and carried over automatically.)* |
| **Old Items Threshold** | Number | `7` days | Number of days a card can stay ready to drill before it is flagged as stale; time spent cooling does not count. A warning appears in the widget and you can clear these items with a single click. |
| **Mastery Drill Minimum Delay** | Number | `180` min | Cooldown after a card is rated *Again* or *Hard* before it appears in the drill, so the initial repetition has time to consolidate. For *Again*, the wait is this or the relearning step the card's scheduler gave it, whichever is longer (a 1-day step keeps the card out until it is due); the floor for *Hard*. 📖 [Minimum Delay](Mastery-Drill.md#minimum-delay). |
| **Hard Cards: Share of the Interval** | Number | `5` % | A card rated *Hard* waits this share of the new interval the rating gave it before returning to the drill, between the Minimum Delay and the maximum below; 5% means a card sent 60 days out waits 3 days. `0` gives Hard cards the Minimum Delay. 📖 [Why Hard cards wait longer](Mastery-Drill.md#hard-card-delay). |
| **Hard Cards: Maximum Delay** | Number | `7` days | The longest a card rated *Hard* waits before returning to the drill, however long its interval. |
| **Mastery Drill Priority Cap** | Number | `100` | Only cards with this priority or a more important one (a number this low or lower) go to the drill when rated *Again* or *Hard*; lower-priority material is left to its normal schedule. `100` sends every card. 📖 [Priority Cap](Mastery-Drill.md#drill-priority-cap). |
| **Disable Mastery Drill Notifications** | Boolean | `false` | Hides the periodic Left Sidebar notification widget that appears when ≥ 10 cards are pending in the Mastery Drill queue. |
| **Where the Drill Runs** | Dropdown | `Regular queue` | *Regular queue*: RemNote's own queue, with the card info bar and every other plugin's widgets; the other cards of a drill Rem are skipped. *Popup*: the drill's own window with an embedded queue, where RemNote shows no plugin widgets. 📖 [Where the Drill Runs](Mastery-Drill.md#where-the-drill-runs). |
| **Reveal Delay (regular-queue drill)** | Number | `500` ms | Shown only for the regular-queue drill. How long each card stays hidden before it fades in, so a card the plugin skips is not seen. Longer hides more skips but delays every card; `0` turns it off. |

---

## Queue Dashboard

*In the IE Settings popup. Which parameters appear depends on the threshold mode.*

These govern the red → green colouring of every speed reading in the [Practiced Queues dashboard](History-Queue-Dashboard-and-Mastery-Drill.md#practiced-queues-history-live-dashboard) — the live session card, the History Log and the Sessions Summary table. 📖 [Speed Colour Coding](History-Queue-Dashboard-and-Mastery-Drill.md#speed-colour-coding).

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Speed Colour Thresholds** | Dropdown | `Calibrated from my card history` | *Calibrated* derives the two ends of the gradient from your own average seconds-per-card, so the colours judge a session against your usual pace rather than a universal standard. *Fixed cards-per-minute limits* uses the two absolute limits below instead — the same for everyone, and what the dashboard used before this setting existed. |
| **Red At or Below** | Number | `1.5` cpm | *Fixed mode.* A pace at or below this is drawn fully red. 1.5 cpm is 40 s/card. Also the fallback used in calibrated mode until the first measurement completes. |
| **Green At or Above** | Number | `4` cpm | *Fixed mode.* A pace at or above this is drawn fully green. 4 cpm is 15 s/card. Must be higher than the red limit; if it is not, the plugin falls back to the 1.5 / 4 defaults rather than drawing a broken gradient. |
| **Calibration Period** | Dropdown | `Last 1 year` | *Calibrated mode.* How far back your average is measured: *Ever*, *Last 1 year*, *Last 1 month* or *Last 1 week*. Shorter windows track your current form; longer ones are steadier. |
| **Margin Around the Average** | Number | `10` s | *Calibrated mode.* Distance from your average, in seconds per card, at which the colour saturates: average **+** this is fully red, average **−** this is fully green, and your average itself sits mid-gradient. A smaller margin reacts more sharply to small changes of pace. |
| **Forgetting Curve** | Boolean | `Shown` | Draws the current card's forgetting curve at the top of the dashboard: its history replayed into the retrievability FSRS predicts, and a forecast of what each answer button would do to it. Set it to *Hidden* if you would rather not see it, or if your cards are not scheduled with FSRS — the curve is drawn from the [FSRS settings](#fsrs) above, not from the scheduler RemNote runs. 📖 [Forgetting Curve](Reviewing-Items-in-the-Queue.md#forgetting-curve). |

In calibrated mode the section also shows the measured average itself — in both **cpm** and **s/card**, with the number of repetitions behind it and the resulting green and red points — and a **Recalibrate** button that re-measures on the spot.

![The Queue Dashboard settings section in calibrated mode](assets/settings-queue-dashboard.png){ width="900" }

---

## Integrations

*In the IE Settings popup.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **Enable Hide-in-Queue Powerups and Commands** | Boolean | `false` | Registers five additional [Queue Display](Utilities-Queue-Display.md) powerups and their commands — **Hide in Queue**, **Remove from Queue**, **No Hierarchy**, **Hide Parent**, and **Hide Grandparent** — that were originally part of the standalone Hide in Queue plugin. These powerup codes are identical to those in that plugin; enabling this setting while the standalone plugin is still installed causes a fatal `Duplicated powerup` error and prevents Incremental RemNote from loading. **Uninstall the standalone Hide in Queue plugin before enabling this.** The two powerups added by Incremental RemNote itself — **Remove Parent** and **Remove Grandparent** — are always registered regardless of this setting. A RemNote reload is required after changing. 📖 [Hide in Queue](Utilities-Queue-Display.md#hide-in-queue). |
| **Logos Bible Software Bridge** | Boolean | `false` | Receives extracts, bookmarks and book imports from Logos Bible Software through the local LogosBridge helper (macOS). While off, the plugin never contacts the helper and **Open in Logos** is not registered. 📖 [Logos Bible Software Integration](Logos-Bible-Software-Integration.md#setup). |
| **Open in Logos Automatically** | Boolean | `false` | *Shown when the bridge is on.* When an Incremental Rem comes up in the queue, or an Editor Review timer starts, runs **Open in Logos** for it, so Logos comes forward at its bookmark or passage. Each Rem opens once per appearance; Rems without a Logos link are left alone. 📖 [Settings](Logos-Bible-Software-Integration.md#settings). |
| **Local Media Bridge** | Boolean | `false` | Stores in RemNote the images that outside tools (scripts, the RemNote MCP) write as links to the local media-bridge helper (`http://127.0.0.1:3460`). Needed since RemNote 1.29, which no longer uploads `file://` images written from outside. The helper can also have the plugin move rems, remove tags, read out images and make rems Incremental, and it runs **Upscale image with ChatGPT**, **Redraw image as SVG with Claude**, **Read aloud** and **Add pronunciation**, whose commands appear only while this is on (turning it off hides them from the next reload). While off, the plugin never contacts the helper. 📖 [Local Media Bridge](Local-Media-Bridge.md). |
| **Read Aloud: Tag for Audio Rems** | Text | *(empty)* | *Shown when the bridge is on.* A tag put on every audio Rem that [Read aloud](Read-Aloud.md) adds (pronunciations get their own Pronunciation powerup instead), for example `AI audio`; created if no Rem has that name. Empty: no tag. 📖 [Using it](Read-Aloud.md#use). |

---

## AI Helper & Your Library { #ai-helper }

*In the IE Settings popup.* The [AI helper](Desktop-Helpers.md#ai-helper) on this computer and what it does with your library: Pin Source Quote, Find Sources, Check Statement, Ask Your Sources and Find Interference. A setting here appears only once what it needs is there: the helper paired (the token below), and for Find Interference a [corpus provider](Corpus-Provider.md) that searches by meaning. Until then the group says what is missing.

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **AI Helper Pairing Token** | Text | *(empty)* | The token the [AI helper](Desktop-Helpers.md#pairing) prints with `--pairing-token`. Every feature that uses the helper needs it: AI transcription, Pin Source Quote, video snapshots and transcripts, the review history archive, the [Search Engine](Search-Engine.md) and the [corpus provider](Corpus-Provider.md). Without it the helper refuses every request, so no web page can use it. 📖 [Pairing](Desktop-Helpers.md#pairing). |
| **Source Highlight Colour** | Dropdown | `Orange` | *Shown once the helper is paired.* Colour of the highlights the plugin creates when it pins the source of a passage (Pin Source Quote, and Create IncRem's other-view pin) — in a PDF, a saved web article or a PDF's Text Reader view. A passage that already has a highlight is pinned to that highlight, which keeps its own colour. 📖 [Source Pins](Source-Pins.md#reusing-highlights) |
| **Create IncRem: Also Pin the Other PDF View** | Boolean | `false` | *Shown once the helper is paired.* When a PDF also has a Text Reader version, Create Incremental Rem pins the passage in both views — the Text Reader for a PDF-page highlight, the PDF page for a Text Reader highlight — reusing or creating that view's highlight and marking it as extracted. Needs the local helper; without it the Rem keeps its single pin. 📖 [Pinning both views on Create IncRem](Source-Pins.md#create-increm-both-views) |
| **Find Interference: Claude Model** | Dropdown | `Opus` | *Shown once a corpus provider that searches by meaning answers.* The model that reads the passages [Find Interference](Source-Pins.md#find-interference) finds and sorts what your note could be confused with. *Opus* judges the subtle cases best (the same frame with another value, a divergence of scope); *Sonnet* is faster and lighter on your usage. 📖 [Find Interference](Source-Pins.md#find-interference) |

---

## Other

*In the IE Settings popup.*

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| **RemNote Environment** | Dropdown | `Regular` | Choose which RemNote environment documents open in when using the "Open Editor in New Tab" button. Options: *Regular (www.remnote.com)* or *Beta (beta.remnote.com)*. |
| **Flashcard Response Time Limit** | Number | `180` s | Caps the recorded study time per card. If you step away from your device mid-card, only up to this limit is counted toward speed and total time metrics, mirroring RemNote's native behavior. |
| **Title Case Acronyms** | Text | *(empty)* | Extra acronyms the [Text Case Converter](Utilities-Text-and-Lists.md#acronyms-and-initialisms) keeps fully uppercase when it applies Title Case, so `arqueação bruta (ab)` becomes `Arqueação Bruta (AB)`. Separate them with commas or spaces. Common maritime, institutional and technical acronyms are built in, Roman numerals used as numbering (`Seção II`) are detected, and words already written in capitals are preserved without being listed — the list is what restores them after a pass through lowercase. Entries win over the article/preposition rules, so a two-letter entry that is also a word (`SE`, `NO`) will capitalise every occurrence of it. 📖 [Acronyms and initialisms](Utilities-Text-and-Lists.md#acronyms-and-initialisms). |
| **Cycle Image Size: Ask Above** | Number | `5` images | Cycle Image Size shows its confirmation before resizing more images than this at once; 0 asks every time. It always asks before changing images you have sized. 📖 [When it asks first](Utilities-Cleaning-Up.md#when-it-asks-first) |
