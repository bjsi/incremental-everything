# Findings

How RemNote actually behaves, established by measurement or read out of the desktop app bundle, wherever the Plugin SDK's typings and docs are silent or wrong. Maintainer notes, not published: the docs site is built from `docs/` only.

A finding earns a file here when getting it wrong costs real time: a silent failure, a wrong assumption the code once shipped with, or a fact that took a bundle dig to settle. Each one records **what was established, how, and when** (RemNote version or date), because RemNote changes underneath the plugin. Re-verify before relying on an old one.

| File | What it covers |
|---|---|
| [CARD_STATE_REFERENCE.md](CARD_STATE_REFERENCE.md) | Disabled, paused and not-generated cards: what each looks like through the API, and how to tell them apart; where repetition history lives and how long a deleted card keeps it (two-week trash); resetting one card vs a whole bullet (the `/srs` dialog resets every card); what RemNote's own Enable/Disable Card commands and the Browser's buttons write |
| [REMNOTE_POWERUP_CODES.md](REMNOTE_POWERUP_CODES.md) | RemNote's built-in powerup and slot codes compared with the SDK's (e.g. Card Cluster `cc`, missing from the SDK) |
| [REM_REFERENCES_AND_MERGE.md](REM_REFERENCES_AND_MERGE.md) | References, pins, inline links, tags, portals: how they are stored, how they travel on the clipboard (text formats, `linear-editor/json` for several in one Rem), and how RemNote's merge repoints them; why importing into a KB that already has the plugin wipes the imported Rems' powerup slots; Link Rems, Sources and how the Clipper reuses documents; what a plugin can gather from portals and filtered table views (`getPortalDirectlyIncludedRem` ignores table filters, one `allRemInDocumentOrPortal` on the document does not) |
| [PDF_AND_HTML_HIGHLIGHTS.md](PDF_AND_HTML_HIGHLIGHTS.md) | PDF and web-article highlight Rems: `Data` shapes, text vs area highlights, creating highlights, the Highlights container, reader zoom steps, why clicking a Text Reader–converted PDF in Sources toasts "Missing URL" or replaces the document (Shift+click workaround) |
| [QUEUE_AND_PRACTICE.md](QUEUE_AND_PRACTICE.md) | The flashcard queue from a plugin: the GetNextCard deadline, why a queue never opens on a plugin card, queue events, bury, Need to Learn cards, launching queues, the `<Queue>` embed, flashcard widget slots, the Beautiful queue bottom layout, when the Beautiful queue draws a basic card with the divider (and why `type: null` Rems never do), why "View Full Table" is phone-only on individual-cell table cards, how queue images are drawn and sized, which ancestor Read aloud and Remy's voice mode speak with a card (one, whatever is hidden), and how RemNote itself hides an ancestor that gives the answer away (Hide Queue Ancestors `ha`, the text match, the AI verdict) |
| [MULTI_LINE_SUB_CARDS.md](MULTI_LINE_SUB_CARDS.md) | Partial list/set cards: sub-item schedules are replayed from the main card's history, the card's single due date is the earliest candidate, and partial reps don't count for the main card |
| [STRAY_CARDS_AND_BACK_TEXT.md](STRAY_CARDS_AND_BACK_TEXT.md) | Finding flashcards an import created by mistake (card `e` survives a RemNote→RemNote import, Rem `createdAt` does not) and making them plain Rems: multi-line cards are marked by `w` on the answer lines (`qe` is only "queue expanded"), a back can only be removed through the MCP (`[]` keeps the "Back of card" stub, the SDK rejects `null`), the order for stripping CardPriority |
| [EDITOR_DOM_AND_CSS.md](EDITOR_DOM_AND_CSS.md) | The editor's DOM and what plugin CSS can reach: `data-rem-tags`, the bullet, the tag bar, table cells; pinning a widget in a pane, sticky headers, telling a widget's instances apart (`getDimensions`); styling a tagged Rem's descendants (the plugin's `--in-extra-card-detail` marker + style queries); KaTeX sizing traps and why `array` rows crowd |
| [MEDIA_AND_FILE_STORAGE.md](MEDIA_AND_FILE_STORAGE.md) | Linked vs stored images and audio (`%LOCAL_FILE%`), the two importer calls through which a plugin can upload, and why audio relabelled as an image will not play on iOS |
| [VIDEO_PLAYBACK.md](VIDEO_PLAYBACK.md) | Why YouTube embeds die in the plugin sandbox, the Embed Website + postMessage escape, RemNote video Rems (`vi` URL, `ip` LastWatchedTime), local video files, transcripts (dead ANDROID proxy, RemNote's server RPC, yt-dlp works) |
| [PLUGIN_BRIDGE_AND_SDK.md](PLUGIN_BRIDGE_AND_SDK.md) | Plugin bridge and SDK traps: storage limits, built-in powerup membership, retired slots, lazy children, what a plugin can write of a review (now, no answer time) against what the host's method takes (past date, times, history overwrite) and the two carriers that reach it, shortcuts, filtered document widgets that don't follow a zoom, `setType(DEFAULT_TYPE)` rejected by the bridge, the Move Bullet / Add Tag popups being out of reach, `setParent`'s default position, PDF readers inside floating widgets, theme variables in iframes, build pitfalls |
| [SEARCH_AND_DATABASE.md](SEARCH_AND_DATABASE.md) | Why a plugin's search can't AND (RemNote ORs and cuts to 1,000 by a query-blind rank), the search tables and their fields (references indexed at the end), Rem and card document fields, finding changed Rems through the indexed `y` stamp, index traps, slot values kept in two places (property children vs a stale `ps` copy), bulk edit times; the two code-block formats (Code Block powerup `cd` vs the legacy inline code element the MCP still writes); Custom CSS on/off status |
| [support-reports/](support-reports/) | Reports sent to RemNote support, with their follow-ups; the ones RemNote has resolved move to [support-reports/solved/](support-reports/solved/) |

## How findings are established

**Read the app bundle.** `/Applications/RemNote.app/Contents/Resources/app.asar` (~270 MB, minified but readable) answers what a UI button really writes, what values a hidden slot takes, and how the plugin bridge handles a call:

```bash
cd /Applications/RemNote.app/Contents/Resources
LC_ALL=C grep -aobF 'Pin To Sidebar' app.asar                   # byte offsets of a label or method name
LC_ALL=C dd if=app.asar bs=1 skip=$((off-2500)) count=5000 2>/dev/null \
  | tr -c '[:print:]' '\n' | grep -v '^$'                       # a readable window around one
LC_ALL=C grep -oa 'rem-bullet__container[^A-Za-z_-].\{0,220\}' app.asar | sort -u   # class names, CSS
```

Search for a user-visible label, a camelCase method name, a class name or an enum value, then read a few KB around the offset. Keep patterns bounded (`.\{0,N\}`): unbounded ones and ripgrep choke on the binary. The bridge's handlers are registered as `name:"<sdkMethod>"`, so `grep -aobF 'name:"setText"'` lands on exactly what a plugin call does.

**Read the local database.** `~/remnote/remnote-<kbId>/remnote.db` is SQLite; open it read-only (`file:…?mode=ro`). Table `quanta(_id, doc)` holds each Rem as JSON, with powerup slots under `doc.ps["<code>_<slot>"].v.v` (older Rems: `doc.bpc.<code>.<slot>.v`) and powerup membership in `doc.apu`. `deleted_quanta` keeps deleted Rems, slot history included. It is the fastest way to see real slot values the SDK and MCP don't expose.

**Measure through the plugin.** The debug widget (`src/widgets/debug.tsx`) carries probes for the questions above (Probe Card Enablement, Probe Spoiler State, Calibrate size ceiling…). Probe one Rem and read it back before any bulk write.
