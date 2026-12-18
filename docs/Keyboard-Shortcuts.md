# Keyboard Shortcuts

Using keyboard shortcuts is the fastest way to interact with the Incremental RemNote plugin. This page provides a reference for all the shortcuts added by the plugin, as well as native RemNote shortcuts that are essential to the workflow.

The same shortcuts are listed **twice**, in two different orders — pick whichever matches what you already know:

- **[By function](#plugin-shortcuts)** — grouped by what you want to do (extract, prioritize, navigate the queue…). Use this when you know the *task* but not the key.
- **[By key](#shortcuts-by-key)** — grouped by modifier (`Ctrl+…`, `Opt+…`, `Ctrl+Shift+…`…). Use this when you know the *key* but not what it does, or when you are looking for a free binding.

Also on this page: **[keys inside plugin popups](#keys-inside-plugin-popups)**, **[native RemNote shortcuts](#important-native-remnote-shortcuts)**, **[macOS notes](#macos-notes)** and **[Windows notes](#windows-notes)**. Every shortcut of RemNote itself, with the plugin's mixed into one keyboard map, is on **[RemNote Native Shortcuts](RemNote-Native-Shortcuts.md)**.

---
## Plugin Shortcuts

This table lists all the custom keyboard shortcuts that are unique to the Incremental RemNote plugin.

### Core Commands

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Cmd` + `L` (Mac) / `Ctrl` + `L` (Win) | [Learn - Practice Priority Queue (Full Knowledge Base)](Priority-Review-Document.md#practise-it) | The plugin's main action: opens the queue on the full-KB Priority Queue. Sits next to RemNote's own `Cmd/Ctrl+Shift+L` (Practice Flashcards in Global Queue). | Global |
| `Alt` + `X` | Make Incremental (Extract) | Tags the currently focused Rem as "Incremental". Performs a **[Reviewing-Items-in-the-Editor#extracting-text](Reviewing-Items-in-the-Editor.md#extracting-text)** if text is selected. If triggered in the queue on a flashcard with no text selected, it intelligently converts that specific flashcard to an Incremental Rem natively. | Editor and Queue |
| `Alt` + `Shift` + `X` | Extract with Priority | Tags as "Incremental" and opens the Priority & Interval popup. Performs a **[Reviewing-Items-in-the-Editor#extracting-text](Reviewing-Items-in-the-Editor.md#extracting-text)** if text is selected. If triggered in the queue on a flashcard with no text selected, it smartly converts the flashcard to an Incremental Rem and opens the Priority popup. | Editor and Queue |
| `Alt` + `Z` | Create Cloze Deletion | Applies **[Reviewing-Items-in-the-Editor#creating-clozes](Reviewing-Items-in-the-Editor.md#creating-clozes)** formatting to the selected text. | Editor Only |
| `Alt` + `Shift` + `Z` | Create Cloze Deletion with Priority | Same as above, then opens the **[Prioritization-&-Sorting#set-priority-popup](Prioritization-&-Sorting.md#light-priority-popup)** to set a Card Priority for the new cloze Rem. | Editor Only |
| `Ctrl` + `J` | [Reschedule Incremental Rem](Reviewing-Items-in-the-Queue.md#reschedule) | Opens the Reschedule popup to set a custom next review date and priority. *(On macOS: also `Ctrl+J`, not `Cmd+J`)* | Editor and Queue |
| `Ctrl` + `Shift` + `J` | [Execute Incremental Rem Repetition](Reviewing-Items-in-the-Editor.md#1-execute-repetition-command) | Opens a popup to register a review directly in the Editor (with manual time entry or timer mode). When in the queue, it opens the IncRem in the Editor (greater flexibility and editing power), and starts the Editor Review Timer; when the processing is finished, it open the queue document again, so the user can continue the queue. With another Rem **selected** in the queue (e.g. opened in the previewer with `P`), it targets that Rem and opens the [Execute Repetition popup](Reviewing-Items-in-the-Editor.md#opened-from-the-queue-previewer) for it instead. | Editor and Queue |
| `Ctrl` + `F7` | [Set Read Point (Bookmark)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) | Marks the focused descendant rem as the current **reading position** of a Rem-type Incremental Rem (resolved from the active review session or nearest ancestor IncRem). The rem-type analogue of a PDF/HTML highlight bookmark. | Editor and Queue |
| `Ctrl` + `Shift` + `F7` | [View Read Points (History)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) | Opens the **Read Points** popup with the read-point history for the current Rem-type IncRem; click an entry to jump to that descendant. | Editor and Queue |

### Queue Navigation

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Cmd` + `→` (Mac) / `Ctrl` + `→` (Win) | [Next Item in Queue](Reviewing-Items-in-the-Queue.md#next) | Marks the current Incremental Rem as reviewed, calculates the next interval, and advances to the next item. Same as the "Next" button. | Queue Only |
| `Ctrl` + `D` | [Dismiss Incremental Rem](Reviewing-Items-in-the-Queue.md#dismiss) | Permanently finishes the item by transferring its history to the Dismissed state and removing the Incremental power-up. Same as the "Dismiss" button. | Editor and Queue |
| `Ctrl` + `Shift` + `J` | [Review & Open](Reviewing-Items-in-the-Queue.md#review-in-editor) | Reviews the item (rescheduling it), opens it in the editor, and starts the Editor Review Timer. When the processing is finished, it open the queue document again, so the user can continue the queue.| Editor and Queue |

![Queue Shortcuts](assets/queue-shortcuts.png){ width="900" }

### Priority Commands

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Alt` + `P` | [Set Priority](Prioritization-&-Sorting.md#main-priority-popup) | Opens the full Priority popup with analytics, inheritance info, and scope navigation. | Editor and Queue |
| `Ctrl` + `Opt` + `P` | Quick Set Priority | Opens the Light Priority popup for fast priority adjustments without heavy stats. *(May conflict on Windows — see [Windows Notes](#windows-notes))* | Editor and Queue |
| `Ctrl` + `Opt` + `↑` | Quick Increase Priority Number | Increases priority number by the [Priority Step Size](Plugin-Settings-Reference.md#priority) (default 5), making item **less important**. *(May conflict on Windows — see [Windows Notes](#windows-notes))* | Editor and Queue |
| `Ctrl` + `Opt` + `↓` | Quick Decrease Priority Number | Decreases priority number by the [Priority Step Size](Plugin-Settings-Reference.md#priority) (default 5), making item **more important**. *(May conflict on Windows — see [Windows Notes](#windows-notes))* | Editor and Queue |

### Batch Operations

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Alt` + `Shift` + `L` | [Priority Queue](Priority-Review-Document.md#the-priority-queue-popup) | Opens the Priority Queue popup: refresh, drain, refill and practise the persistent priority review document, and the Cooling list. | Editor Only |
| (n/a) | Batch Priority Change (IncRems & Flashcards) | Opens popup to change priorities of Incremental Rems and Flashcards in bulk (Increase, Decrease, Spread evenly, Adjust proportionally). Access via Command Palette or the [Menu Hub](Plugin-Widgets-Reference.md#menu-hub). | Editor Only |
| `Alt` + `Shift` + `C` | Batch Assign Card Priority | Opens popup to assign card priorities in bulk for all flashcards tagged with the focused Rem. | Editor Only |

### View & Navigation

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Alt` + `Shift` + `I` | Open Incremental Rems Main View | Opens the main view popup showing all Incremental Rems with filtering and sorting. | Global |
| `Ctrl` + `Shift` + `H` | [Open Repetition History](Repetition-History-and-Statistics.md) | Routes to the right view: **Single History** for an Incremental Rem, **[Flashcard History](Plugin-Widgets-Reference.md#211-flashcard-repetition-history)** (all of the Rem's cards) for a flashcard, **Aggregated History** for a folder with incremental descendants. A Rem that is both offers a button across. *(May conflict on Windows — see [Windows Notes](#windows-notes))* | Editor and Queue |
| `Ctrl` + `Alt` + `I` | [Copy Rem ID](Utilities-Finding-and-Navigating.md#copy-rem-id) | Copies the ID of the focused Rem (or of each selected Rem, one per line, or of the PDF open in the pane) to the clipboard — handy for pointing an AI assistant at a Rem through the MCP. On a Rem with sources, a picker lets you choose the source. | Editor and Queue |
| `Ctrl` + `Shift` + `I` | [Toggle Ignore Tag](Plugin-Commands-Reference.md#other-utilities) | Adds/removes the `#ignore` tag on the focused Rem **or a multi-rem selection** (run from the Omnibar). Ignored rems are shrunk and dimmed (full opacity on hover/focus) and the tag chip is hidden — used during IR to mark already-read snippets that don't deserve becoming Incremental. | Editor Only |

### Chrome Companion Extension

On web pages, with the [Chrome Companion Extension](Chrome-Companion-Extension.md) installed and text selected:

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Alt` + `X` | [Add Extract](Chrome-Companion-Extension.md#extracts) | Makes the selection an Incremental Rem | Web page, text selected |
| `Alt` + `Shift` + `X` | [Add Extract with priority](Chrome-Companion-Extension.md#setting-a-priority) | Asks for a priority first | Web page, text selected |
| `Alt` + `H` | [Add Highlight](Chrome-Companion-Extension.md#add-highlight) | Adds the selection as a Rem that isn't Incremental, highlighted yellow | Web page, text selected |

### Editing Utilities

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Shift` + `F8` | [Bulletize Inline Selected Text](Utilities-Text-and-Lists.md#bulletize-inline-selected-text) | Toggles a `• ` prefix on each line of a multi-line selection **within a single rem**. Restores bullets that a PDF highlight flattened into soft-wrapped text; a collapsed cursor bulletizes the whole rem. *(Uses `Shift+F8` because `Opt+Shift+8` types `°` on macOS and `Ctrl+Opt+Shift+8` is RemNote's blue-highlight shortcut.)* | Editor Only |
| `Ctrl` + `Shift` + `F8` | [Inlinize Detected List](Utilities-Text-and-Lists.md#inlinize-detected-list-inl) | Rebuilds a list that a PDF highlight flattened onto one line: a line break + `• ` before each detected item (`1 2 3`, `a) b)`, `( )` blanks, `•`/`-`), still in the focused rem. Press again to switch to a blank line between items with no bullets. `Ctrl` on macOS too. | Editor Only |
| `Ctrl` + `Shift` + `T` | [True/False: Mark as True](Utilities-True-or-False-Cards.md#mark-as-true-or-false) | Turns the statement into a [True or False card](Utilities-True-or-False-Cards.md) answered ✅, keeping whatever the back already holds. Works on a multi-Rem selection, and on the card on screen while you practise. | Editor and Queue |
| `Ctrl` + `Shift` + `F` | [True/False: Mark as False](Utilities-True-or-False-Cards.md#mark-as-true-or-false) | The same, answered ❌; on a card marked true it flips the verdict. *(May conflict on Windows — see [Windows Notes](#windows-notes))* | Editor and Queue |
| `Ctrl` + `Alt` + `Shift` + `J` | [True/False: Judge by Emoji](Utilities-True-or-False-Cards.md#judge-by-emoji) | Marks question cards without clozes as true or false from the mark on their back (✅ ✔️ ☑️ ✓ or ❌ ✖️), or else the words true, false, verdadeiro/a or falso/a, which you confirm one by one. On a single Rem it also covers its descendants, asking first with the counts. `Ctrl` on macOS too. | Editor and Queue |
| `Alt` + `Shift` + `F` | [Find Rem — Reference or Open](Utilities-Finding-and-Navigating.md#find-rem-reference-or-open) | Floating picker that finds Rems RemNote's `[[` search can't surface (all-common-word names). Enter/click inserts a reference at the cursor (cloze-aware, accent-insensitive); Ctrl/Cmd+Enter inserts it as a pin (no text); Opt/Alt+Enter inserts the Rem's text then a pin ("Text with Pin", preserving formatting/images); Shift+Enter/Shift+click opens the Rem in a new pane; Ctrl/Cmd+Shift+Enter appends a pin at the end of the Rem while keeping the selected text (linking a card to its source). | Editor Only |
| `Shift` + `F3` | [Text Case Converter](Utilities-Text-and-Lists.md#text-case-converter) | Cycles the selection through **Title Case** → **UPPERCASE** → **lowercase**, auto-detecting the current case. Rich-text safe; also works on multi-rem selections. | Editor Only |
| `Alt` + `Shift` + `M` | [Convert Extracted Markup to Rich Text](Plugin-Commands-Reference.md#convert-extracted-markup-to-rich-text) | Turns literal `\[…\]`, `$…$`, `**bold**`, `*italic*` and `--` left by PDF highlight extraction into real formulas, formatting and dashes, in the focused Rem and all its descendants. | Editor Only |
| `Alt` + `Shift` + `T` | [Toggle Text to Speech](Plugin-Commands-Reference.md#toggle-text-to-speech) | Turns RemNote's Text to Speech powerup on or off (the native `/tts`, which has no shortcut and does not work in the queue). Works on a multi-Rem selection, and on the card on screen while you practise. | Editor and Queue |
| `Alt` + `Shift` + `G` | [Cycle Image Size](Utilities-Cleaning-Up.md#cycle-image-size) | Resizes the images of the card or Rem (and three levels below), including imported ones that show cropped in the queue. Each press steps through **Fit** → **Large** → **Medium** → **Small** → **Original**; it asks first before changing images you have sized. | Editor and Queue |

> **No default shortcut (run by quick code or from the Omnibar).** The other two list-from-PDF-highlight commands ship **unbound** to avoid conflicts — invoke them by quick code: **`brl`** ([Break Inline List Into Children](Utilities-Text-and-Lists.md#break-inline-list-into-children-brl)) and **`rlr`** ([Restore List Rem](Utilities-Text-and-Lists.md#restore-list-rem-rlr)). Like Inlinize, they act on the **focused rem** (no selection needed). Assign your own bindings in RemNote's keyboard-shortcut settings if you use them often.

### Sources & Reading

| Shortcut | Command Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `Alt` + `O` | [Open Hovered Source in Popup](Utilities-Finding-and-Navigating.md#open-source-in-popup) | **Hover a reference pin first**, then press: opens the PDF/HTML source behind it in a centered **modal** viewer, without navigating away and **without tearing down the queue** (auto-scrolls to the highlight). Hovering a non-source reference only shows a toast. | Editor and Queue |
| `Alt` + `Shift` + `O` | [Open Hovered Source in Floating Window](Utilities-Finding-and-Navigating.md#floating-window-interaction-closing) | Same viewer, opened as a **non-blocking floating window** (40% width, right side) so the card stays visible for peeking back and forth. Stays open when you click inside the PDF, **auto-closes when you advance the card**, and `Esc` closes it without closing the queue. | Editor and Queue |
| `Ctrl` + `Shift` + `F1` | [Copy Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources) | Copies all sources of the **focused Rem** into a session clipboard (and registers it in the PDF index). | Editor Only |
| `Alt` + `Shift` + `V` | [Paste Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources) | Adds the copied sources to **every selected Rem** (or the focused Rem). Sources already present are skipped, so it is safe to re-run. | Editor Only |
| `Alt` + `Shift` + `P` | [Play the Passage in the Corpus Reader](Corpus-Provider.md#op-follow-queue) | While the Corpus Reader [follows the queue](Corpus-Provider.md#op-follow-queue), plays the audio of the passage it found for the card on screen; press again to stop it. Only with a corpus provider that has a reader. | Queue |
| `Alt` + `Shift` + `Q` | [Pin Source Quote](Source-Pins.md) | Finds the focused Rem's text in the open PDF or article, reuses the highlight that covers it or creates one, and pins it to the Rem. | Editor Only |
| `Ctrl` + `Alt` + `Shift` + `Q` | [Pin Source Quote (Quote Rems in descendants)](Source-Pins.md#quote-rems-in-descendants) | Runs Pin Source Quote on every Quote Rem in the focused Rem and its descendants (or in each selected Rem's subtree). `Ctrl` on macOS too. | Editor Only |
| `Alt` + `Shift` + `Enter` | [Confirm Pick in Editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor) | After **📍 Pick in editor** in the Select Parent popup, creates the new Rem under the Rem that has the cursor (outside the IncRem under review, press it twice to confirm). After **↪** in Repetition History, [moves the record's time](Plugin-Widgets-Reference.md#move-to-another-rem) to the Rem that has the cursor. *(Not `Cmd/Ctrl+Shift+Enter`: that is RemNote's Add Portal.)* | Editor Only |

### In Logos Bible Software (LogosBridge helper)

Pressed **in Logos**, not in RemNote; they exist only while Logos is the app in front. Needs the [LogosBridge helper](Logos-Bible-Software-Integration.md#setup) (macOS).

| Shortcut | Action | Context |
| :--- | :--- | :--- |
| `Ctrl` + `Opt` + `X` | [Extract the selection](Logos-Bible-Software-Integration.md#extract) under the Incremental Rem you are reviewing, with a priority and interval panel | Logos |
| `Ctrl` + `Opt` + `Shift` + `X` | Extract without the panel (inherited priority, default interval) | Logos |
| `Ctrl` + `Opt` + `B` | [Save the reading position](Logos-Bible-Software-Integration.md#bookmark) as the book's bookmark | Logos |
| `Ctrl` + `Opt` + `N` | [Import the open book](Logos-Bible-Software-Integration.md#import) as a top-level Incremental Rem tagged #Logos | Logos |

---
## Shortcuts by Key

The same bindings as above, grouped by the **modifier you press**, in the style of a keyboard map. Use it to look up a key you half-remember, to check which combinations are still free before assigning your own, or to spot conflicts with your other RemNote shortcuts.

Notation: `Alt` = `Opt` (Option) on macOS; `Ctrl` stays `Ctrl` on macOS (never `Cmd`) — see [macOS Notes](#macos-notes).

### Single keys

The plugin binds **no bare single-key shortcuts** — single keys stay free for RemNote itself and for typing. The two single keys that matter in this workflow are native RemNote ones, active in the queue: **`P`** (Open in Previewer) and **`G`** (Go to Rem). See [Native RemNote Shortcuts](#important-native-remnote-shortcuts).

### Function keys

Function keys carry the utilities whose natural letter combination was already taken by RemNote or produces a special character on macOS.

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Shift` + `F3` | [Text Case Converter](Utilities-Text-and-Lists.md#text-case-converter) — cycle Title Case → UPPERCASE → lowercase | Editor |
| `Shift` + `F8` | [Bulletize Inline Selected Text](Utilities-Text-and-Lists.md#bulletize-inline-selected-text) | Editor |
| `Ctrl` + `F7` | [Set Read Point (Bookmark)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) | Editor and Queue |
| `Ctrl` + `Shift` + `F7` | [View Read Points (History)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) | Editor and Queue |
| `Ctrl` + `Shift` + `F1` | [Copy Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources) | Editor |
| `Ctrl` + `Shift` + `F8` | [Inlinize Detected List](Utilities-Text-and-Lists.md#inlinize-detected-list-inl) | Editor |

### Shift + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Shift` + `F3` | [Text Case Converter](Utilities-Text-and-Lists.md#text-case-converter) | Editor |
| `Shift` + `F8` | [Bulletize Inline Selected Text](Utilities-Text-and-Lists.md#bulletize-inline-selected-text) | Editor |

*(No `Shift` + letter bindings — those belong to RemNote's own text editing.)*

### Ctrl + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Ctrl` + `D` | [Dismiss Incremental Rem](Reviewing-Items-in-the-Queue.md#dismiss) | Editor and Queue |
| `Ctrl` + `J` | [Reschedule Incremental Rem](Reviewing-Items-in-the-Queue.md#reschedule) | Editor and Queue |
| `Ctrl` + `F7` | [Set Read Point (Bookmark)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) | Editor and Queue |

### Alt (Opt) + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Alt` + `O` | [Open Hovered Source in Popup](Utilities-Finding-and-Navigating.md#open-source-in-popup) | Editor and Queue |
| `Alt` + `P` | [Set Priority](Prioritization-&-Sorting.md#main-priority-popup) (full popup) | Editor and Queue |
| `Alt` + `X` | Make Incremental (Extract) | Editor and Queue |
| `Alt` + `Z` | [Create Cloze Deletion](Reviewing-Items-in-the-Editor.md#creating-clozes) | Editor |

### Ctrl + Shift + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Ctrl` + `Shift` + `F` | [True/False: Mark as False](Utilities-True-or-False-Cards.md#mark-as-true-or-false) | Editor and Queue |
| `Ctrl` + `Shift` + `H` | [Open Repetition History](Repetition-History-and-Statistics.md) | Editor and Queue |
| `Ctrl` + `Shift` + `I` | [Toggle Ignore Tag](Plugin-Commands-Reference.md#other-utilities) | Editor |
| `Ctrl` + `Shift` + `J` | [Execute Repetition / Review & Open](Reviewing-Items-in-the-Queue.md#review-in-editor) | Editor and Queue |
| `Ctrl` + `Shift` + `T` | [True/False: Mark as True](Utilities-True-or-False-Cards.md#mark-as-true-or-false) | Editor and Queue |
| `Ctrl` + `Shift` + `F1` | [Copy Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources) | Editor |
| `Ctrl` + `Shift` + `F7` | [View Read Points (History)](Reviewing-Items-in-the-Editor.md#read-points-for-rem-type-incremental-rems) | Editor and Queue |
| `Ctrl` + `Shift` + `F8` | [Inlinize Detected List](Utilities-Text-and-Lists.md#inlinize-detected-list-inl) | Editor |

### Alt (Opt) + Shift + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Alt` + `Shift` + `C` | Batch Assign Card Priority | Editor |
| `Alt` + `Shift` + `Enter` | [Confirm Pick in Editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor) | Editor |
| `Alt` + `Shift` + `F` | [Find Rem — Reference or Open](Utilities-Finding-and-Navigating.md#find-rem-reference-or-open) | Editor |
| `Alt` + `Shift` + `I` | Open Incremental Rems Main View | Global |
| `Alt` + `Shift` + `L` | [Priority Queue](Priority-Review-Document.md#the-priority-queue-popup) | Editor |
| `Alt` + `Shift` + `M` | [Convert Extracted Markup to Rich Text](Plugin-Commands-Reference.md#convert-extracted-markup-to-rich-text) | Editor |
| `Alt` + `Shift` + `O` | [Open Hovered Source in Floating Window](Utilities-Finding-and-Navigating.md#floating-window-interaction-closing) | Editor and Queue |
| `Alt` + `Shift` + `P` | [Play the Passage in the Corpus Reader](Corpus-Provider.md#op-follow-queue) | Queue |
| `Alt` + `Shift` + `Q` | [Pin Source Quote](Source-Pins.md) | Editor |
| `Alt` + `Shift` + `T` | [Toggle Text to Speech](Plugin-Commands-Reference.md#toggle-text-to-speech) | Editor and Queue |
| `Alt` + `Shift` + `V` | [Paste Rem Sources](PDF-Incremental-Reading-Workflow.md#2-copying-and-pasting-sources) | Editor |
| `Alt` + `Shift` + `X` | Extract with Priority | Editor and Queue |
| `Alt` + `Shift` + `Z` | Create Cloze Deletion with Priority | Editor |

### Ctrl + Alt (Opt) + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Ctrl` + `Alt` + `I` | [Copy Rem ID](Utilities-Finding-and-Navigating.md#copy-rem-id) | Editor and Queue |
| `Ctrl` + `Alt` + `P` | [Quick Set Priority](Prioritization-&-Sorting.md#light-priority-popup) (light popup) | Editor and Queue |
| `Ctrl` + `Alt` + `↑` | [Quick Increase Priority Number](Prioritization-&-Sorting.md#quick-priority-shortcuts) (less important) | Editor and Queue |
| `Ctrl` + `Alt` + `↓` | [Quick Decrease Priority Number](Prioritization-&-Sorting.md#quick-priority-shortcuts) (more important) | Editor and Queue |

### Cmd (Mac) / Ctrl (Win) + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Cmd` + `L` / `Ctrl` + `L` | [Learn - Practice Priority Queue (Full Knowledge Base)](Priority-Review-Document.md#practise-it) | Global |
| `Cmd` + `→` / `Ctrl` + `→` | [Next Item in Queue](Reviewing-Items-in-the-Queue.md#next) | Queue |

### Ctrl + Alt (Opt) + Shift + key

| Shortcut | Command | Context |
| :--- | :--- | :--- |
| `Ctrl` + `Alt` + `Shift` + `J` | [True/False: Judge by Emoji](Utilities-True-or-False-Cards.md#judge-by-emoji) | Editor and Queue |
| `Ctrl` + `Alt` + `Shift` + `Q` | [Pin Source Quote (Quote Rems in descendants)](Source-Pins.md#quote-rems-in-descendants) | Editor |

### Not bound by default

These commands ship **without** a shortcut, so nothing collides with your own bindings. Run them from the Command Palette (`Cmd/Ctrl+K`) or by their quick code, or assign a key in RemNote's keyboard-shortcut settings:

| Command | Quick code |
| :--- | :--- |
| Batch Priority Change (IncRems & Flashcards) | — (Command Palette / Menu Hub) |
| [Transfer Incremental Data to Parent Rem](Create-Incremental-Rem-from-PDF-Highlights.md#transfer-to-parent) | `ttp` |
| [Break Inline List Into Children](Utilities-Text-and-Lists.md#break-inline-list-into-children-brl) | `brl` |
| [Restore List Rem](Utilities-Text-and-Lists.md#restore-list-rem-rlr) | `rlr` |
| Open Sorting Criteria | `sort` |
| Open Priority Shield Graph | `shi` |
| Open Weighted Shield Popup | `wsh` |
| PDF Control Panel | `pdf` |
| [Cancel Pick in Editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor) | `cpp` |

The [Plugin Commands Reference](Plugin-Commands-Reference.md) lists every command, bound or not.

---
## Keys Inside Plugin Popups

These keys are active **while a plugin popup or floating window is open** — they are handled by the widget itself, not registered as global shortcuts.

| Where | Key | Action |
| :--- | :--- | :--- |
| [Priority popups](Prioritization-&-Sorting.md#light-priority-popup) (Light, Priority & Interval) | `Enter` | Apply and close |
| | `Esc` | Cancel and close |
| | `Tab` | Move to the next field (priority → interval → …) |
| [Reschedule popup](Reviewing-Items-in-the-Queue.md#reschedule) | `Enter` | Apply the new date/priority |
| | `Tab` | Cycle through the fields |
| | `Esc` | Close without rescheduling |
| [Find Rem picker](Utilities-Finding-and-Navigating.md#find-rem-reference-or-open) | `↑` / `↓` | Move through results |
| | `Enter` | Insert a reference at the cursor |
| | `Ctrl`/`Cmd` + `Enter` | Insert as a **pin** (no text) |
| | `Alt` + `Enter` | Insert the Rem's **text, then a pin** |
| | `Shift` + `Enter` | Open the Rem in a new pane |
| | `Ctrl`/`Cmd` + `Shift` + `Enter` | Append a **pin at the end of the Rem**, keeping selected text |
| | `Tab` | Search within the selected Rem |
| | `Shift` + `Tab` | Back up one level |
| | `Backspace` (empty box) | Back to the whole knowledge base |
| | `Esc` | Close the picker |
| [Image Scan popup](Utilities-Finding-and-Navigating.md#filter-a-document-by-images) | `↑` / `↓` | Move between the two scopes (this Rem / whole knowledge base) |
| | `Enter` | Run the selected scope — or, on the report, close the popup |
| | `Esc` | Cancel and close (ignored **while a scan is running**, so a reflex Esc can't abort it) |
| [Judge by Emoji confirmation](Utilities-True-or-False-Cards.md#judge-by-emoji) | `↑` / `↓` | Move through the cards and buttons |
| | `Space` | Tick or untick the card |
| | `←` / `→` | Go to the buttons, and between them |
| | `Enter` | Mark the ticked cards (or press the button you are on) |
| | `Esc` | Cancel and close |
| [Copy Rem ID popup](Utilities-Finding-and-Navigating.md#copy-rem-id) | `Enter` or `Ctrl`/`Cmd` + `C` | Copy the ID and close |
| | `Esc` | Close without copying |
| [Copy Rem ID picker](Utilities-Finding-and-Navigating.md#copy-rem-id-picker) | `↑` / `↓` | Choose the Rem or source |
| | `1`–`9` | Copy that row's ID at once |
| | `Enter` | Copy the chosen ID and close |
| | `Esc` | Close without copying |
| [Floating source window](Utilities-Finding-and-Navigating.md#floating-window-interaction-closing) | `Esc` | Close the window **without** closing the queue |
| [Select Parent popup](Create-Incremental-Rem-from-PDF-Highlights.md#keyboard-shortcuts) | `E` | Close the list and [pick the parent in the editor](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor) |
| | `S` | Go to the [section your corpus provider suggests](Create-Incremental-Rem-from-PDF-Highlights.md#corpus-suggestion) |
| [Pick-in-editor card](Create-Incremental-Rem-from-PDF-Highlights.md#pick-in-editor) | `Esc` | Cancel the pick, **even while typing in the editor** |
| | `←` / `→` + `Enter` | Move between the card's buttons and press one (when the card has focus) |

---
## Important Native RemNote Shortcuts

While not part of the plugin itself, these native RemNote shortcuts are crucial for an efficient incremental learning workflow. For every RemNote shortcut, with a keyboard map that shows the plugin's alongside, see [RemNote Native Shortcuts](RemNote-Native-Shortcuts.md).

| Shortcut | Name | Function | Context |
| :--- | :--- | :--- | :--- |
| `P` | Open in Previewer | Opens the current incremental Rem in a popup editor for quick edits. | Queue Only |
| `G` | Go to Rem | Exits the queue and navigates to the current Rem in the main editor. **Note:** This does *not* register your review of the card. For that, use the "[Review & Open](Reviewing-Items-in-the-Queue.md#review-in-editor)" button. | Queue Only |

---
## macOS Notes

- Shortcuts using `Alt` on Windows/Linux correspond to `Opt` (Option) on macOS.
- Shortcuts using `Ctrl` remain `Ctrl` on macOS (not `Cmd`/`⌘`).
- Example: `Ctrl+J` on macOS is `⌃+J`, not `⌘+J`.

---
## Windows Notes { #windows-notes }

On Windows and Linux, RemNote's `Cmd` shortcuts use `Ctrl`, so these plugin shortcuts press the same keys as a RemNote default, and only one of the two runs. On macOS they do not conflict:

| Shortcut | Plugin command | RemNote command (Windows / Linux) |
| :--- | :--- | :--- |
| `Ctrl` + `Shift` + `F` | [True/False: Mark as False](Utilities-True-or-False-Cards.md#mark-as-true-or-false) | Filter Document |
| `Ctrl` + `Shift` + `H` | [Open Repetition History](Repetition-History-and-Statistics.md) | Hide Parents & Siblings From Document |
| `Ctrl` + `Alt` + `P` | [Quick Set Priority](Prioritization-&-Sorting.md#light-priority-popup) | Add All Properties |
| `Ctrl` + `Alt` + `↑` / `↓` | [Quick Increase / Decrease Priority Number](Prioritization-&-Sorting.md#quick-priority-shortcuts) | Increase / Decrease Video Playback Speed on Learning Page |

If you use the RemNote command, rebind either one in RemNote's keyboard-shortcut settings. [RemNote Native Shortcuts](RemNote-Native-Shortcuts.md#by-key) shows which combinations are free.