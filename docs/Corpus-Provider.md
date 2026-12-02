# Corpus Provider

A **corpus provider** is a program on your computer that knows your library: which books you have, where each passage sits in each book's outline, which RemNote PDF holds each book, and where your own notes for each section live. When one is set up, several features of the plugin use it. Without one, they behave exactly as before.

It generalises the [source finder](Source-Pins.md#no-source-open): a source finder is a corpus provider that offers one capability, `find-source`.

The plugin never sees your library. It asks the [AI helper](Desktop-Helpers.md#ai-helper) a question, and the helper runs your provider and passes the answer back. Everything stays on your computer, unless your provider itself calls an online service.

## What it is used for { #capabilities }

Each feature checks for its own **capability**. A provider offers only the capabilities it implements, and the others stay off.

| Capability | Used by | What the provider does |
|---|---|---|
| `find-source` | [Pin Source Quote](Source-Pins.md#no-source-open) with no source open | Names the book a quote comes from and the PDF Rems to try |
| `quote-literal` | Pin Source Quote, same path | Also gives, per book, the exact text to search for when the Rem's text was corrected and no longer matches the PDF letter for letter |
| `suggest-parent` | The [parent selector](Create-Incremental-Rem-from-PDF-Highlights.md#corpus-suggestion) | Names the Rem in your notes for the section the highlight comes from, so the selector can suggest it |
| `semantic-search` | [Find Sources](Source-Pins.md#find-sources) | Finds the passages that say what a Rem says, by meaning: operation `find-passages` |
| `open-in-reader` | [Open in Corpus Reader](#op-open-in-reader) | Gives the address of the passage a Rem comes from, in the provider's own reader |
| `follow-queue` | [Follow the Queue in the Corpus Reader](#op-follow-queue) | Is told each flashcard the queue shows, so the provider's reader can open its passage |
| `find-figures` | [Find Figure in Corpus](#op-find-figures) | Answers the figures and tables of the library a Rem names or speaks of, with their images |
| `add-figure` | [Send Image to Corpus](#op-add-figure) | Takes an image of a Rem into its own image index, with a role and the figure it belongs to |

## Setting one up { #setup }

Name the provider's command in `~/.incremental-remnote/ai-ocr/corpus-provider.json`:

```json
{ "command": ["/usr/local/bin/python3", "~/my-library-index/provider.py"] }
```

or set the helper's `IR_CORPUS_PROVIDER` environment variable. The file is read on every request, so no restart is needed. A command ending in a `.py` file runs from that file's folder.

When there is no `corpus-provider.json`, the helper uses `source-finder.json` (or `IR_SOURCE_FINDER`) as a provider with the single capability `find-source`, sending it the request in the old form, without `op`. Source finders written before corpus providers existed keep working unchanged.

## The protocol { #protocol }

For each request, the helper starts the program, writes one JSON object to its standard input, and reads one JSON object from its standard output. Exit code 0 means success; anything else is reported as a failure, with the end of the program's error output. Every request carries `op`, the operation asked for.

### `status` { #op-status }

```json
{ "op": "status" }
```

```json
{ "name": "My library index", "version": "2026.11", "capabilities": ["find-source", "quote-literal", "suggest-parent"] }
```

The plugin asks for this once, keeps the answer for a minute, and turns features on or off from it. Answer quickly: do not open large files or call online services for `status`.

### `find-source` { #op-find-source }

The request and answer are those of [Writing a source finder](Source-Pins.md#writing-a-source-finder), plus `"op": "find-source"`. With the `quote-literal` capability, a book may also carry:

- `quote` (optional): the text to look for in that book's PDFs instead of the Rem's own. Use it when you know the Rem's text no longer matches the PDF word for word, for instance because a garbled word was corrected in the quote. The pin still goes on the Rem; only the search uses `quote`.

### `suggest-parent` { #op-suggest-parent }

Asked when the parent selector opens for a highlight (Create Incremental Rem or Extract). One item per highlight:

```json
{ "op": "suggest-parent",
  "items": [ { "remId": "HighlightRem", "sourceRemId": "PdfRem", "page": 51,
               "texts": ["At high speeds, an additional resistance component can arise…"],
               "ancestors": ["parent id", "grandparent id"] } ] }
```

- `sourceRemId`: the PDF or article the highlight is in.
- `page` (optional): the highlight's 1-based page in that PDF.
- `texts`: the highlight's text.

Answer, best first:

```json
{ "items": [ { "remId": "HighlightRem", "parents": [
    { "remId": "SectionRem", "path": ["Ship Resistance and Flow", "5 Inviscid Flow…", "5.6 Wave Breaking and Spray"],
      "confidence": "high", "how": "the highlight's text is in this section (p. 51)" } ] } ] }
```

- `remId` (required): a Rem in the user's knowledge base.
- `path` (optional): the breadcrumb, shown in the tooltip.
- `confidence`: `high` (the passage is mapped to the section through the book's own outline) or `medium` (a weaker match). Only `high` and `medium` are shown, and `medium` is marked as less sure.
- `how` (required): one line on how the provider knew, shown as is.

An empty `parents` list means "no suggestion". The plugin checks that the Rem still exists before showing it.

### `find-passages` { #op-find-passages }

Asked by Find Sources, one Rem per request. It may take a while (the plugin waits up to three minutes, the helper two).

```json
{ "op": "find-passages",
  "items": [ { "remId": "R1", "texts": ["concept or parent heading", "the note"], "ancestors": ["parent id", "…"],
               "openSourceRemId": "PdfRem or null" } ] }
```

- `texts`: the note as one statement (a list joined with its lead-in). Its concept (for a descriptor, with any descriptors in between) or the heading it sits under comes first, as one text ([Descriptors and where the note sits](Source-Pins.md#find-sources-context)); for an Ask Your Sources follow-up, the follow-up comes last. Search them together, as one query.
- `openSourceRemId`: the PDF or article open in a pane, if any. Search its book first, and the book whose notes `ancestors` belong to.
- `mode` (optional): `"answer"` when the Rem is a question or a topic ([Ask Your Sources](Source-Pins.md#ask-your-sources)). Rank passages by whether they answer it rather than say the same; `role` then comes from the score, and a passage that disagrees with another one in the list keeps its role with `"diverges": true`.
- `mode` `"interference"` ([Find Interference](Source-Pins.md#find-interference)): the Rem is one statement, and what is wanted is what a reader could confuse with it (the same frame with another value or referent), what contradicts it and what says the same. Search the Rem's own book too, and keep the passage the statement comes from (its other sentences count; the sentence that states the Rem does not). Cast a wider net than for a source, since Claude reads every passage in full and drops the noise: the PSCPP provider uses 60 candidates, 12 per book and a relevance floor of 4. `role` is only a hint here (`related`, or `diverges`); give each passage its full `context`.

Answer, sources first:

```json
{ "items": [ { "remId": "R1", "passages": [
  { "book": { "id": "pianc-121", "title": "…", "cite": "PIANC 121", "pdfRemIds": ["PdfRem"] },
    "page": 29, "section": "1.4.3 Probability Aspects…", "sectionNumber": "1.4.3",
    "quote": "Probabilistic design methods are widely used […] significant savings …",
    "excerpts": ["Probabilistic design methods are widely used", "significant savings …"],
    "emphasis": ["widely used", "significant savings"], "key": "savings",
    "covers": "", "score": 10, "why": "Métodos probabilísticos dão dimensões ótimas e economias.",
    "role": "source", "diverges": false, "syllabus": "in" } ] } ] }
```

- `excerpts` (optional): the parts of the passage that bear on the Rem, each copied **character for character** from the source; each is located and pinned on its own. `quote` is them joined with `[…]`; without `excerpts`, `quote` is used as one.
- `emphasis` (optional): short phrases inside the excerpts, shown in bold; `key` (optional): one word or figure inside them, shown in bold italics.
- `covers`: the part of the Rem's own text this passage supports, copied from it; empty when it supports all of it. Drives where the pin goes.
- `role`: `source` (says what the Rem says), `related` (same point, adds or explains) or `diverges` (contradicts it). `score`: 0–10.
- `why`: one line, in the Rem's language, on what the passage says. Written under the quote as an AI Note when the user asks for it.
- `page`: a page in your copy of the book; the plugin searches its RemNote PDF from there. `sectionNumber` and `syllabus` (`in`, `section-out` or `book-out`; anything but `in` reads *fora do edital*, or *out of the exam syllabus* in an English note) go into the attribution. The older field `edital` (`sim` / `secao-fora` / `obra-fora`) is still read when `syllabus` is absent.
- `context` (optional): the whole passage the quote was cut from, a few thousand characters at most. Never quoted as is: Check Statement and Ask Your Sources give it to Claude, which picks its own excerpts from it (checked against it before use).
- Each excerpt should make sense on its own: when it says "these values" or "it", keep the words it points back to.

### `open-in-reader` { #op-open-in-reader }

For a provider that has a reader of its own: a page in the browser showing the books of your library. The command **Open in Corpus Reader** (`quick: oir`) asks where the focused Rem's passage is and opens the address in the browser. The command appears only when the provider lists the capability.

```json
{ "op": "open-in-reader", "remId": "FocusedRem", "ancestors": ["parent id", "grandparent id"],
  "text": "The focused Rem's text, up to 300 characters",
  "sourceRemId": "PdfRem", "page": 51 }
```

- `ancestors`: nearest first.
- `sourceRemId` and `page` (optional): sent when the Rem is a PDF highlight (its PDF and 1-based page), `sourceRemId` alone when the Rem is the PDF itself.

```json
{ "url": "http://127.0.0.1:3470/#/b/pianc-121/c/1.4.3", "how": "by the notes" }
```

- `url`: an `http` or `https` address. Anything else is not opened.
- `how` (optional): a word or two on how the place was found, shown in the toast.
- When there is no place for the Rem: `{ "url": null, "reason": "this Rem is not under the notes of an indexed book" }`. The reason is shown as is.

The reader can talk back to RemNote (open a Rem or a PDF, show and set priorities) through the [Local Media Bridge](Local-Media-Bridge.md#jobs).

### `follow-queue` { #op-follow-queue }

For a provider whose reader can follow RemNote's flashcard queue. The command **Follow the Queue in the Corpus Reader** (`quick: fqr`) is a switch. While it is on, the plugin sends the card on screen each time the queue shows one, and again when its answer is revealed:

```json
{ "op": "follow-queue", "remId": "CardRem", "cardId": "Card", "ancestors": ["parent id", "grandparent id"],
  "text": "the Rem's text, up to 300 characters", "revealed": false }
```

and `{ "op": "follow-queue", "stop": true }` when the queue is left or the switch is turned off. The answer is not used (an `ok` is enough). What the reader does with it is its own business: typically it opens the passage the card comes from once `revealed` is true, so the passage does not give the answer away. The queue never waits for the provider.

While the switch is on, the command **Play the Passage in the Corpus Reader** (`quick: ppr`) sends `{ "op": "follow-queue", "play": true }`: the reader plays, or stops, the audio of the passage it found for the card. The answer may carry `found: false` (no passage) or `audio: false` (no audio), which the plugin says in a toast. Give the command a keyboard shortcut in RemNote's settings to use it without leaving the card.

### `find-figures` { #op-find-figures }

For a provider that keeps the figures and tables of the books, each with one or more images: the book's own, and whatever was made from or about it (an upscale, a redraw, an explanatory drawing, a mnemonic). The command **Find Figure in Corpus** (`quick: ffc`) opens a popup that asks for the figures the focused Rem speaks of:

```json
{ "op": "find-figures", "remId": "FocusedRem", "ancestors": ["parent id", "grandparent id"],
  "text": "The Rem's text (front and back), up to 1200 characters",
  "parentText": "The parent's text", "selection": "the selected text, if any",
  "sourceRemId": "PdfRem", "page": 51, "openSourceRemId": "PdfRem",
  "query": "what the user typed in the popup's box, if anything" }
```

- `sourceRemId` and `page`: sent when the Rem is a PDF highlight. `openSourceRemId`: the PDF or article open in a pane. With `ancestors`, they name the book to look in first.
- Without `query`, read the figures the text names ("Fig. 2.1", "Tabela 3") and answer those; when it names none, search by meaning. With `query`, answer for the query alone (a number or a description), keeping the Rem only to name the book.

```json
{ "how": "by the number", "book": { "id": "pianc-121", "cite": "PIANC 121" }, "note": "",
  "figures": [ {
    "id": "731", "label": "Figure 2.1", "caption": "Overall design process", "description": "A flow chart…",
    "kind": "figure", "page": 37, "made": false, "how": "named here", "syllabus": "in",
    "book": { "id": "pianc-121", "title": "…", "cite": "PIANC 121", "pdfRemIds": ["PdfRem"] },
    "readerUrl": "http://127.0.0.1:3470/#/b/pianc-121/c/…",
    "images": [ { "id": "6712", "role": "upscaled", "roleLabel": "Upscaled", "group": "source",
                  "preferred": true, "width": 2400, "height": 1700, "thumb": "data:image/jpeg;base64,…" } ] } ] }
```

- `figures`: best first. `id` and each image's `id` are the provider's own, sent back as they are.
- `images`: the one to show first comes first. `group` drives the popup's three filters and the badge colour: `source` (the book's figure and sharper copies of it), `derived` (redraws and variants), `made` (not from the book). `roleLabel` is shown on the badge.
- `thumb`: a small picture as a `data:` URL (a few tens of kilobytes). The plugin shows nothing else: it never fetches a file from the provider.
- `readerUrl` (optional): an `http(s)` address of the figure in the provider's reader, for **Open in reader**. `book.pdfRemIds` with `page` give **Open PDF at the page**, which opens the first PDF in a new pane.
- `how` (of the answer and of each figure) and `note` are shown as they are. `made: true` marks an image that is not a figure of the book; `syllabus` is read as in [`find-passages`](#op-find-passages).

**Insert** asks for the image itself:

```json
{ "op": "figure-image", "imageId": "6712" }
```

```json
{ "ok": true, "mime": "image/png", "name": "pianc-121-Figure-2.1.png", "data": "<base64>" }
```

Send pixels (JPEG or PNG; render an SVG) and keep the file under about 15 MB, since it crosses RemNote's plugin sandbox as text. The plugin stores it in RemNote and creates a Rem as the last child of the focused one: the caption in bold ("Figure 2.1 — caption"), a line break, then the image. The book and page ("(PIANC 121, p. 37)") follow the caption when the figure's `book.id` is not the answer's `book.id`, that is, when the Rem is not in that book's notes. The popup's *with its caption* box leaves the image alone. It then tells the provider where the image went, which a provider may ignore:

```json
{ "op": "figure-inserted", "imageId": "6712", "remId": "NewRem" }
```

`figure-image` and `figure-inserted` belong to the capability `find-figures`. A failure answers `{ "ok": false, "reason": "…" }`.

### `add-figure` { #op-add-figure }

The command **Send Image to Corpus** (`quick: sic`), run on a Rem that holds an image, adds that image to the provider's index. It runs in two steps. First a dry run, to learn where the image would go:

```json
{ "op": "add-figure", "dryRun": true, "remId": "FocusedRem", "ancestors": ["parent id", "…"],
  "text": "the Rem's text", "parentText": "the parent's text", "sourceRemId": "PdfRem", "page": 51,
  "image": { "url": "%LOCAL_FILE%abc123.png" }, "knowledgeBaseId": "5fac…" }
```

- `image.url`: the image as RemNote addresses it. The plugin cannot read the file, so the provider does: `%LOCAL_FILE%<name>` is `<name>` in the `files` folder of that knowledge base on this computer (`~/remnote/remnote-<knowledgeBaseId>/files/`), also served at `https://remnote-user-data.s3.amazonaws.com/<name>`; any other value is an ordinary web address.

```json
{ "ok": true, "preview": "data:image/jpeg;base64,…", "size": { "width": 1458, "height": 825 },
  "roles": [ { "id": "upscaled", "label": "Upscaled", "help": "the same figure, sharper", "needsFigure": true },
             { "id": "explanatory", "label": "Explanatory", "help": "a drawing that explains the passage", "needsFigure": false } ],
  "book": { "id": "pianc-121", "cite": "PIANC 121" },
  "place": { "book": "pianc-121", "chunk": "…", "how": "by the notes" },
  "candidates": [ { "id": "735", "label": "Figure 2.4", "why": "named in the Rem", "images": [ … ] } ],
  "suggested": { "figureId": "735", "role": "explanatory" },
  "known": null }
```

- `roles`: what the image can be, in the provider's own words. A role with `needsFigure` is a copy of a figure of a book, and cannot be sent without one.
- `candidates`: figures as in `find-figures`, each with `why` it is proposed (named in the Rem, on the highlight's page, looks like the image). `suggested` is preselected.
- `place`: the passage the Rem belongs to, where an image with no figure is kept; `book` alone when there is no passage.
- `known`: `{ imageId, role, figure }` when the very same file is already in the index.

Then the same request without `dryRun`, with the user's choice: `"role": "variant"`, `"figureId": "735"` (or `null`) and `"caption": "…"` (asked only for a role without `needsFigure`). The answer is `{ "ok": true, "summary": "kept as variant: PIANC 121, Figure 2.4" }`, shown in a toast, or `{ "ok": false, "reason": "…" }`. A Rem with several images is asked about one image at a time.

### Unknown operations { #unknown-op }

A provider that gets an `op` it does not implement should answer `{"error": "unsupported op"}` (exit 0) or exit with an error. The plugin only sends the operations listed under `capabilities`, so this happens only with a mismatch.

## In the plugin { #in-the-plugin }

- **Status:** the plugin asks for `status` at most once a minute (every 15 seconds while the helper or the provider is missing), shares the answer between its widgets, and never waits on it before showing anything.
- **Parent selector:** the provider's suggestion arrives after the list is shown.
  - **Its row:** a green tint and bar and a **📚 Suggested** label (*Suggested?* when the provider is less sure). The tooltip shows the breadcrumb and how the provider knew. The selected row always keeps the strongest look: its background, a blue bar and a blue frame.
  - **Jumping to it:** **📚 Suggested section** in the header, or `S`. A keyboard-key badge shows it, left of the row's arrow (right after the arrow on top-level rows, which have no room before it): `S` on the suggested row, `L` on the row `L` returns to.
  - **What it never does:** replace the remembered destination or the IncRem you are reviewing. It is selected only when the popup had nothing else to suggest and you have not moved the selection yet.
  - **Outside the tree:** when the suggested Rem is outside the tree the selector shows, it gets a row of its own at the top.
- **Pin Source Quote:** when a book in the `find-source` answer carries `quote`, that text is searched first, then the Rem's own.
- **Find Sources:** runs only when the provider lists `semantic-search`; its operation is `find-passages`.
- **Follow the Queue in the Corpus Reader:** registered only when the provider lists `follow-queue`.
- **Open in Corpus Reader:** registered only when the provider lists `open-in-reader`, whether or not it searches by meaning.
- **Find Figure in Corpus** and **Send Image to Corpus:** each registered only when the provider lists its capability (`find-figures`, `add-figure`). The client is `src/lib/corpus/figures.ts`; the popups are `find_figure_popup` and `send_image_popup`.

## For developers { #developers }

The client is `src/lib/corpus/` (`getCorpusStatus`, `hasCorpusCapability`, `corpusRequest`, `suggestParentFromCorpus`). It reaches the helper's `POST /corpus` route through `src/lib/helper_client.ts`, the shared client for every helper route. `/corpus` takes `{ "op": "…", …payload }` and answers `{ "ok": true, "available": true, …provider answer }`, or `{ "ok": true, "available": false, "reason": "…" }` when there is no provider. New capabilities need no new helper route. Add the operation to this page, gate the feature on its capability, and call `corpusRequest(plugin, '<op>', payload)`.
