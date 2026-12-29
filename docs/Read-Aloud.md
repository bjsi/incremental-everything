# Read Aloud

**Read aloud** turns a document, or any Rem and everything under it, into a spoken audio file and puts it into the document as a playable audio Rem stored in RemNote. Listen to your notes on a walk, in the car, or before a review session.

A second command, [**Add pronunciation**](#pronunciation), does the same for a single card: it reads it aloud at once and keeps the audio as its Extra Card Detail.

Read aloud reads the notes as they are (**Literal**), lightly reworked by AI so formulas and units can be heard (**Adapted**), or as a spoken **Summary** of the length you choose. The speech is made by a text-to-speech service with **your own API key**: Google's Gemini TTS, Microsoft Azure, or ElevenLabs. Nothing is paid for until you press **Generate**, and the popup shows the estimated cost first.

**Desktop app only.** It runs through the [Local Media Bridge](Local-Media-Bridge.md) helper, and the command appears only while that setting is on. **Languages:** Portuguese and English, including English terms inside Portuguese notes and the reverse.

## Using it { #use }

1. Put the cursor in the Rem or document to read (or select Rems), and run **Read aloud** (`ra`).
2. The popup shows the **script**, the text that will be spoken. Edit it freely.
3. Pick a **mode** (below), an **engine** and a **voice**. The line under them shows the estimate: words, duration, cost.
4. Press **Generate** (`⌘↵` / `Ctrl+Enter`). The popup closes and the audio is made **in the background**, so you can keep working in RemNote (a 5-minute audio takes about a minute).
5. When the audio is in, a notice appears at the top right, with the voice, duration and cost. **Open Rem** opens the read Rem, with the new audio at its top; **Dismiss** closes the notice. It never interrupts what you are doing: a popup you have open (another Read aloud, say) stays open, and the notice waits until you dismiss it. Drag it to move it if it is in the way.

The audio is added as the **first child** of the read Rem, captioned `🔊 Audio (<voice>)` (`🔊 Audio Summary (<voice>)` for a summary; `Áudio` / `Resumo em Áudio` in a Portuguese note). It is stored in RemNote like an uploaded file, so it plays offline and syncs. Set **Read Aloud: Tag for Audio Rems** to tag every audio Rem, for example `AI audio`.

An audio Rem and everything under it is never read again, so running Read aloud twice on a document does not read its previous audio or summary.

### Updating an audio after the note changed { #update }

When the read Rem already has its Read aloud audio (a `🔊 Audio` / `🔊 Áudio` Rem among its first children), the popup offers **Update the audio under this Rem**, ticked by default. Generate (now labelled **Update audio**) then keeps every part of the old recording whose lines the script still says word for word, and speaks anew only the lines that changed or are new. The line under the checkbox says what it keeps, what it speaks and what that costs, next to the cost of speaking it all again:

> **Update the audio under this Rem**: keeps 12 of its 14 parts (4 min 10 s), speaks 3 anew (3 lines) in its voice (Kore) · ~US$0.004, instead of ~US$0.07 for all of it

- **Same voice, same engine.** The new lines are spoken with the voice and engine of the old audio, so the joins are not heard. The cuts are exact: each part ends where a call of the old recording ended (its [join map](#join-map)).
- **Same Rem.** The new file replaces the old one in the same audio Rem, so its caption, tags, flashcards and children stay. The new file is stored in RemNote first; if that fails, the old audio is left as it was and the updated one is added as a new Rem above it. The old file stays in RemNote's storage, unreferenced.
- **Made now**, not in batch: an update speaks a few lines, so Batch would save little and take long.
- **Literal**: the script is built from the note as always. Lines of unchanged Rems come out the same, so their audio is kept.
- **Adapted**: an AI script written anew would word every line a little differently, and nothing could be kept. Press **Update the script with AI** instead: the AI gets the script the audio says and what changed in the note since, and changes only the lines those changes need. The line next to the buttons says how many of the old lines it kept word for word. Edit the result freely before you update.
- **Summary** audio is not updated: Generate makes a new one.
- Untick the box to generate a new audio instead, as before. It goes above the old one, which you can then delete.

Only audio made with helper version 29 or later carries the map an update needs. For an older audio the popup says so, and Generate adds a new one. Updating needs helper version 30.

### Modes { #modes }

| Mode | What is spoken | AI |
|---|---|---|
| **Literal** | The notes as written, with the [reading rules](#reading-rules). Formulas are skipped (“formula omitted”). | None |
| **Adapted** | Everything in the notes, in the same order, made listenable: formulas and units said in words, abbreviations expanded, foreign terms marked. No content added or dropped. | Writes the script |
| **Summary** | A spoken summary of a [length you set](#summary-length), most important points first. Optional **additional instructions**, e.g. *focus on the definitions* or *end with three questions for me to answer*. | Writes the script |

In **Adapted** and **Summary**, press **Write the script with AI** (`⌘↵`), read the result, edit it if you like, then **Generate**. Formulas are read the way a teacher reads them: subscripts as “V sub A” in English and “V índice A” in Portuguese.

### Long formulas and tables { #long-formulas }

**Simplify formulas and tables too long to follow by ear** (Adapted only) is ticked by default. Untick it to have every formula and table read in full. While it is ticked:

- a formula with an integral, a sum, nested fractions or more than about a dozen symbols is said by what it computes and depends on: *the yaw moment comes out proportional to L squared, times a function of a, times the cosine of omega sub e t*, rather than every limit, `dx` and fraction. Short formulas (*F = m a*) are still read in full;
- a table with more than about four rows of values, or more than about twelve numbers, is said by what it lists against what (ranges and units), the pattern the note gives or the values plainly show, at most three anchor values, and *the other values are in the table*. A short table, and a table of conditions (each row a value and when it applies, up to about ten rows), are still read, row by row as sentences.

Nothing is added that the note does not say. The checkbox, ticked or not, is kept with the note's draft, and it needs the media-bridge helper at version 23 or later (20 to 22 simplify formulas only).

With **Also insert the summary text under the audio** (on by default), a Summary's text is also added under its audio Rem, headed *Summary of this document, written by AI*, with one Rem per line and the foreign terms in italics.

### Which AI writes the script { #which-ai }

Sonnet writes **Adapted**, which only rewords the note, and Opus writes **Summary**, which has to choose what to keep. Each try below is used only when the one before it fails, and the line next to the button says which one wrote the script and why the others failed:

1. **Adapted only:** Sonnet through the Antigravity CLI (`agy`), on your Google plan's quota, so your Claude subscription is kept for the rest ([`agyModel`](#options) changes the model or turns this off).
2. `claude -p` with your Claude subscription, at no per-call charge ([`llmModel`](#options) changes either mode's model).
3. The Anthropic API, when its key is set; the popup then shows the cost (a few cents for a note).

See [Setup](#setup).

### Summary length { #summary-length }

- **Length**: a slider with the share of the note to keep, from 20 % to 80 % of its word count (default **50 %**).
- **at most … min**: a cap, so a long chapter does not give a long summary.

The target is the smaller of the two, and the popup shows it live (*≈ 351 words · about 2 min 27 s*, or *capped* when the maximum wins). Questions you ask for count within it. Models tend to overshoot a word limit: an answer more than 25 % over the target is sent back once to be shortened. The popup then shows *356 words for a target of 351*.

### Drafts are kept { #drafts }

Closing the popup loses nothing. Reopening it on the same Rem brings back the AI-written scripts and your edits to them, the summary options and the mode you used. A hand edit of the Literal script comes back only while the note is unchanged. When the note changed after an AI script was written, the popup says so: press **Rewrite with AI** to include the changes. Drafts are kept on this computer (the plugin's local storage, not synced), for the 30 Rems used most recently.

## Add pronunciation { #pronunciation }

**Add pronunciation (Extra Card Detail)** (`pron`) gives a flashcard its spoken version, with no popup:

1. In the editor, put the cursor in the Rem or select several. **In the queue, it acts on the card on screen** (or on the Rem selected in the previewer).
2. Run **Add pronunciation**. It reads only the Rem itself, front then back, **not its children**, with the same [reading rules](#reading-rules): a cloze is read whole, a reference by the text it shows, pins are skipped. A **descriptor** is read [with its concept](#pronunciation-descriptors).
3. A few seconds later the audio **plays**, and it is added as the Rem's first child, captioned 🔊, with the **Extra Card Detail** powerup. It shows when the answer is revealed and makes no card of its own. **In the queue it does not play from the command**: the queue plays a card's Extra Card Detail audio itself, and both would overlap.

Pronunciations are kept apart from Read aloud's audios: they get the plugin's **Pronunciation** powerup (not the tag of *Read Aloud: Tag for Audio Rems*), whose pill shows a speaking-head icon instead of its name, and their bullet becomes that icon, in the editor and in the queue's *Extra details* (when a card has a single Extra Card Detail, which RemNote shows without a bullet, the icon takes the bullet's place; the 🔊 caption is written in brown text, which does not show on the emoji, so the queue can recognise it). The helper keeps their copies in a folder of their own, `pronunciations` inside the audio folder.

The engine is the one the popup would suggest (Gemini TTS when its key is set; Azure for English text with 3 or more marked Portuguese terms), with a random voice. A card costs a fraction of a cent. With several Rems selected, each gets its audio, and none plays.

### Descriptors are read with their concept { #pronunciation-descriptors }

A descriptor alone says little (*refere-se a que camada?*), so its pronunciation starts with the Rem it describes: the first parent that is **not** a descriptor (its concept, whether or not it is marked as one), then any descriptors in between, front only, then the card itself, front and back. For the descriptor *refere-se a que camada?* under the concept **Brake holding capacity**, the audio says “Brake holding capacity. Refere-se a que camada? Refers to the first layer on the drum.”

**The language of a short card.** A single word gives no clue, so an undecided side takes the language of the other side, then of the Rem's parents (for a concept or descriptor read before the card, the language of the Rems above it). A side that is all in *italics* in a note of the other language is read in that other language: *fairway* on the front of a card in Portuguese notes is pronounced in English, and *hidrovia* on its back in Portuguese.

**Playback.** The audio plays inside RemNote. If the app refuses to start it on its own, the helper plays it on the computer instead (with `ffplay`, which comes with ffmpeg, or `afplay` on macOS). The stored audio Rem plays like any other.

## Engines and costs { #engines }

The popup lists every engine with its own estimate, and greys out those whose key is not set (“no key”). It preselects a suggestion; any available engine can be picked instead.

| Engine | Key(s) in the helper's `.env` | Notes |
|---|---|---|
| **Gemini TTS** | `GEMINI_API_KEY` | Gemini 3.8 Flash TTS through the Gemini API ([Google AI Studio](https://aistudio.google.com/apikey) key). Suggested first, and the only engine with [Batch](#batch) (half price), ticked by default. |
| **Gemini TTS (Google Cloud)** | `GOOGLE_CLOUD_API_KEY` (optional `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`) | The same model through Vertex AI, billed to a Google Cloud billing account (and its credits). Suggested only when `GEMINI_API_KEY` is not set. Each call gets its locale (`pt-BR` or `en-US`), as through the Gemini API. No Batch: Vertex AI's batch prediction has no TTS model. |
| **Azure multilingual** | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Voice `en-US-AndrewMultilingualNeural`. The only engine that switches language **inside a sentence**. Suggested for scripts with 3 or more Portuguese terms marked inside English lines when **Gemini + Azure** is not available. English terms in Portuguese lines do not count: Gemini reads them well, while Portuguese words in an English sentence come out Spanish or English. |
| **Gemini + Azure (mixed)** | `GEMINI_API_KEY` (or `GOOGLE_CLOUD_API_KEY`) and the Azure keys | Azure reads only the English lines with Portuguese terms; Gemini reads the rest. Suggested for scripts with 3 or more Portuguese terms in English lines. See [below](#mixed). |
| **ElevenLabs** | `ELEVENLABS_API_KEY` | Your account's voices, by first name. Suggested only when no other engine has a key. |

Gemini and ElevenLabs speak one language per call: a marked foreign term is read in its line's language, and the popup says so when the script has any.

### Gemini + Azure (mixed) { #mixed }

A long note often has only a few English lines with Portuguese words in them: a *Parallels in the bibliography* section naming *A manobrabilidade do navio no século 21*, a term like *calado aéreo*. Gemini would read those words in Spanish or English, and Azure would read the whole note in its own voice. **Gemini + Azure** splits the script line by line:

- an English line with a Portuguese term marked in it goes to **Azure**, which switches language mid-sentence;
- every other line, Portuguese quotes and English lines alike, goes to **Gemini** (through the Gemini API, or on Google Cloud when only that key is set), in the voice you pick.

So the note keeps the Gemini voice and only those lines change to Andrew; the popup says how many (*3 English lines with Portuguese terms read by Azure (Andrew), the rest by Gemini: two voices*). The estimate prices each part at its own engine's rate, Gemini's lines are [checked](#checked) as usual, and the audio's caption names both voices (*Charon + Andrew*). It is suggested instead of Azure whenever both keys are set; `mixedAzureTerms` in [`tts.json`](#options) sets how many Portuguese terms a line needs to go to Azure (default 1).

### Batch: half price, but slower { #batch }

With **Gemini TTS** picked, a **Batch (half price, slower)** checkbox sits beside it, ticked by default. Generate then sends the script through the Gemini API's [Batch Mode](https://ai.google.dev/gemini-api/docs/batch-mode): the same model and voices at half the price, but Google answers when it can, usually within minutes, sometimes hours (its target is 24 h). The popup closes, a notice says the script went to Google, and another says when the audio is in, as the first child of the Rem. Untick Batch to have the audio now, at the full price; the choice is remembered on the device. The estimate shows the batch price while it is ticked.

The wait survives restarts: the helper keeps the task on disk (`~/.remnote-media-bridge/tts-batch/`) and picks it up again when it starts, and RemNote picks up the jobs it was waiting for when it reloads (on the same device). Keep the helper running until the audio comes in; a finished task is kept a week, so a RemNote that was closed still gets it.

The script is cut into shorter calls than call by call (400 characters, as Gemini skips more of a long one), and every take is [checked](#checked) as usual. A take that fails gets one more batch round, as two halves when it can be cut; after that the best take is used, its problem listed on the notice. Only a call with no take at all is made at once, at the full price (Azure reads one Gemini refuses each time). Batch needs helper version 27.

Prices checked in November 2026 (the helper's `tts.py` holds them; check your provider's current prices):

| Engine | Billing | A 5-minute Portuguese note |
|---|---|---|
| Gemini TTS (either way) | US$9 per million audio tokens, 25 per second of speech, until 31 Dec 2026; US$18 from 2027. Pauses are free. | ~US$0.07 (0.14 in 2027) |
| Gemini TTS, Batch | Half: US$4.50 per million audio tokens until 31 Dec 2026, US$9 from 2027 (`geminiBatchUsdPerMTokens` overrides) | ~US$0.035 (0.07 in 2027) |
| Azure | US$15 per million characters, **including the SSML markup** (the helper keeps it short) | ~US$0.09 |
| ElevenLabs | Credits from your monthly plan; the estimate assumes ~US$0.20 per 1,000 characters | ~US$0.80 |

Durations are estimated from the word count at each engine's measured speaking rate (Gemini about 143 words a minute).

### Gemini's audio is checked { #checked }

Gemini TTS is a generative model, and now and then it does not just read: it goes on past the end of the text with sentences of its own, loops on a phrase, or skips a clause. Long calls and repeated passages make this likelier. So the helper:

- sends Gemini **short calls** (about 600 characters), and never two copies of the same passage in one call;
- **transcribes each call** on your Mac with a local [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (`brew install whisper-cpp`, and the speech model that [Incremental Video](Incremental-Video.md#setup) transcripts use, in `~/.incremental-remnote/ai-ocr/whisper/`), and compares it with the script, numbers (written in digits or in words, in English or Portuguese) and British or American spellings counted as the same. Notation counts as the same too: letters said one by one and the acronym whisper writes ("P A P" / "PAP"), figures read digit by digit ("zero oito zero zero" / "0800"), "ponto" or "point" inside a number ("3.3"), ordinals ("quinto" / "5º") and currency ("dólares" / "US$"). A figure read wrong is not caught, as whisper's notation hides it;
- **makes the call once more** (two takes in all) only for what spoils listening: 10 or more words in a row added (text of its own, a loop), 15 or more in a row missing (a whole sentence dropped), about a quarter of the words added or missing in all, or a length far off the text's (a take whose words all match may run up to twice the expected length plus 5 s: lists of acronyms and figures are read slowly). A misheard name or a lost word passes: every take is paid, a rejected one too. A take that fails is first transcribed a second time without whisper's voice-activity model, which sometimes drops a stretch the take did say, and the better of the two readings counts. The best take is kept;
- **says so on the notice**: a call whose best take still had a problem, a call Gemini refused and Azure read instead, and re-takes that cost 10 % or more over one take per call. This holds for every audio and pronunciation, batch or not.

Without whisper, only the length of each call is checked. A redone call is paid again, so an audio may cost a little more than estimated. Azure and ElevenLabs read the text as written and are not checked.

### Each audio knows how it was made { #join-map }

An audio is made in calls, each a few lines of the script, joined with a short silence between them. Since helper version 29, every mp3 carries a **join map** in its own tags. The map holds the script it says and, for each call, the script lines it says and where it starts and ends in the mp3. Because the map is inside the file, it travels with it into RemNote, into the copy in `audioHome`, and into any copy you make. Players ignore it.

The map is what lets [an update](#update) speak anew only the lines a change touches and keep the rest of the recording. A boundary between two calls is a clean place to cut: no guessing, no word cut in half. Since version 30 the map also keeps the note's outline the script was written from, so **Update the script with AI** can show the AI exactly what changed in the note. A [corpus provider](Corpus-Provider.md)'s reader that uses this script for its book audio patches its audio the same way. Audio made before version 29 has no map. Editing an mp3 elsewhere (encoding it again) drops it.

To see an audio's map:

```bash
python3 tts.py joins note.mp3
```

## Reading rules { #reading-rules }

| In the notes | Read aloud as |
|---|---|
| The tree | In order, depth first, collapsed children included. A Rem with a back is read *front: back*. |
| Rem references | The text the reference shows (the alias, when it points at one). |
| Pins (📌 references to highlights), tags, property Rems (*Next Rep Date*, *Priority*…), powerup slots | Skipped. |
| Images, audio, video, drawings, embeds, code | Skipped silently (the popup counts what was skipped). |
| Notices that an audio was made by AI (*Audio gerado por IA, apenas para introduzir a matéria.*, *AI-generated audio…*) | Skipped, when the notice ends its line and starts the Rem or follows a dash or colon. A Rem whose notice sits right above an audio is left out whole, title included (*PP 8A Como ventos e ondas fecham portos — Audio gerado por IA…*). A sentence that only talks about AI audio is still read. |
| Tables | “Table omitted.” |
| Formulas | Literal: “formula omitted”. Adapted and Summary: said in words. |
| Portals | Their Rems, once. A Rem's expanded **References** (the Rems that link to it, which RemNote lists in a portal under it), search portals and embedded queues are skipped. |
| A descriptor you start on | Its concept first (front only), then any descriptors in between, then the Rem and its children, as [Add pronunciation](#pronunciation-descriptors) reads one. The audio is still named after the Rem. |
| Bold, italic, links, page numbers, emoji, arrows | Formatting dropped; `p. 12` is read “page 12”, `kN` “kilonewtons” (and the Portuguese equivalents). |
| Italic words in the other language | Marked as foreign terms (for example `<en>fairway</en>` in a Portuguese line), so Azure pronounces them in their own language. Acronyms are never marked. |
| *fora do edital* in an English line (a passage the exam does not ask for) | Said in English, *out of the exam syllabus*, in the line's own voice; a Portuguese line keeps *fora do edital*. The helper makes the swap even in a script you edited by hand. |

### Quotations and references { #quotations }

These apply to the scripts the AI writes (**Adapted** and **Summary**), with the helper at version 32 or later:

| In the notes | Read aloud as |
|---|---|
| The first quotation of a book | Introduced by the book's or author's name: *Nayak says:*, *Nas palavras do Mesquita:*. |
| Another quotation of the same book, after some words of your own | Introduced shortly: *The circular also says:*, *From the same book:*, *Mesquita também diz:*. |
| Another quotation of the same book, right after the first | Read straight on, with no introduction. |
| A quotation after one of another book | Introduced by the full name again. |

If the AI repeats a full name all the same, the helper shortens it, for the names it knows from `tts.json` ([`names` and `spokenAs`](#options)). When you [update an audio](#update), the lines kept from the old script stay as they are, so their audio is reused.

A reference with a respelling in `spokenAs` is said with its kind and subject, and only once: with `"A.601(15)": "Resolution A 601, on Manoeuvring Information"`, both *A.601(15)* and *Resolution A.601(15)* are read "Resolution A 601, on Manoeuvring Information". This part holds for every mode and for [Add pronunciation](#pronunciation).

**The AI's own remarks** ("Wait — I must output only the script", "Corrected script:") are looked for in every script it writes. A script that holds one is written again, up to twice; if the remark stays, the popup says so and no script is offered. Words the note says itself do not count.

### The script format { #script-format }

The script in the popup is plain text, one idea per line:

| Mark | Meaning |
|---|---|
| `[pt]` at the start of a line | The line is in Portuguese (a line without it is English). |
| `<en>term</en>` / `<pt>termo</pt>` | A foreign term inside a line. |
| `[pause]` alone on a line | Time to answer: the question on the line before, the answer on the line after. The pause lasts 5 s or more, longer for longer answers; `[pause 8]` sets 8 s. |

Anything an engine would read out wrongly (markdown, LaTeX, links, page numbers, other brackets) is listed in red under the script, and **Generate** stays off until it is fixed.

## Setup { #setup }

1. The [Local Media Bridge](Local-Media-Bridge.md#setup) setting on and its helper running, **version 12 or later** (`python3 media_bridge.py status`). After updating the plugin, restart the helper; the command says so when it is too old.
2. **ffmpeg** on the computer (`brew install ffmpeg` on macOS): the helper uses it to join the parts into one mp3.
3. At least one engine's key, in a `.env` file the helper reads (one `NAME=value` per line). Either put it at `~/.remnote-media-bridge/.env`, or point the helper at an existing file with `~/.remnote-media-bridge/tts.json`:

    ```json
    {"envFile": "~/path/to/.env", "audioHome": "~/path/to/audios"}
    ```

    The helper reads the keys on every request, so a new key works without a restart. Keys never go into the plugin's settings, which RemNote syncs in plain text.

4. For **Adapted** and **Summary**:
    - for Adapted, optionally the Antigravity CLI `agy` (`brew install --cask antigravity-cli`, then run `agy` once to sign in);
    - the [Claude Code](https://claude.com/claude-code) command `claude`, signed in with your Claude subscription; and/or
    - `ANTHROPIC_API_KEY` in the same `.env`, with the `anthropic` package installed in the Python that runs the helper (`python3 -m pip install anthropic`).

**Google Cloud key:** in the Google Cloud console, pick the project whose billing account you want charged, enable the **Vertex AI API** (APIs & Services → Library), then create an API key under APIs & Services → Credentials. If it offers to authenticate through a service account, accept and give that account the *Vertex AI User* role. Restrict the key to the Vertex AI API.

### Options in `tts.json` { #options }

| Key | Default | What it sets |
|---|---|---|
| `envFile` | — | The `.env` file with the keys. |
| `audioHome` | `~/.remnote-media-bridge/audio` | Where a copy of every script and mp3 is kept, as `<subject>_<remId>.txt` / `.mp3`. |
| `pronunciationHome` | `<audioHome>/pronunciations` | Where the copies of [pronunciations](#pronunciation) go. |
| `geminiVoices` | 14 voices | The Gemini voices offered (and drawn from, when the voice is left on *Random*). |
| `geminiModel`, `vertexModel` | `gemini-3.8-flash-tts` | The Gemini TTS model. |
| `azureVoices` | `["en-US-AndrewMultilingualNeural"]` | The Azure voices offered. |
| `elevenModel` | `eleven_multilingual_v2` | The ElevenLabs model. |
| `mixedAzureTerms` | `1` | How many Portuguese terms an English line needs to go to Azure in [Gemini + Azure](#mixed). |
| `spokenAs` | `{"pt": {"IMO": "Imo"}}` | How a word, an acronym or a reference is said, by language: `{"en": {"MSC.1/Circ.1580": "Circular MSC 1580, on DP Systems"}}`. The script keeps what is written; only the voice gets the respelling. A reference written as *kind name, on subject* (*sobre* in Portuguese) also follows the rules of [Quotations and references](#quotations). |
| `names` | — | The books and people your notes cite, by language, with the gender the script should use and what each one is: `{"pt": {"Mesquita": "Mesquita: masculino (o autor)"}}`. Only the names found in the note are given to the AI. |
| `llmModel` | `claude-sonnet-5-5` for Adapted, `claude-opus-5-5` for Summary | The Claude model (CLI and API): one model for both modes, or `{"adapted": …, "summary": …}`. |
| `agyModel` | `claude-sonnet-5-5-medium` for Adapted, none for Summary | The model tried first through Antigravity (see `agy models`), in the same shape; `""` or `null` skips Antigravity for that mode. |
| `geminiUsdPerMTokens`, `elevenUsdPerMChars` | list prices | Your own prices, for the estimates. |
| `verifySpeech` | `true` | `false` turns off the [check of Gemini's audio](#checked). |
| `whisperCli`, `whisperModel`, `whisperVadModel` | `whisper-cli` on the PATH, the AI helper's models | The transcriber used for the check. |

To change what the AI is asked to do, put your own instructions in `~/.remnote-media-bridge/read-aloud-summary.md` or `read-aloud-adapted.md`. They replace that mode's task; the rules of the script format are always added.

### From a terminal { #cli }

The engine is `scripts/media_bridge/tts.py`, which also works on its own with a script file:

```bash
python3 tts.py script.txt --plan                       # engines, estimate; no cost
python3 tts.py script.txt --engine azure --out note.mp3
python3 tts.py script.txt --batch work/ --out note.mp3  # Batch Mode; run again with work/ to resume
python3 tts.py joins note.mp3                          # the audio's join map: its script, where each call sits
python3 spoken_script.py outline.md --mode summary --lang pt --words 350
```

## Troubleshooting { #troubleshooting }

- **The command is not in the omnibar:** turn on **Local Media Bridge**. Turning the setting off hides the command from the next reload.
- **The popup still says `claude -p` after updating the helper:** an older helper is still running and answering. `pgrep -fl "media_bridge.py serve"` should show one process; stop any other, and the one started at login takes over.
- **“The media-bridge helper … is version N”:** restart the helper (`curl -X POST localhost:3460/shutdown`, then `launchctl kickstart -k gui/$(id -u)/com.incrementalremnote.media-bridge` when it runs at login).
- **Every engine shows “no key”:** the helper did not find the `.env`. Check `envFile` in `tts.json`, and the variable names above.
- **Portuguese spoken with a Spanish or English accent:** the line is missing its `[pt]` mark, or the engine read a marked term in the line's language (choose Azure for an English text with many Portuguese terms).
- **The notice never came:** the audio is made in the window where you pressed Generate, and reloading RemNote while it runs drops the job. The helper still keeps its copy of the mp3 in `audioHome` (see [Options](#options)), so you can add that file by hand instead of paying for it again.
- **A summary is cut off or too long:** lower the slider or the maximum, or press **Rewrite with AI**.
- **The audio says things the notes do not, repeats itself or skips a sentence:** that is Gemini improvising (see [Gemini's audio is checked](#checked)). Without whisper on this Mac the helper cannot catch it: install it, or generate again.
