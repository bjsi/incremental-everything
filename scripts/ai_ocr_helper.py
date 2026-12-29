#!/usr/bin/env python3
"""
AI transcription helper for Incremental RemNote PDF highlights (prototype).

A RemNote plugin runs in a sandboxed iframe and cannot start programs, so it
POSTs a highlight's geometry here. This helper renders exactly that region of
the PDF, hands the image to the user's own `claude` CLI (their subscription —
no API key involved) and returns KaTeX/markdown-ish markup for the plugin to
write back as rich text.

It also locates quotes in a PDF (`/locate`), so the plugin can pin a passage's
source highlight without the user selecting it. When no source is open, it can ask
an optional source finder, a program of the user's that knows their books, which
book a quote comes from and which RemNote PDFs to try (`/find-source`; see
source-finder.json below).

For YouTube videos it grabs the exact frame at a given time (`/video-frame`,
with yt-dlp and ffmpeg: the plugin's player can't be captured from inside
RemNote) and transcribes a grabbed frame into an outline (`/video-transcribe`).
It also fetches a video's captions (`/video-transcript`, with yt-dlp), which
the plugin turns into transcript Rems for a whole video or an extract. When a
video has no captions, or on request, it transcribes the audio itself with
whisper.cpp, on this Mac. YouTube's automatic captions can be tidied up by
Claude (`/transcript-tidy`): punctuation, sentences, key terms in bold. And
Claude names a Video Extract from its transcript (`/extract-title`).

It also archives review history (`/history/scan`, `/history/ghosts`,
`/history/status`, see history_archive.py): every few hours it copies the reps of
each knowledge base it has heard from out of remnote.db, read-only, so the
Study Dashboard can keep counting the reps of Rems deleted since.

It also runs one Claude turn for the plugin's AI features (`/run`: a system prompt
and text in, a reply or a validated JSON object out), e.g. Check Statement's verdict.

It also searches a knowledge base (`/search`, see rem_search.py): an Anki-style
query (AND, OR, NOT, phrases, in:, tag:, is:, prop:…) run on remnote.db, read-only,
because RemNote's own search only ever ORs the words. Keys beyond plain text use the
helper's own index of the knowledge base (rem_index.py, ~/.incremental-remnote/search/).

Every POST route needs the pairing token (below): any web page open in the browser
can reach a localhost port, and only the plugin knows the token.

    python3 scripts/ai_ocr_helper.py          # listens on 127.0.0.1:3457
    python3 scripts/ai_ocr_helper.py --pairing-token   # prints the token to paste in the plugin

Requires PyMuPDF (`pip install pymupdf`) and a logged-in `claude` CLI; video
frames also need `brew install yt-dlp ffmpeg`. Transcribing audio needs
`brew install whisper-cpp` and a model in ~/.incremental-remnote/ai-ocr/whisper/
(see WHISPER_MODEL below).

Environment:
    IR_AI_PORT      port (default 3457)
    IR_AI_MODEL     claude model alias (default sonnet)
    IR_AI_ORIGINS   comma-separated allowed Origin headers; unset = allow all
                    (and log each Origin so it can be pinned)
    IR_SOURCE_FINDER  command of the source finder for /find-source, split like a
                    shell line (overrides source-finder.json)
    IR_CORPUS_PROVIDER  command of the corpus provider for /corpus and /find-source
                    (overrides corpus-provider.json; docs/Corpus-Provider.md)
    IR_WHISPER_MODEL  path of the whisper.cpp model (default whisper/ggml-large-v3-turbo-q5_0.bin)

Files live in ~/.incremental-remnote/ai-ocr/:
    search-prompt.md  how Claude turns a plain-language request into a search query
                    (Search & Browse's ✨ AI), re-read per request
    pairing-token   the secret the plugin sends with every POST (created on first start,
                    readable only by you; delete it and restart to make a new one)
    prompt.md       the transcription instructions — edit freely, re-read per request
    source-finder.json  optional: {"command": ["python3", "/path/to/finder.py"]}, the
                    program /find-source runs (JSON on stdin and stdout; the contract
                    is in docs/Source-Pins.md, "Writing a source finder")
    corpus-provider.json  optional: the same for a corpus provider, which answers
                    /corpus {op, …} as well (docs/Corpus-Provider.md); used instead
                    of source-finder.json when both exist
    video-prompt.md the same for video frames
    transcript-prompt.md  how Claude tidies YouTube's automatic captions
    extract-title-prompt.md  how Claude names a Video Extract from its transcript
    video-transcripts/    fetched captions and audio transcripts, per video
    video-audio/          downloaded audio, kept for a week
    whisper/        the whisper.cpp model, and the optional VAD model that skips silence
    requests.log    one JSON line per request (includes the raw highlight Data)
    crops/          the last image sent for each highlight
    pdf-cache/      downloaded PDFs
    video-frames/   grabbed video frames
"""
import base64
import difflib
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pymupdf

try:
    import history_archive  # history_archive.py, downloaded next to this file
except ImportError:  # an older install with this file only: everything but the history routes works
    history_archive = None
try:
    import rem_search  # rem_search.py + rem_index.py, downloaded next to this file (needs history_archive.py)
except ImportError:
    rem_search = None
try:
    import rem_browse  # rem_browse.py, for the plugin's Search & Browse popup
except ImportError:
    rem_browse = None
try:
    import rem_search_ai  # rem_search_ai.py, plain language → a search query, with Claude
except ImportError:
    rem_search_ai = None

PORT = int(os.environ.get('IR_AI_PORT', '3457'))
MODEL = os.environ.get('IR_AI_MODEL', 'sonnet')
ALLOWED_ORIGINS = {o.strip() for o in os.environ.get('IR_AI_ORIGINS', '').split(',') if o.strip()}

HOME = Path.home() / '.incremental-remnote' / 'ai-ocr'
TOKEN_FILE = HOME / 'pairing-token'
# Routes that hand out the knowledge base's content: only a caller with the token.
# Every POST route needs the pairing token (X-IR-Token): the helper listens on localhost and
# allows any Origin, so without it any web page open in the browser could run OCR on the
# user's Claude account, read files of the knowledge base (/source) or query the corpus
# provider. GET / (status) and GET /media/ (no CORS: pages cannot read it) stay open.
TOKEN_ALL_POST_ROUTES = True
TOKEN_HEADER = 'X-IR-Token'
PDF_CACHE = HOME / 'pdf-cache'
CROPS = HOME / 'crops'
LOG = HOME / 'requests.log'
PROMPT_FILE = HOME / 'prompt.md'
VIDEO_PROMPT_FILE = HOME / 'video-prompt.md'
VIDEO_FRAMES = HOME / 'video-frames'
VIDEO_TRANSCRIPTS = HOME / 'video-transcripts'
VIDEO_AUDIO = HOME / 'video-audio'
TRANSCRIPT_PROMPT_FILE = HOME / 'transcript-prompt.md'
EXTRACT_TITLE_PROMPT_FILE = HOME / 'extract-title-prompt.md'
WHISPER_DIR = HOME / 'whisper'
# large-v3-turbo, 5-bit: 574 MB, close to large-v3's accuracy at several times
# its speed. https://huggingface.co/ggerganov/whisper.cpp
WHISPER_MODEL = Path(os.environ.get('IR_WHISPER_MODEL') or WHISPER_DIR / 'ggml-large-v3-turbo-q5_0.bin')
# Silero voice activity detection: skips silence and music, where Whisper
# otherwise makes words up, and halves the time. Used when present.
# https://huggingface.co/ggml-org/whisper-vad
WHISPER_VAD_MODEL = WHISPER_DIR / 'ggml-silero-v5.1.2.bin'

DPI = 220
# PDF points of margin around the highlight box. Vertical is larger: a line's
# selection box stops at the text baseline area, while fraction denominators and
# subscripts of display formulae hang below it.
PAD_X, PAD_Y = 6, 14

DEFAULT_PROMPT = r"""Extract text from the images I provide. Do not acknowledge the request, do not comment, and do not ask questions: output the transcription, marked up as below, and nothing else.

The output goes into a single RemNote rem. Never break lines inside a paragraph; separate paragraphs, and set each display formula apart, with one blank line.

Formulae, in KaTeX:
- inline (inside a sentence): $x$
- display (on its own line in the image): $$x$$
- numbered equations use \tag with the number shown in the image
- ALWAYS write a formula containing \tag as display ($$...$$). KaTeX renders \tag only in display mode; written inline it fails and shows the raw source in red.
- words inside formulae are enclosed in \text{} for better rendering.

Lists: keep each item's own marker exactly as printed (•, –, 1., a), …), one item per line, separated by a single line break — no blank line between items. Never use markdown list syntax (* or - as a bullet): write the printed marker itself, e.g. "• geometrical similarity;".

Emphasis — the reader skims these Rems later, so bold only what they must not miss:
- In each paragraph, put its key term in **bold**, even when the page does not emphasise it: the term a sentence defines or introduces, or the concept the paragraph is mainly about. Usually one per paragraph, two when the paragraph has two central concepts, never more than three.
- Bold nothing else. Not every technical or relevant word: not ordinary nouns, adjectives or adverbs, quantities, numbers, units, names, examples, or terms that only appear in passing. In a definition (glossary entry, "X is …"), bold the term defined, not the words that explain it.
- Bold a term once, where it is introduced; do not bold it again later in the same Rem.
- Each bold is a word or a short phrase, never a whole sentence. A list counts as one paragraph.
- Keep the emphasis the page itself prints, beyond these limits: italics as *italic*, bold as **bold**.
- An emphasised phrase may contain a formula (**state variables $x_i$**), but never put ** or * inside a formula's $...$.

Use no other markup: no headings, no code, no links.

If part of the image is illegible, transcribe what you can and mark the gap inline as [illegible].
"""


DEFAULT_VIDEO_PROMPT = r"""Extract the text shown in a frame of a video: a lecture slide, a document or screen being shown, a whiteboard, a diagram. Do not acknowledge the request, do not comment, and do not ask questions: output the outline described below and nothing else.

The output becomes a RemNote outline, one rem per line:
- Start every line with "- ".
- Nest a line under the one it belongs to by indenting it two spaces per level: a slide's title at the top level, its bullets one level down, their sub-bullets one more. Follow the structure the frame shows; do not invent hierarchy.
- One line per paragraph or list item; never break a line inside a sentence.
- Keep the frame's own numbering and lettering (1., a), …) as part of the line's text.
- Tables: a line naming the table, then one nested line per row, cells separated by " | ".
- Diagrams and charts: transcribe their labels; when the labels alone would not make sense, add one line in *italics* saying what the figure shows.

Leave out what is not content: logos, watermarks, the video player's controls, subtitles burnt into the picture.

Formulae, in KaTeX:
- inline: $x$
- a formula set on its own line in the frame: its own outline line, written $$x$$
- numbered equations use \tag with the number shown, and are always written as $$...$$
- words inside formulae are enclosed in \text{}.

Emphasis, since the reader skims these rems later — bold only what they must not miss:
- Put the key terms in **bold**, even when the frame does not emphasise them: the term a line defines or introduces, or the concept the slide is mainly about. At most one per line.
- Bold nothing else. Not every technical or relevant word: not ordinary words, quantities, numbers, units, names, examples, or terms that only appear in passing. Bold a term once, where it is introduced.
- Each bold is a word or a short phrase, never a whole sentence.
- Keep the frame's own emphasis, beyond these limits: italics as *italic*, bold as **bold**.
- Never put ** or * inside a formula's $...$.

Use no other markup: no headings, no code, no links.

If part of the frame is illegible, transcribe what you can and mark the gap as [illegible]. If the frame shows no text at all, output exactly: [no text]
"""


DEFAULT_TRANSCRIPT_PROMPT = r"""Clean up passages of a speech transcript made by YouTube's automatic speech recognition. The input is a JSON array of consecutive passages. Do not acknowledge the request, do not comment, and do not ask questions: output a JSON array of strings and nothing else.

- Return exactly as many strings as you received, in the same order: the cleaned version of each passage at the same position. Never merge, split, move or drop passages, even when a sentence runs on from one passage into the next.
- Add punctuation and capitalisation, and split run-on speech into sentences.
- Correct a word only when the recognition clearly got it wrong and the context makes the intended word certain (names, technical terms). Otherwise keep the speaker's own words, in their language: never translate, summarise or rephrase.
- Drop filler sounds that carry no meaning.
- Keep a time marker at the start of a passage, such as [12:34], exactly as it is.
- Each passage stays one paragraph: no line breaks. Where YouTube marks a change of speaker with ">>", start the new speaker's words with an em dash (—) instead.
- Put the passage's key terms in **bold**: the term the speaker defines or introduces, or the concept the passage is mainly about. Usually one or two per passage, never more than three. Bold nothing else: not every technical or relevant word, nor quantities, numbers, names, examples or terms mentioned in passing. Each bold is a word or a short phrase, never a whole sentence. Use no other markup.
"""

DEFAULT_EXTRACT_TITLE_PROMPT = r"""Give a title to an excerpt of a video, from its transcript. Do not acknowledge the request, do not comment, and do not ask questions: output the title and nothing else, on one line.

- Write it in the transcript's language, never translated.
- Say what this excerpt is about specifically: its topic, claim or example, as a reader skimming a list of excerpts of the same video would need to tell them apart. Never a generic label such as "Introduction" or "Continuation".
- At most 10 words. No quotation marks, no final full stop, no markup, and no phrasing such as "In this excerpt" or "The speaker".
- The video's title, when given, is context only: don't repeat it.
- The transcript may come from speech recognition and contain errors; rely on what is clear.
"""


def log(entry):
    with open(LOG, 'a') as f:
        f.write(json.dumps(entry, ensure_ascii=False) + '\n')


def prompt():
    if not PROMPT_FILE.exists():
        PROMPT_FILE.write_text(DEFAULT_PROMPT)
    return PROMPT_FILE.read_text()


def extract_title_prompt():
    if not EXTRACT_TITLE_PROMPT_FILE.exists():
        EXTRACT_TITLE_PROMPT_FILE.write_text(DEFAULT_EXTRACT_TITLE_PROMPT)
    return EXTRACT_TITLE_PROMPT_FILE.read_text()


def video_prompt():
    if not VIDEO_PROMPT_FILE.exists():
        VIDEO_PROMPT_FILE.write_text(DEFAULT_VIDEO_PROMPT)
    return VIDEO_PROMPT_FILE.read_text()


def transcript_prompt():
    if not TRANSCRIPT_PROMPT_FILE.exists():
        TRANSCRIPT_PROMPT_FILE.write_text(DEFAULT_TRANSCRIPT_PROMPT)
    return TRANSCRIPT_PROMPT_FILE.read_text()


def find_tool(name):
    # launchd and GUI launches carry a minimal PATH, so check Homebrew's spots too.
    for candidate in [shutil.which(name), f'/opt/homebrew/bin/{name}', f'/usr/local/bin/{name}']:
        if candidate and Path(candidate).exists():
            return str(candidate)
    return None


def find_claude():
    # launchd and GUI launches carry a minimal PATH, so check the usual install spots too.
    found = shutil.which('claude')
    for candidate in [found, Path.home() / '.local/bin/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude']:
        if candidate and Path(candidate).exists():
            return str(candidate)
    return None


def ssl_context():
    """python.org builds of Python ship without trusted certificates until their
    "Install Certificates" step is run, so HTTPS downloads fail. Use certifi's
    bundle when it is installed; otherwise the default context."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


LOCAL_FILE = '%LOCAL_FILE%'
REMNOTE_FILES_URL = 'https://remnote-user-data.s3.amazonaws.com/'
REMNOTE_DATA = Path.home() / 'remnote'
# The knowledge base the current request comes from, set per request thread in
# do_POST. Local copies are looked up only in that KB's folder: another KB's
# folder is not the user's current collection, and vanishes when it is deleted.
REQUEST = threading.local()


def fetch(url, suffix):
    """Local path for a file:// URL, else a cached download. The cache key drops
    the query string so re-signed URLs for the same file hit the cache.

    RemNote stores uploads as `%LOCAL_FILE%<name>`, a placeholder for its S3
    prefix; the desktop app keeps the file itself in ~/remnote/remnote-<kbId>/files/,
    one folder per knowledge base."""
    # A PDF's Text Reader HTML is referenced by its full storage URL instead of
    # the placeholder, but the desktop app keeps a local copy under the same name.
    name = None
    if url.startswith(LOCAL_FILE):
        name = url[len(LOCAL_FILE):]
    elif url.startswith('local://'):
        # Newer desktop builds (seen Sep 2026) hand over the local copy's absolute
        # path instead: local://%2FUsers%2F…%2Fremnote-<kbId>%2Ffiles%2F<name>.
        # Only the name is used, so the lookup stays in the requesting KB's folder
        # (falling back to the download) rather than opening a path from the request.
        name = Path(urllib.parse.unquote(url[len('local://'):])).name
    elif url.startswith(REMNOTE_FILES_URL):
        name = urllib.parse.urlsplit(url).path.lstrip('/')
    if name:
        kb_id = getattr(REQUEST, 'kb_id', None)
        if kb_id and re.fullmatch(r'[0-9A-Za-z]+', kb_id) and re.fullmatch(r'[\w.-]+', name):
            local = REMNOTE_DATA / f'remnote-{kb_id}' / 'files' / name
            if local.exists():
                return local
        url = REMNOTE_FILES_URL + name
    if url.startswith('file://'):
        return Path(urllib.parse.unquote(urllib.parse.urlsplit(url).path))
    parts = urllib.parse.urlsplit(url)
    key = hashlib.sha1(f'{parts.netloc}{parts.path}'.encode()).hexdigest()
    path = PDF_CACHE / f'{key}{suffix}'
    if not path.exists():
        tmp = path.with_suffix('.part')
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=120, context=ssl_context()) as resp, open(tmp, 'wb') as out:
            shutil.copyfileobj(resp, out)
        tmp.rename(path)
    return path


# ---------------------------------------------------------------------------
# /ocr — transcribe a highlight's region
# ---------------------------------------------------------------------------

def page_boxes(data):
    """Highlight Data -> [(pageNumber, (x1, y1, x2, y2) as page fractions)].

    RemNote stores each rect in the coordinates of a page viewport whose size is
    saved alongside it (width/height), so dividing by that size gives fractions
    that are independent of the zoom the highlight was made at. `rects` holds one
    box per line and may span pages; `boundingRect` is the fallback."""
    pos = data.get('position') or {}
    rects = [r for r in (pos.get('rects') or []) if r] or [pos.get('boundingRect')]
    boxes = {}
    for r in rects:
        if not r:
            continue
        page = r.get('pageNumber') or pos.get('pageNumber')
        w, h = r.get('width'), r.get('height')
        if not page or not w or not h:
            continue
        box = (r['x1'] / w, r['y1'] / h, r['x2'] / w, r['y2'] / h)
        prev = boxes.get(page)
        boxes[page] = box if not prev else (
            min(prev[0], box[0]), min(prev[1], box[1]), max(prev[2], box[2]), max(prev[3], box[3]))
    return sorted(boxes.items())


def render_crops(pdf_path, boxes, rem_id, extend=None):
    """`extend` names the side where a merged area box ends the highlight: the user
    drew that box, margin included, so no padding there — the image edge is the end."""
    doc = pymupdf.open(pdf_path)
    images = []
    pad_top = 0 if extend == 'above' else PAD_Y
    pad_bottom = 0 if extend == 'below' else PAD_Y
    for page_number, (fx1, fy1, fx2, fy2) in boxes:
        page = doc[page_number - 1]
        size = page.rect
        clip = pymupdf.Rect(fx1 * size.width - PAD_X, fy1 * size.height - pad_top,
                            fx2 * size.width + PAD_X, fy2 * size.height + pad_bottom) & size
        png = page.get_pixmap(clip=clip, dpi=DPI).tobytes('png')
        (CROPS / f'{rem_id}-p{page_number}.png').write_bytes(png)
        images.append(png)
    return images


def bullets_to_markers(text):
    """A markdown `* ` bullet would reach the rich-text converter as the opening
    of an italic run, so write it as the printed bullet character instead."""
    lines = []
    for line in text.split('\n'):
        body = line.lstrip()
        if body.startswith('* '):
            line = line[:len(line) - len(body)] + '• ' + body[2:]
        lines.append(line)
    return '\n'.join(lines)


def transcribe(images, raw_text, extend=None):
    content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png',
                                            'data': base64.b64encode(img).decode()}} for img in images]
    if raw_text.strip() and extend in ('below', 'above'):
        # A text highlight extended by an area box over what the text layer missed.
        start, end = (('its first words', 'the bottom of the image') if extend == 'below'
                      else ('the top of the image', 'its last words'))
        instruction = (
            'The image shows the region of a PDF page around one highlight. The PDF viewer extracted '
            'this text for part of it — its spacing and formulae are garbled, and it misses content '
            'the page\'s text layer does not cover (formulae set as pictures, for instance):\n<raw>\n'
            + raw_text.strip() + '\n</raw>\n'
            f'The highlight runs from {start} to {end}. Transcribe all of it, including everything '
            'the extracted text leaves out.')
    elif raw_text.strip():
        instruction = (
            'The image shows the region of a PDF page around one highlight. The PDF viewer extracted '
            'this text for the highlight — its spacing and formulae are garbled, but its words mark '
            'exactly where the highlight starts and ends:\n<raw>\n' + raw_text.strip() + '\n</raw>\n'
            'Transcribe only that passage: drop anything in the image before its first words or after its last words.')
    else:
        instruction = 'Transcribe the image.'
    content.append({'type': 'text', 'text': instruction})
    markup, model = run_claude(content, prompt())
    return bullets_to_markers(markup), model


def run_claude(content, system_prompt, model=None):
    """One `claude -p` turn on `content` (message content blocks); returns the
    reply text and the model that answered. `model`: an alias (sonnet, opus,
    haiku), MODEL by default."""
    message = json.dumps({'type': 'user', 'message': {'role': 'user', 'content': content}})

    claude = find_claude()
    if not claude:
        raise RuntimeError('claude CLI not found')
    # No --bare: it only accepts ANTHROPIC_API_KEY, never the subscription login.
    # Instead strip everything a transcription does not need: tools, MCP servers,
    # settings files (and so hooks) and session persistence.
    cmd = [claude, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
           '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
           '--model', model or MODEL, '--system-prompt', system_prompt]
    proc = subprocess.run(cmd, input=message + '\n', capture_output=True, text=True, timeout=240, cwd=HOME)
    model = None  # the model the CLI actually resolved the alias to, reported in its init event
    for line in proc.stdout.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get('type') == 'system' and event.get('subtype') == 'init':
            model = event.get('model')
        if event.get('type') == 'result':
            if event.get('is_error'):
                raise RuntimeError(event.get('result') or 'claude reported an error')
            return event.get('result', '').strip(), model
    raise RuntimeError(f'claude exited {proc.returncode}: {proc.stderr.strip()[-400:]}')


# ---------------------------------------------------------------------------
# /locate — find a quote's words on the page
# ---------------------------------------------------------------------------

MIN_SCORE = 0.6       # share of the quote's words that must match
MAX_GAP_TOKENS = 6    # unmatched page words tolerated inside one match
EDGE_TOKENS = 3       # unmatched words at either end of a quote taken back into the match
EDGE_SIMILARITY = 0.5 # ...only when each resembles the quote word it stands for ("5e20" ~ "520")
# Line-end hyphens that split a word across lines: ASCII, soft hyphen (the one
# typeset PDFs usually carry, "pros­" + "seguir"), Unicode hyphen, non-breaking hyphen.
LINE_HYPHENS = ('-', '­', '‐', '‑')
PDF_LOCK = threading.Lock()  # a PyMuPDF document is not safe across threads
_open_pdfs = {}       # path -> (mtime, document, {page index: (words, tokens)})


def open_pdf(path):
    mtime = path.stat().st_mtime
    cached = _open_pdfs.get(str(path))
    if cached and cached[0] == mtime:
        return cached
    entry = (mtime, pymupdf.open(path), {})
    _open_pdfs[str(path)] = entry
    return entry


def norm_token(text):
    return re.sub(r'\W', '', unicodedata.normalize('NFKC', text).lower())


def page_tokens(entry, index):
    """The page's words (x0, y0, x1, y1, text, block, line, word) plus matchable
    tokens, each mapped to the word indices it came from. A word hyphenated
    across a line break becomes one token, so "tur-" + "bulence" matches."""
    cache = entry[2]
    if index not in cache:
        words = entry[1][index].get_text('words')
        tokens = []
        i = 0
        while i < len(words):
            word = words[i]
            text, indices = word[4], [i]
            following = words[i + 1] if i + 1 < len(words) else None
            if text.endswith(LINE_HYPHENS) and following and (following[5], following[6]) != (word[5], word[6]):
                text, indices = text[:-1] + following[4], [i, i + 1]
            token = norm_token(text)
            if token:
                tokens.append((token, indices))
            i += len(indices)
        cache[index] = (words, tokens)
    return cache[index]


def best_span(tokens, quote):
    """(first token, last token, score, matched) of the best match of `quote` in
    `tokens`. Exact first; otherwise the densest cluster of matching blocks, scored
    by the share of quote words matched over the longer of quote and span.

    `matched` is how many of the quote's OWN words matched. It is what to compare
    candidates by: a fuzzy span can stretch over unrelated words to reach a few
    that recur further down, which inflates the span but not `matched`."""
    seq = [t for t, _ in tokens]
    n = len(quote)
    for start in range(len(seq) - n + 1):
        if seq[start:start + n] == quote:
            return start, start + n - 1, 1.0, n
    blocks = [b for b in difflib.SequenceMatcher(None, seq, quote, autojunk=False).get_matching_blocks() if b.size]
    if not blocks:
        return None
    clusters, current = [], [blocks[0]]
    for block in blocks[1:]:
        last = current[-1]
        if block.a - (last.a + last.size) <= MAX_GAP_TOKENS:
            current.append(block)
        else:
            clusters.append(current)
            current = [block]
    clusters.append(current)
    cluster = max(clusters, key=lambda c: sum(b.size for b in c))
    start, end = cluster[0].a, cluster[-1].a + cluster[-1].size - 1
    matched = sum(b.size for b in cluster)
    score = matched / max(n, end - start + 1)
    # The text layer often garbles a quote's first or last token ("5–20%" reads
    # "5e20%"), which leaves it out of the match. Take unmatched edge words back
    # in — but only while each resembles the quote word it stands for. A leading
    # "3." that the source renders as list numbering, not text, must not pull in
    # the last word of the passage before it.
    lead = cluster[0].b
    k = 1
    while k <= min(lead, EDGE_TOKENS) and start > 0 and similar_tokens(seq[start - 1], quote[lead - k]):
        start -= 1
        k += 1
    trail = n - (cluster[-1].b + cluster[-1].size)
    k = 0
    while k < min(trail, EDGE_TOKENS) and end + 1 < len(seq) and similar_tokens(seq[end + 1], quote[n - trail + k]):
        end += 1
        k += 1
    return start, end, score, matched


def similar_tokens(a, b):
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() >= EDGE_SIMILARITY


def locate_quote(entry, quote, page_hint):
    page_count = entry[1].page_count
    wanted = [t for t in (norm_token(w) for w in quote.split()) if t]
    if not wanted:
        return {'found': False, 'reason': 'empty quote'}
    def search(pages, best=None):
        for page_number in pages:
            if not 1 <= page_number <= page_count:
                continue
            words, tokens = page_tokens(entry, page_number - 1)
            span = best_span(tokens, wanted)
            if span and (best is None or span[2] > best[0][2]):
                best = (span, page_number, words, tokens)
                if span[2] == 1.0:
                    break
        return best

    all_pages = range(1, page_count + 1)
    if page_hint:
        # A cited page can be off (printed page labels, a model's slip): search
        # around it first, then the whole document if that finds nothing good.
        best = search([page_hint + d for d in (0, 1, -1, 2, -2)])
        if not best or best[0][2] < MIN_SCORE:
            best = search(all_pages, best)
    else:
        best = search(all_pages)
    if not best or best[0][2] < MIN_SCORE:
        return {'found': False, 'score': round(best[0][2], 3) if best else 0}

    (start, end, score, matched), page_number, words, tokens = best
    first, last = tokens[start][1][0], tokens[end][1][-1]
    page = entry[1][page_number - 1]
    span_words = [{'i': k, 'x1': words[k][0], 'y1': words[k][1], 'x2': words[k][2], 'y2': words[k][3],
                   'line': f'{words[k][5]}-{words[k][6]}', 'text': words[k][4]} for k in range(first, last + 1)]
    return {'found': True, 'page': page_number, 'score': round(score, 3), 'matched': matched,
            'pageWidth': page.rect.width, 'pageHeight': page.rect.height,
            'words': span_words, 'text': ' '.join(w['text'] for w in span_words)}


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------

def handle_ocr(req, entry):
    rem_id = req.get('remId') or 'unknown'
    data = req.get('data')
    data = json.loads(data) if isinstance(data, str) else (data or {})
    raw_text = req.get('rawText') or ''
    extend = req.get('extend')  # 'below' / 'above': a merged area box ends the highlight on that side
    entry.update(remId=rem_id, pdfUrl=req.get('pdfUrl'), data=data, rawText=raw_text[:300], extend=extend)

    image_url = (data.get('content') or {}).get('imageUrl')
    if image_url:
        # Area highlight: RemNote already stored the snapshot.
        images = [fetch(image_url, '.img').read_bytes()]
        raw_text = ''
    else:
        boxes = page_boxes(data)
        if not boxes:
            raise RuntimeError('highlight Data has no usable position')
        if not req.get('pdfUrl'):
            raise RuntimeError('no PDF URL')
        images = render_crops(fetch(req['pdfUrl'], '.pdf'), boxes, rem_id, extend)
        entry['boxes'] = boxes

    markup, model = transcribe(images, raw_text, extend)
    entry.update(model=model, markup=markup)
    return {'markup': markup}


def handle_locate(req, entry):
    if not req.get('pdfUrl'):
        raise RuntimeError('no PDF URL')
    quotes = req.get('quotes') or []
    path = fetch(req['pdfUrl'], '.pdf')
    with PDF_LOCK:
        pdf = open_pdf(path)
        results = [locate_quote(pdf, q.get('quote') or '', q.get('page')) for q in quotes]
        page_count = pdf[1].page_count
    entry.update(pdfUrl=req['pdfUrl'], quotes=[{'quote': (q.get('quote') or '')[:120], 'page': q.get('page')} for q in quotes],
                 results=[{k: r.get(k) for k in ('found', 'page', 'score', 'matched')} for r in results])
    return {'pageCount': page_count, 'results': results}


SOURCE_FINDER_CONFIG = HOME / 'source-finder.json'
CORPUS_PROVIDER_CONFIG = HOME / 'corpus-provider.json'
# A provider run (a semantic search with an LLM rerank) may take this long. Kept under
# the plugin's own wait for find-passages (FIND_TIMEOUT_MS, 180 s in
# src/lib/find_sources/index.ts), so a slow run ends here with a reason instead of
# the plugin giving up at the same moment.
SOURCE_FINDER_TIMEOUT_S = 170
CORPUS_STATUS_TIMEOUT_S = 15


def _command_from(env_name, config):
    """A command (list) from an environment variable or a {"command": …} file, re-read
    per request; None when neither is set."""
    import shlex
    env = os.environ.get(env_name, '').strip()
    if env:
        return [os.path.expanduser(c) for c in shlex.split(env)]
    if config.exists():
        cmd = json.loads(config.read_text(encoding='utf-8')).get('command')
        if isinstance(cmd, str):
            cmd = shlex.split(cmd)
        if cmd:
            return [os.path.expanduser(str(c)) for c in cmd]
    return None


def corpus_provider():
    """(command, legacy) of the user's corpus provider (docs/Corpus-Provider.md).
    corpus-provider.json / IR_CORPUS_PROVIDER first; otherwise a source finder
    (source-finder.json / IR_SOURCE_FINDER), which is a provider with the single
    capability find-source and gets requests without `op`. (None, False) = none."""
    cmd = _command_from('IR_CORPUS_PROVIDER', CORPUS_PROVIDER_CONFIG)
    if cmd:
        return cmd, False
    cmd = _command_from('IR_SOURCE_FINDER', SOURCE_FINDER_CONFIG)
    return (cmd, True) if cmd else (None, False)


def source_finder_command():
    """Kept for callers of the old name: the command answering find-source."""
    return corpus_provider()[0]


def run_provider(cmd, payload, timeout=SOURCE_FINDER_TIMEOUT_S):
    """Run the provider once: JSON in, JSON out. A non-zero exit, or an answer with
    `error`, is raised so the plugin gets it as the reason."""
    script = next((Path(c) for c in cmd if c.endswith('.py')), None)
    proc = subprocess.run(cmd, input=json.dumps(payload), capture_output=True, text=True,
                          timeout=timeout, cwd=script.parent if script else None)
    if proc.returncode != 0:
        raise RuntimeError(f'corpus provider failed: {(proc.stderr or proc.stdout).strip()[-400:]}')
    out = json.loads(proc.stdout)
    if isinstance(out, dict) and out.get('error'):
        raise RuntimeError(f'corpus provider: {out["error"]}')
    return out


def _no_provider():
    return (f'No corpus provider configured ({CORPUS_PROVIDER_CONFIG}, {SOURCE_FINDER_CONFIG}, '
            'IR_CORPUS_PROVIDER or IR_SOURCE_FINDER).')


def handle_corpus(req, entry):
    """POST /corpus {op, …}: one operation of the user's corpus provider
    (docs/Corpus-Provider.md). `status` answers {available, name, version,
    capabilities}; any other op is passed to the provider as is, with the `kbId` of the
    knowledge base it comes from, and its answer returned with available: true. Without
    a provider, available: false."""
    op = req.get('op')
    entry['op'] = op
    if not op or not isinstance(op, str):
        raise RuntimeError('no op')
    cmd, legacy = corpus_provider()
    if not cmd:
        return {'available': False, 'reason': _no_provider(), 'capabilities': []}
    if op == 'status':
        if legacy:
            return {'available': True, 'name': 'Source finder', 'version': None,
                    'capabilities': ['find-source'], 'legacy': True}
        out = run_provider(cmd, {'op': 'status'}, CORPUS_STATUS_TIMEOUT_S)
        caps = [c for c in out.get('capabilities') or [] if isinstance(c, str)]
        entry['capabilities'] = caps
        return {'available': True, 'name': out.get('name'), 'version': out.get('version'),
                'capabilities': caps}
    if op == 'find-source':
        return handle_find_source(req, entry)
    if legacy:
        return {'available': False, 'reason': f'Your source finder does not offer "{op}" '
                                              f'(set up a corpus provider: docs/Corpus-Provider.md).'}
    out = run_provider(cmd, req)
    if not isinstance(out, dict):
        raise RuntimeError('corpus provider: the answer is not a JSON object')
    entry['answer'] = {k: (len(v) if isinstance(v, list) else v) for k, v in out.items()
                       if isinstance(v, (list, str, int, float)) and k != 'error'}
    return {'available': True, **out}


def handle_find_source(req, entry):
    """Which RemNote PDFs a quote can be pinned from, when no source is open. The
    provider gets `{op: "find-source", kbId, items: [{remId, ancestors, texts}]}` (a
    legacy source finder: `items` alone) and answers `{items: [{remId,
    books: [{title, cite?, how, detail?, page?, pdfRemIds, quote?}]}]}`, books in
    the order to try. Without one, `available: false`."""
    items = req.get('items') or []
    entry['items'] = len(items)
    cmd, legacy = corpus_provider()
    if not cmd:
        return {'available': False, 'items': [], 'reason': _no_provider()}
    order = {'items': [{'remId': it.get('remId'), 'ancestors': it.get('ancestors') or [],
                        'texts': it.get('texts') or []} for it in items]}
    if not legacy:
        order = {'op': 'find-source', **({'kbId': req['kbId']} if req.get('kbId') else {}), **order}
    out = run_provider(cmd, order)
    result = []
    for it in out.get('items') or []:
        books = [b for b in it.get('books') or [] if isinstance(b, dict) and b.get('pdfRemIds')]
        result.append({'remId': it.get('remId'), 'books': books})
    entry['books'] = [[b.get('id') or b.get('title') for b in it['books']] for it in result]
    return {'available': True, 'items': result}


def handle_source(req, entry):
    """Text of a source file (a saved web article's HTML), resolving RemNote's
    %LOCAL_FILE% placeholder like the PDF routes do."""
    url = req.get('url')
    if not url:
        raise RuntimeError('no url')
    entry['url'] = url
    return {'text': fetch(url, '.html').read_text(encoding='utf-8', errors='replace')}


def handle_match(req, entry):
    """Match quotes against a word list the plugin extracted from a source it
    parses itself (an HTML article's DOM). Returns word-index spans, using the
    same matcher as /locate so PDF and HTML sources behave alike."""
    words = req.get('words') or []
    quotes = req.get('quotes') or []
    tokens = [(token, [i]) for i, token in ((i, norm_token(w)) for i, w in enumerate(words)) if token]
    results = []
    for q in quotes:
        wanted = [t for t in (norm_token(w) for w in (q.get('quote') or '').split()) if t]
        span = best_span(tokens, wanted) if wanted and tokens else None
        if not span or span[2] < MIN_SCORE:
            results.append({'found': False, 'score': round(span[2], 3) if span else 0})
        else:
            start, end, score, matched = span
            results.append({'found': True, 'start': tokens[start][1][0], 'end': tokens[end][1][-1],
                            'score': round(score, 3), 'matched': matched})
    entry.update(words=len(words), quotes=[(q.get('quote') or '')[:120] for q in quotes],
                 results=[{k: r.get(k) for k in ('found', 'score', 'matched')} for r in results])
    return {'results': results}



SOURCE_REM_ID = re.compile(r'^[A-Za-z0-9]{8,40}$')


def _key_text(raw):
    """Plain text of a Rem's `key` (rich text as stored: strings and {text} elements)."""
    try:
        parts = json.loads(raw) if raw else []
    except ValueError:
        return ''
    return ''.join(p if isinstance(p, str) else str(p.get('text') or '') for p in parts if isinstance(p, (str, dict)))


def _slot_value(ps, key):
    """A powerup slot's stored value (`ps.<code>_<slot>.v.v[0]`): the highlight Data JSON."""
    try:
        value = ps[key]['v']['v'][0]
    except (KeyError, IndexError, TypeError):
        return None
    return value if isinstance(value, str) else None


def handle_source_highlights(req, entry):
    """POST /source-highlights {sourceRemId, containerId?}: a PDF's or article's
    Highlights container, the Rems in it ("Page NNN" Rems, or an article's highlights)
    and the Rems under each page, with their highlight Data, read from remnote.db
    (read-only).

    Why: the plugin's getChildrenRem is answered from RemNote's in-memory graph,
    which loads a parent's children from the database only when something asks
    RemNote to (ensureLoadChildrenIdsAsync, not called on that path). A container
    nothing has opened this session comes back with only the Rems already in memory,
    and Pin Source Quote then made a second "Page 030" beside the real one. The
    plugin merges this complete list with its own (which has what was created
    seconds ago and may not be on disk yet)."""
    if history_archive is None:
        raise RuntimeError('history_archive.py is missing: download it next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    source_id = req.get('sourceRemId')
    container_id = req.get('containerId') or None
    for rem_id in (source_id, container_id):
        if rem_id is not None and not (isinstance(rem_id, str) and SOURCE_REM_ID.match(rem_id)):
            raise ValueError(f'not a Rem id: {rem_id!r}')
    if not source_id:
        raise ValueError('no sourceRemId')
    path = history_archive.remnote_db_path(kb_id)
    if not path.exists():
        return {'available': False, 'reason': f'no local database for this knowledge base ({path})'}
    db = history_archive.open_remnote(path)
    try:
        db.execute('BEGIN')
        if not container_id:
            for rem_id, key in db.execute(
                    "SELECT _id, json_extract(doc, '$.key') FROM quanta WHERE json_extract(doc, '$.parent') = ?",
                    (source_id,)):
                if _key_text(key).strip() == 'Highlights':
                    container_id = rem_id
                    break
        items = []
        if container_id:
            # Two levels in one statement: each extra level is a full scan (no index on parent).
            rows = db.execute(
                "SELECT _id, json_extract(doc, '$.parent'), json_extract(doc, '$.key'), json_extract(doc, '$.ps') "
                "FROM quanta WHERE json_extract(doc, '$.parent') = ?1 OR json_extract(doc, '$.parent') IN "
                "(SELECT _id FROM quanta WHERE json_extract(doc, '$.parent') = ?1)", (container_id,))
            for rem_id, parent, key, ps_raw in rows:
                try:
                    ps = json.loads(ps_raw) if ps_raw else {}
                except ValueError:
                    ps = {}
                items.append({'remId': rem_id, 'parentId': parent, 'text': _key_text(key),
                              'pdfData': _slot_value(ps, 'n_d'), 'htmlData': _slot_value(ps, 'hh_d')})
        db.execute('COMMIT')
    finally:
        db.close()
    entry.update(source=source_id, container=container_id, items=len(items))
    return {'available': True, 'containerId': container_id, 'items': items}

# ---------------------------------------------------------------------------
# /video-frame, /video-transcribe — YouTube frames
# ---------------------------------------------------------------------------

VIDEO_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
FRAME_ID = re.compile(r'^[A-Za-z0-9_-]{11}-\d+\.jpg$')
# The best stream up to 1080p, H.264 first: every ffmpeg build decodes it.
VIDEO_FORMAT = 'bv*[height<=1080][vcodec^=avc1]/bv*[height<=1080]/b[height<=1080]/b'
STREAM_TTL = 3600     # googlevideo URLs last ~6 h; refetch well before that
_streams = {}         # video id -> (fetched at, stream URL)


def stream_url(video_id, fresh=False):
    cached = _streams.get(video_id)
    if cached and not fresh and time.time() - cached[0] < STREAM_TTL:
        return cached[1]
    ytdlp = find_tool('yt-dlp')
    if not ytdlp:
        raise RuntimeError('yt-dlp not found (brew install yt-dlp)')
    proc = subprocess.run([ytdlp, '-g', '--no-playlist', '--no-warnings', '-f', VIDEO_FORMAT,
                           f'https://www.youtube.com/watch?v={video_id}'],
                          capture_output=True, text=True, timeout=90)
    url = next((line for line in proc.stdout.splitlines() if line.startswith('http')), None)
    if not url:
        raise RuntimeError(f'yt-dlp found no stream: {proc.stderr.strip()[-400:]}')
    _streams[video_id] = (time.time(), url)
    return url


def grab_frame(video_id, seconds, file=None):
    """The frame at `seconds`, as a JPEG file. Seeking before -i jumps to the
    keyframe and decodes forward from there, so the frame is exact. `file` is a
    local video, which `video_id` (its local_key) then only names."""
    ffmpeg = find_tool('ffmpeg')
    if not ffmpeg:
        raise RuntimeError('ffmpeg not found (brew install ffmpeg)')
    path = VIDEO_FRAMES / f'{video_id}-{int(round(seconds * 1000))}.jpg'
    if path.exists():
        return path
    # A cached stream URL may have expired, so a YouTube grab gets a second try.
    inputs = [lambda: str(file)] if file else [lambda: stream_url(video_id), lambda: stream_url(video_id, True)]
    for source in inputs:
        cmd = [ffmpeg, '-hide_banner', '-loglevel', 'error', '-ss', f'{seconds:.3f}',
               '-i', source(), '-frames:v', '1', '-q:v', '2', '-y', str(path)]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        if proc.returncode == 0 and path.exists() and path.stat().st_size:
            return path
    raise RuntimeError(f'ffmpeg could not grab the frame: {proc.stderr.strip()[-400:]}')


def handle_video_frame(req, entry):
    """A YouTube video by `videoId`, or a local one by `file: {library, path}`."""
    seconds = req.get('seconds')
    if not isinstance(seconds, (int, float)) or seconds < 0:
        raise RuntimeError('need seconds >= 0')
    file = local_video_file(req['file']) if req.get('file') else None
    video_id = local_key(file) if file else req.get('videoId') or ''
    if not VIDEO_ID.match(video_id):
        raise RuntimeError('need a YouTube videoId or a local file')
    entry.update(videoId=video_id, file=str(file) if file else None, seconds=seconds)
    path = grab_frame(video_id, float(seconds), file)
    return {'frameId': path.name, 'mime': 'image/jpeg',
            'image': base64.b64encode(path.read_bytes()).decode()}


def handle_video_transcribe(req, entry):
    frame_id = req.get('frameId') or ''
    if not FRAME_ID.match(frame_id) or not (VIDEO_FRAMES / frame_id).exists():
        raise RuntimeError('unknown frame; grab it with /video-frame first')
    entry['frameId'] = frame_id
    content = [
        {'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg',
                                     'data': base64.b64encode((VIDEO_FRAMES / frame_id).read_bytes()).decode()}},
        {'type': 'text', 'text': 'Transcribe this video frame.'},
    ]
    markup, model = run_claude(content, video_prompt())
    entry.update(model=model, markup=markup)
    return {'markup': markup}


# ---------------------------------------------------------------------------
# /video-transcript — a YouTube video's captions
# ---------------------------------------------------------------------------
#
# YouTube refuses the old Innertube ANDROID request the plugin's first proxy
# (yt-local-proxy.js) made, with 400 FAILED_PRECONDITION. yt-dlp keeps up with
# YouTube's changes, so it lists the caption tracks here. See
# findings/VIDEO_PLAYBACK.md, "Transcripts".

TRANSCRIPT_TTL = 30 * 24 * 3600   # captions rarely change; refetch now and then


def caption_track(info):
    """The track to use: hand-made captions in the video's language, else
    YouTube's automatic captions of the spoken language (`<lang>-orig`), else
    any hand-made track. Never an automatic translation: YouTube answers those
    with 429 Too Many Requests."""
    def json3(formats):
        return next((f.get('url') for f in formats or [] if f.get('ext') == 'json3'), None)

    def base(code):
        return code.split('-')[0].lower()

    language = info.get('language') or ''
    manual = {code: fmts for code, fmts in (info.get('subtitles') or {}).items() if code != 'live_chat'}
    auto = info.get('automatic_captions') or {}
    if language:
        for code, fmts in manual.items():
            if base(code) == base(language) and json3(fmts):
                return code, 'manual', json3(fmts)
    for code, fmts in auto.items():
        if code.endswith('-orig') and json3(fmts):
            return code[:-len('-orig')], 'auto', json3(fmts)
    for code, fmts in manual.items():
        if json3(fmts):
            return code, 'manual', json3(fmts)
    return None


def parse_json3(body):
    """Caption lines as {offset, duration, text}, in seconds."""
    segments = []
    for event in json.loads(body).get('events') or []:
        text = ''.join(seg.get('utf8', '') for seg in event.get('segs') or []).replace('\n', ' ').strip()
        if text:
            segments.append({'offset': event.get('tStartMs', 0) / 1000,
                             'duration': event.get('dDurationMs', 0) / 1000,
                             'text': text})
    return segments


class NoCaptions(RuntimeError):
    pass


def caption_transcript(video_id, refresh=False):
    path = VIDEO_TRANSCRIPTS / f'{video_id}.json'
    if path.exists() and not refresh and time.time() - path.stat().st_mtime < TRANSCRIPT_TTL:
        return {**json.loads(path.read_text()), 'cached': True}
    ytdlp = find_tool('yt-dlp')
    if not ytdlp:
        raise RuntimeError('yt-dlp not found (brew install yt-dlp)')
    proc = subprocess.run([ytdlp, '-J', '--skip-download', '--no-playlist', '--no-warnings',
                           f'https://www.youtube.com/watch?v={video_id}'],
                          capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f'yt-dlp could not read the video: {proc.stderr.strip()[-400:]}')
    track = caption_track(json.loads(proc.stdout))
    if not track:
        raise NoCaptions('this video has no captions in its own language')
    language, kind, url = track
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=60, context=ssl_context()) as resp:
        segments = parse_json3(resp.read())
    if not segments:
        raise NoCaptions(f'the {language} captions came back empty')
    result = {'videoId': video_id, 'language': language, 'kind': kind, 'segments': segments}
    path.write_text(json.dumps(result))
    return {**result, 'cached': False}


# --- the audio, transcribed here by whisper.cpp ------------------------------

AUDIO_TTL = 7 * 24 * 3600
WHISPER_LOCK = threading.Lock()  # one transcription at a time: they share the GPU


def whisper_ready():
    return bool(find_tool('whisper-cli') and find_tool('ffmpeg') and WHISPER_MODEL.exists())


def video_audio(video_id):
    """The video's audio, downloaded whole once: yt-dlp fetches it in chunks in
    seconds, while cutting a range straight from YouTube's stream is throttled
    to near real time. Ranges are then cut locally."""
    for path in VIDEO_AUDIO.glob(f'{video_id}.*'):
        if path.suffix != '.part' and time.time() - path.stat().st_mtime < AUDIO_TTL:
            return path
    ytdlp = find_tool('yt-dlp')
    if not ytdlp:
        raise RuntimeError('yt-dlp not found (brew install yt-dlp)')
    proc = subprocess.run([ytdlp, '-f', 'bestaudio[ext=m4a]/bestaudio', '--no-playlist', '--no-warnings',
                           '--no-progress', '-o', str(VIDEO_AUDIO / f'{video_id}.%(ext)s'),
                           f'https://www.youtube.com/watch?v={video_id}'],
                          capture_output=True, text=True, timeout=900)
    found = [p for p in VIDEO_AUDIO.glob(f'{video_id}.*') if p.suffix != '.part']
    if proc.returncode != 0 or not found:
        raise RuntimeError(f'yt-dlp could not download the audio: {proc.stderr.strip()[-400:]}')
    return found[0]


def transcribe_audio(path, start=None, end=None):
    """Whisper on the audio file between `start` and `end` (seconds; the whole
    file without them). Returns (language, segments), offsets in the file's time.
    Takes a local file, so a local video can use it as it is."""
    if not whisper_ready():
        raise RuntimeError('Whisper is not set up: brew install whisper-cpp, and put the model at '
                           f'{WHISPER_MODEL}')
    with tempfile.TemporaryDirectory(dir=VIDEO_AUDIO) as tmp:
        wav, out = Path(tmp) / 'clip.wav', Path(tmp) / 'out'
        cmd = [find_tool('ffmpeg'), '-hide_banner', '-loglevel', 'error']
        if start:
            cmd += ['-ss', f'{start:.3f}']
        if end is not None:
            cmd += ['-to', f'{end:.3f}']
        cmd += ['-i', str(path), '-ac', '1', '-ar', '16000', '-y', str(wav)]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        if proc.returncode != 0:
            raise RuntimeError(f'ffmpeg could not cut the audio: {proc.stderr.strip()[-400:]}')
        cmd = [find_tool('whisper-cli'), '-m', str(WHISPER_MODEL), '-f', str(wav), '-l', 'auto',
               '-sns', '-t', str(min(8, os.cpu_count() or 4)), '-oj', '-of', str(out), '-np']
        if WHISPER_VAD_MODEL.exists():
            cmd += ['--vad', '-vm', str(WHISPER_VAD_MODEL)]
        with WHISPER_LOCK:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=3 * 3600)
        result = Path(f'{out}.json')
        if proc.returncode != 0 or not result.exists():
            raise RuntimeError(f'whisper failed: {proc.stderr.strip()[-400:]}')
        data = json.loads(result.read_text(errors='replace'))
    offset = start or 0
    segments = []
    for line in data.get('transcription') or []:
        text = (line.get('text') or '').strip()
        if text:
            begin, finish = line['offsets']['from'] / 1000, line['offsets']['to'] / 1000
            segments.append({'offset': offset + begin, 'duration': finish - begin, 'text': text})
    return (data.get('result') or {}).get('language') or '', segments


def audio_transcript(video_id, start=None, end=None, refresh=False, file=None):
    """The audio's transcript: the whole video's is cached, and a range is cut
    from it when there is one; otherwise only the range is transcribed. `file`
    is a local video, read as it is; `video_id` (its local_key) then names the cache."""
    path = VIDEO_TRANSCRIPTS / f'{video_id}.audio.json'
    whole = start is None and end is None
    if path.exists() and not refresh:
        result = json.loads(path.read_text())
        if not whole:
            result['segments'] = [s for s in result['segments']
                                  if s['offset'] + s['duration'] > (start or 0)
                                  and (end is None or s['offset'] < end)]
        return {**result, 'cached': True}
    language, segments = transcribe_audio(file or video_audio(video_id), start, end)
    if not segments:
        raise RuntimeError('Whisper heard no speech' + ('' if whole else ' in this range'))
    result = {'videoId': video_id, 'language': language, 'kind': 'whisper', 'segments': segments}
    if whole:
        path.write_text(json.dumps(result))
    return {**result, 'cached': False}


def handle_video_transcript(req, entry):
    """source: 'captions' (the default), 'audio' (Whisper), or 'auto' (captions,
    else Whisper when it is set up). start / end (seconds) limit what Whisper
    transcribes; captions always come whole, cached, for the plugin to cut."""
    start, end = req.get('start'), req.get('end')
    for value in (start, end):
        if value is not None and (not isinstance(value, (int, float)) or value < 0):
            raise RuntimeError('start and end are seconds >= 0')
    refresh = bool(req.get('refresh'))
    source = req.get('source') or 'captions'
    if req.get('file'):
        # A local video has no captions: always its audio.
        file = local_video_file(req['file'])
        result = audio_transcript(local_key(file), start, end, refresh, file)
        entry.update(file=str(file), language=result['language'], segments=len(result['segments']),
                     cached=result['cached'])
        return result
    video_id = req.get('videoId') or ''
    if not VIDEO_ID.match(video_id):
        raise RuntimeError('need a YouTube videoId or a local file')
    if source == 'audio':
        result = audio_transcript(video_id, start, end, refresh)
    else:
        try:
            result = caption_transcript(video_id, refresh)
        except NoCaptions as e:
            if source != 'auto':
                raise
            if not whisper_ready():
                raise NoCaptions(f'{e}, and Whisper is not set up to transcribe its audio') from e
            result = audio_transcript(video_id, start, end, refresh)
    # The segments themselves would swamp the request log.
    entry.update(videoId=video_id, source=source, language=result['language'], kind=result['kind'],
                 segments=len(result['segments']), cached=result['cached'])
    return result


# ---------------------------------------------------------------------------
# /transcript-tidy — Claude cleans up automatic captions
# ---------------------------------------------------------------------------

MAX_TIDY_BLOCKS = 40
MAX_TIDY_CHARS = 30000


def handle_transcript_tidy(req, entry):
    """Blocks of YouTube's automatic captions in, the same blocks cleaned up out:
    punctuation, sentences, key terms in bold. The reply must keep the count,
    so each block goes back to its own Rem."""
    blocks = req.get('blocks')
    if (not isinstance(blocks, list) or not blocks or len(blocks) > MAX_TIDY_BLOCKS
            or not all(isinstance(b, str) for b in blocks) or sum(map(len, blocks)) > MAX_TIDY_CHARS):
        raise RuntimeError(f'need 1 to {MAX_TIDY_BLOCKS} text blocks, {MAX_TIDY_CHARS} characters at most')
    language = req.get('language') or 'unknown'
    content = [{'type': 'text', 'text': f'Language: {language}\n\n' + json.dumps(blocks, ensure_ascii=False)}]
    reply, model = run_claude(content, transcript_prompt())
    try:
        tidied = json.loads(reply[reply.index('['):reply.rindex(']') + 1])
    except ValueError:
        raise RuntimeError('Claude did not answer with a list of passages')
    if not isinstance(tidied, list) or len(tidied) != len(blocks) or not all(isinstance(b, str) for b in tidied):
        raise RuntimeError(f'Claude returned {len(tidied) if isinstance(tidied, list) else "no"} passages '
                           f'for {len(blocks)}')
    # Each block is one Rem's text: line breaks (Claude likes one before each
    # speaker's dash, whatever the prompt says) become spaces.
    tidied = [re.sub(r'\s*\n\s*', ' ', block).strip() for block in tidied]
    entry.update(model=model, blocks=len(blocks))
    return {'blocks': tidied}


# ---------------------------------------------------------------------------
# /extract-title — Claude names a Video Extract from its transcript
# ---------------------------------------------------------------------------

MAX_TITLE_INPUT_CHARS = 30000
MAX_TITLE_CHARS = 120


def handle_extract_title(req, entry):
    """An extract's transcript in, a short title for it out, in its language."""
    text = req.get('text')
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TITLE_INPUT_CHARS:
        raise RuntimeError(f'need the transcript text, {MAX_TITLE_INPUT_CHARS} characters at most')
    lines = [f"Language: {req.get('language') or 'unknown'}"]
    if isinstance(req.get('video'), str) and req['video'].strip():
        lines.append(f"Video: {req['video'].strip()}")
    content = [{'type': 'text', 'text': '\n'.join(lines) + '\n\nTranscript:\n' + text.strip()}]
    reply, model = run_claude(content, extract_title_prompt())
    # One line, without the quotes, markup or full stop Claude may add anyway.
    title = next((line.strip() for line in reply.splitlines() if line.strip()), '')
    title = re.sub(r'[*_`#]', '', title).strip().strip('"“”«»\'').rstrip('.').strip()
    if not title:
        raise RuntimeError('Claude returned no title')
    title = title[:MAX_TITLE_CHARS]
    entry.update(model=model, title=title)
    return {'title': title}



# ---------------------------------------------------------------------------
# /run — one Claude turn for the plugin's AI features (Check Statement, …)
# ---------------------------------------------------------------------------

RUN_MODELS = {'sonnet', 'opus', 'haiku'}
MAX_RUN_SYSTEM_CHARS = 20_000
MAX_RUN_TEXT_CHARS = 80_000


def _json_object(reply):
    """The JSON object in a reply: as is, inside a ```json fence, or from its first
    { to its last }. None when there is none."""
    text = reply.strip()
    fence = re.search(r'```(?:json)?\s*(\{.*\})\s*```', text, re.DOTALL)
    for candidate in (text, fence.group(1) if fence else None,
                      text[text.find('{'):text.rfind('}') + 1] if '{' in text else None):
        if not candidate:
            continue
        try:
            value = json.loads(candidate)
        except ValueError:
            continue
        if isinstance(value, dict):
            return value
    return None


def handle_run(req, entry):
    """POST /run {system, text, json?, model?, task?}: one `claude -p` turn on the
    user's subscription, with tools, MCP servers and settings off (run_claude). The
    plugin writes the prompt; `task` only names it in the log. With `json`, the reply
    must be one JSON object: it comes back parsed as `data`, after one retry that
    asks for valid JSON when the first reply is not."""
    system, text = req.get('system'), req.get('text')
    if not isinstance(system, str) or not system.strip() or len(system) > MAX_RUN_SYSTEM_CHARS:
        raise RuntimeError(f'need a system prompt, {MAX_RUN_SYSTEM_CHARS} characters at most')
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_RUN_TEXT_CHARS:
        raise RuntimeError(f'need the text, {MAX_RUN_TEXT_CHARS} characters at most')
    model = req.get('model') if req.get('model') in RUN_MODELS else None
    entry.update(task=str(req.get('task') or '')[:60], chars=len(text))
    reply, used = run_claude([{'type': 'text', 'text': text}], system, model)
    entry['model'] = used
    if not req.get('json'):
        return {'text': reply, 'model': used}
    data = _json_object(reply)
    if data is None:
        retry = (text + '\n\nYour previous reply was not one valid JSON object:\n' + reply[:4000] +
                 '\n\nReply again with ONLY the JSON object, no other text.')
        reply, used = run_claude([{'type': 'text', 'text': retry}], system, model)
        data = _json_object(reply)
        entry['retried'] = True
    if data is None:
        raise RuntimeError('Claude did not return a JSON object: ' + reply[:300])
    return {'data': data, 'text': reply, 'model': used}

# ---------------------------------------------------------------------------
# Local videos: libraries, the macOS file dialogs, scanning, serving
# ---------------------------------------------------------------------------
#
# A library is a named folder the user picked in a dialog. A Rem stores its
# video as library name + path relative to the library, so a folder that moves
# (an external disk mounted elsewhere) is fixed once, by re-pointing the
# library. Only video files inside libraries are ever served or read.

VIDEO_LIBRARIES_FILE = HOME / 'video-libraries.json'
VIDEO_TYPES = {'.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm'}
LIBRARY_LOCK = threading.Lock()
DIALOG_LOCK = threading.Lock()  # one file dialog at a time


def load_libraries():
    try:
        return json.loads(VIDEO_LIBRARIES_FILE.read_text())
    except (OSError, ValueError):
        return {}


def save_libraries(libraries):
    VIDEO_LIBRARIES_FILE.write_text(json.dumps(libraries, indent=2, ensure_ascii=False))


def is_video(path):
    return path.suffix.lower() in VIDEO_TYPES and not path.name.startswith('.')


def library_for(path):
    """(library name, path relative to it) for a picked file or folder: the
    innermost library holding it, else a new library at the folder itself (or
    the file's folder), named after it."""
    path = path.resolve()
    with LIBRARY_LOCK:
        libraries = load_libraries()
        holders = [(name, Path(root)) for name, root in libraries.items()
                   if path == Path(root) or Path(root) in path.parents]
        if holders:
            name, root = max(holders, key=lambda h: len(str(h[1])))
            return name, '' if path == root else path.relative_to(root).as_posix()
        root = path if path.is_dir() else path.parent
        name, n = root.name or 'Videos', 2
        while name in libraries:
            name, n = f'{root.name} {n}', n + 1
        libraries[name] = str(root)
        save_libraries(libraries)
        return name, '' if path == root else path.relative_to(root).as_posix()


def library_root(name):
    root = load_libraries().get(name)
    if not root:
        raise RuntimeError(f'unknown video library "{name}"')
    root = Path(root)
    if not root.is_dir():
        raise RuntimeError(f'the folder of the video library "{name}" is not available: {root} '
                           '(an external disk not connected?)')
    return root


def local_path(library, rel):
    """A path inside a library; never outside it, whatever `rel` says."""
    root = library_root(library).resolve()
    path = (root / rel).resolve() if rel else root
    if path != root and root not in path.parents:
        raise RuntimeError('path outside the library')
    return path


def local_video_file(spec):
    if not isinstance(spec, dict) or not spec.get('library') or not spec.get('path'):
        raise RuntimeError('need file: {library, path}')
    path = local_path(spec['library'], spec['path'])
    if not is_video(path) or not path.is_file():
        raise RuntimeError(f'video not found: {spec["path"]} in the library "{spec["library"]}"')
    return path


def local_key(path):
    """An 11-character id for a local file, in the YouTube id's place (frame and
    transcript caches); it changes when the file does."""
    stat = path.stat()
    return hashlib.sha1(f'{path}|{stat.st_size}|{stat.st_mtime_ns}'.encode()).hexdigest()[:11]


def choose_in_dialog(kind, prompt):
    """The macOS folder or file dialog, in front of RemNote. None if cancelled."""
    prompt = prompt.replace('"', "'")
    picker = (f'choose folder with prompt "{prompt}"' if kind == 'folder'
              else f'choose file with prompt "{prompt}" of type {{"public.movie"}}')
    with DIALOG_LOCK:
        proc = subprocess.run(['osascript', '-e', 'activate', '-e', f'POSIX path of ({picker})'],
                              capture_output=True, text=True, timeout=900)
    if proc.returncode != 0:
        if '-128' in proc.stderr:  # User canceled.
            return None
        raise RuntimeError(f'the file dialog failed: {proc.stderr.strip()[-300:]}')
    return Path(proc.stdout.strip())


def handle_video_choose(req, entry):
    """kind 'folder' or 'file': the user picks one; it is placed in a library."""
    kind = 'file' if req.get('kind') == 'file' else 'folder'
    picked = choose_in_dialog(kind, req.get('prompt') or
                              ('Choose a folder of videos' if kind == 'folder' else 'Choose a video'))
    if not picked:
        return {'cancelled': True}
    if kind == 'file' and not is_video(picked):
        raise RuntimeError(f'not a video the player can open (mp4, m4v, mov, webm): {picked.name}')
    library, rel = library_for(picked)
    entry.update(kind=kind, library=library, path=rel)
    return {'cancelled': False, 'library': library, 'root': load_libraries()[library], 'path': rel}


def handle_video_libraries(req, entry):
    return {'libraries': [{'name': name, 'root': root, 'available': Path(root).is_dir()}
                          for name, root in load_libraries().items()]}


def handle_video_library_relink(req, entry):
    """Points a library at another folder (the disk mounted elsewhere, the
    folder moved), chosen in the dialog."""
    name = req.get('library') or ''
    with LIBRARY_LOCK:
        if name not in load_libraries():
            raise RuntimeError(f'unknown video library "{name}"')
    picked = choose_in_dialog('folder', f'Where is the video library "{name}" now?')
    if not picked:
        return {'cancelled': True}
    with LIBRARY_LOCK:
        libraries = load_libraries()
        libraries[name] = str(picked.resolve())
        save_libraries(libraries)
    entry.update(library=name, root=libraries[name])
    return {'cancelled': False, 'library': name, 'root': libraries[name]}


def natural_key(name):
    """'Aula 2' before 'Aula 10'."""
    return [(0, int(part), '') if part.isdigit() else (1, 0, part.lower())
            for part in re.split(r'(\d+)', name)]


def scan_folder(root, path):
    folder = {'name': path.name, 'path': path.relative_to(root).as_posix() if path != root else '',
              'videos': [], 'folders': []}
    try:
        entries = sorted(path.iterdir(), key=lambda p: natural_key(p.name))
    except OSError:
        return folder
    for child in entries:
        if child.name.startswith('.'):
            continue
        if child.is_dir():
            sub = scan_folder(root, child)
            if sub['videos'] or sub['folders']:
                folder['folders'].append(sub)
        elif is_video(child):
            folder['videos'].append({'name': child.stem, 'path': child.relative_to(root).as_posix()})
    return folder


def handle_video_scan(req, entry):
    """The videos under a library folder, in natural order, nested by subfolder."""
    library = req.get('library') or ''
    root = library_root(library).resolve()
    tree = scan_folder(root, local_path(library, req.get('path') or ''))
    entry.update(library=library, path=req.get('path') or '')
    return {'library': library, 'tree': tree}


def handle_video_file(req, entry):
    """Whether a library's video is there, for a player that couldn't load it
    (the media route answers without CORS, so the plugin can't read its errors)."""
    path = local_video_file(req.get('file'))
    return {'size': path.stat().st_size}


def history_kb(req, entry):
    if history_archive is None:
        raise RuntimeError('history_archive.py is missing: download it next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    entry['kbId'] = kb_id
    return kb_id


def handle_history_scan(req, entry):
    """Scan the KB's remnote.db into its archive now."""
    kb_id = history_kb(req, entry)
    summary = history_archive.scan(kb_id)
    entry.update(newReps=summary['newReps'], trashItems=summary['trashItems'])
    return {'scan': summary}


def handle_history_ghosts(req, entry):
    """Reps only deleted Rems hold, and the Rems on their way up to a live ancestor.
    `scan: true` scans first."""
    kb_id = history_kb(req, entry)
    if req.get('scan'):
        history_archive.scan(kb_id)
    payload = history_archive.ghosts(kb_id)
    entry.update(reps=len(payload['reps']), rems=len(payload['rems']))
    return payload


def handle_history_status(req, entry):
    kb_id = history_kb(req, entry)
    return {'status': history_archive.status(kb_id)}


READER_URL = os.environ.get('CORPUS_READER_URL') or 'http://127.0.0.1:3470'


def handle_reader_reviews(req, entry):
    """The Corpus Reader's log of flashcard ratings (its /api/practice/reviews), for the
    Study Dashboard: the true answer time of a review the reader delivered as 0 s."""
    import urllib.parse
    import urllib.request
    since = str(req.get('since') or '')
    try:
        with urllib.request.urlopen(f"{READER_URL}/api/practice/reviews?since={urllib.parse.quote(since)}", timeout=5) as res:
            return {'reviews': json.loads(res.read()).get('reviews') or []}
    except Exception as err:  # noqa: BLE001 - the reader is not running: nothing to add
        return {'reviews': [], 'reader': f'out of reach: {err}'}


def handle_reader_time(req, entry):
    """The Corpus Reader's reading and listening time per notes Rem and hour (its
    /api/study/time), for the Study Dashboard."""
    import urllib.parse
    import urllib.request
    since = str(req.get('since') or '')
    try:
        with urllib.request.urlopen(f"{READER_URL}/api/study/time?since={urllib.parse.quote(since)}", timeout=10) as res:
            data = json.loads(res.read())
            return {'rows': data.get('rows') or [], 'unplaced': data.get('unplaced') or 0}
    except Exception as err:  # noqa: BLE001 - the reader is not running
        return {'rows': [], 'reader': f'out of reach: {err}'}


def pairing_token():
    """The secret the plugin must send on every POST route; created once, mode 600."""
    try:
        token = TOKEN_FILE.read_text().strip()
        if token:
            return token
    except OSError:
        pass
    token = secrets.token_urlsafe(24)
    HOME.mkdir(parents=True, exist_ok=True)
    fd = os.open(TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(token + '\n')
    return token


def handle_search(req, entry):
    """Rem ids for an Anki-style query (rem_search.py). A query that can't run comes
    back as `queryError` {kind, message, at?}, not as a failure."""
    if rem_search is None or history_archive is None:
        raise RuntimeError('rem_search.py or history_archive.py is missing: download both next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    try:
        out = rem_search.search(kb_id, req.get('query'), req.get('limit'), wait=False)
    except rem_search.SearchError as e:
        entry['queryError'] = e.kind
        return {'queryError': e.to_json()}
    entry.update(results=len(out['results']), total=out['total'])
    return out


def handle_search_source(req, entry):
    """Rems whose Sources list `sourceId` (`incrementalOnly`: IncRems only), from the
    helper's index, which follows RemNote's Rem records rather than its search index.
    While the index is being built the answer is `queryError` index-building and the
    plugin uses its own (slower) lookup."""
    if rem_search is None or history_archive is None:
        raise RuntimeError('rem_search.py or history_archive.py is missing: download both next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    source_id = req.get('sourceId')
    if not isinstance(source_id, str) or not rem_search.REM_ID_RE.match(source_id):
        raise ValueError(f'not a Rem id: {source_id!r}')
    index = rem_search.rem_index
    if index.is_building(kb_id) or index.needs_build(kb_id):
        index.build_in_background(kb_id, log=lambda m: print(m, flush=True))
        return {'queryError': {'kind': 'index-building', 'message': 'The search index is being built.'}}
    db = index.ready(kb_id)
    try:
        rem_ids = index.rems_with_source(db, source_id, bool(req.get('incrementalOnly')))
    finally:
        db.close()
    entry.update(results=len(rem_ids))
    return {'remIds': rem_ids}


def handle_search_suppression(req, entry):
    """Each card RemNote won't show, with its cause (rem_search.card_causes), for the
    Suppressed Cards tab. `queryError` index-building while the index is built."""
    if rem_search is None or history_archive is None:
        raise RuntimeError('rem_search.py or history_archive.py is missing: download both next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    try:
        out = rem_search.card_causes(kb_id, wait=False)
    except rem_search.SearchError as e:
        entry['queryError'] = e.kind
        return {'queryError': e.to_json()}
    entry.update(results=len(out['causes']))
    return out


def handle_search_browse(req, entry):
    """A page of Search & Browse rows (rem_browse.browse): every column from the index."""
    if rem_browse is None or rem_search is None:
        raise RuntimeError('rem_browse.py, rem_search.py or rem_index.py is missing: download them next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    try:
        out = rem_browse.browse(kb_id, req.get('query'), req.get('mode') or 'rems', req.get('sort') or 'relevance',
                                bool(req.get('desc')), req.get('offset') or 0, req.get('limit') or 100, wait=False)
    except rem_search.SearchError as e:
        entry['queryError'] = e.kind
        return {'queryError': e.to_json()}
    entry.update(results=len(out['rows']), total=out['total'])
    return out


def handle_search_pick(req, entry):
    """Rems for Search & Browse's Move and Tag picker (rem_browse.pick)."""
    if rem_browse is None or rem_search is None:
        raise RuntimeError('rem_browse.py, rem_search.py or rem_index.py is missing: download them next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    ids = req.get('ids')
    try:
        out = rem_browse.pick(kb_id, req.get('text') or '', req.get('scope') or None,
                              ids if isinstance(ids, list) else None, req.get('limit') or rem_browse.PICK_LIMIT,
                              wait=False)
    except rem_search.SearchError as e:
        entry['queryError'] = e.kind
        return {'queryError': e.to_json()}
    entry.update(results=len(out['rows']))
    return out


def handle_search_ai(req, entry):
    """A plain-language request in, a Search Engine query out (rem_search_ai.py):
    one `claude -p` turn, checked with the search's parser, retried once if invalid."""
    if rem_search_ai is None or rem_search is None:
        raise RuntimeError('rem_search_ai.py is missing: download it next to ai_ocr_helper.py')
    kb_id = history_archive.check_kb_id(req.get('kbId'))
    out = rem_search_ai.translate(kb_id, req.get('request'), run_claude, HOME)
    entry.update(model=out.get('model'), valid=out.get('valid'))
    return out


MEDIA_PREFIX = '/media/'
MEDIA_CHUNK = 1 << 20

ROUTES = {'/ocr': handle_ocr, '/locate': handle_locate, '/find-source': handle_find_source, '/corpus': handle_corpus, '/source': handle_source, '/source-highlights': handle_source_highlights, '/match': handle_match,
          '/video-frame': handle_video_frame, '/video-transcribe': handle_video_transcribe,
          '/video-transcript': handle_video_transcript, '/transcript-tidy': handle_transcript_tidy,
          '/extract-title': handle_extract_title, '/run': handle_run,
          '/video-choose': handle_video_choose, '/video-libraries': handle_video_libraries,
          '/video-library-relink': handle_video_library_relink, '/video-scan': handle_video_scan,
          '/video-file': handle_video_file,
          '/history/scan': handle_history_scan, '/history/ghosts': handle_history_ghosts,
          '/history/status': handle_history_status, '/search': handle_search,
          '/search/source': handle_search_source, '/search/suppression': handle_search_suppression,
          '/search/browse': handle_search_browse, '/search/pick': handle_search_pick,
          '/search/ai': handle_search_ai, '/reader/reviews': handle_reader_reviews, '/reader/time': handle_reader_time}


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', f'Content-Type, {TOKEN_HEADER}')
        # Chromium's Private Network Access preflight for requests into localhost.
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_json(204, {})

    def do_GET(self):
        if self.path == '/':
            return self.send_json(200, {'ok': True, 'claude': find_claude(), 'model': MODEL,
                                        'ytDlp': find_tool('yt-dlp'), 'ffmpeg': find_tool('ffmpeg'),
                                        'transcripts': True, 'whisper': whisper_ready(), 'localVideo': True,
                                        'extractTitles': True, 'historyArchive': history_archive is not None,
                                        'search': rem_search is not None, 'browse': rem_browse is not None,
                                        'searchAi': rem_search_ai is not None})
        if self.path.startswith(MEDIA_PREFIX):
            return self.send_media()
        self.send_json(404, {'ok': False, 'error': 'POST /ocr or /locate'})

    def send_media(self):
        """GET /media/<library>/<path>: a library's video file, with Range, for
        a <video> element. No CORS header: playing needs none, and without it
        no page can read the files through the helper."""
        try:
            library, _, rel = urllib.parse.unquote(self.path[len(MEDIA_PREFIX):].split('?')[0]).partition('/')
            path = local_video_file({'library': library, 'path': rel})
        except RuntimeError as e:
            self.send_response(404)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.end_headers()
            self.wfile.write(str(e).encode())
            return
        size = path.stat().st_size
        start, end = 0, size - 1
        match = re.match(r'bytes=(\d*)-(\d*)', self.headers.get('Range') or '')
        if match and (match.group(1) or match.group(2)):
            if match.group(1):
                start = int(match.group(1))
                end = min(int(match.group(2)), size - 1) if match.group(2) else size - 1
            else:  # the last N bytes
                start = max(0, size - int(match.group(2)))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.end_headers()
                return
            self.send_response(206)
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        else:
            self.send_response(200)
        self.send_header('Content-Type', VIDEO_TYPES[path.suffix.lower()])
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1))
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        try:
            with open(path, 'rb') as f:
                f.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = f.read(min(MEDIA_CHUNK, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the player seeks by dropping a request and starting another

    def do_POST(self):
        route = ROUTES.get(self.path)
        if not route:
            return self.send_json(404, {'ok': False, 'error': 'POST /ocr or /locate'})
        origin = self.headers.get('Origin')
        if ALLOWED_ORIGINS and origin not in ALLOWED_ORIGINS:
            log({'at': time.time(), 'route': self.path, 'origin': origin, 'rejected': True})
            return self.send_json(403, {'ok': False, 'error': f'origin not allowed: {origin}'})
        if TOKEN_ALL_POST_ROUTES:
            sent = (self.headers.get(TOKEN_HEADER) or '').encode()
            if not hmac.compare_digest(sent, pairing_token().encode()):
                log({'at': time.time(), 'route': self.path, 'origin': origin, 'rejected': 'token'})
                return self.send_json(403, {'ok': False, 'error': 'pairing'})

        started = time.time()
        entry = {'at': started, 'route': self.path, 'origin': origin}
        try:
            req = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
            # One thread per request: fetch() reads the knowledge base from here.
            REQUEST.kb_id = req.get('kbId')
            entry['kbId'] = REQUEST.kb_id
            # Any request names the KB in use: from now on its history is archived too.
            if history_archive and history_archive.register_kb(REQUEST.kb_id):
                print(f'[history] archiving {REQUEST.kb_id}', flush=True)
            payload = route(req, entry)
            ms = int((time.time() - started) * 1000)
            entry.update(ok=True, ms=ms)
            print(f'[ai-ocr] {self.path} ok in {ms} ms', flush=True)
            self.send_json(200, {'ok': True, 'ms': ms, **payload})
        except Exception as e:  # noqa: BLE001 — every failure goes back to the plugin as a toast
            entry.update(ok=False, error=str(e))
            print(f'[ai-ocr] {self.path} error: {e}', file=sys.stderr, flush=True)
            self.send_json(500, {'ok': False, 'error': str(e)})
        finally:
            log(entry)

    def log_message(self, *args):
        pass


def main():
    if '--pairing-token' in sys.argv:
        print(pairing_token())
        return
    for d in (HOME, PDF_CACHE, CROPS, VIDEO_FRAMES, VIDEO_TRANSCRIPTS, VIDEO_AUDIO, WHISPER_DIR):
        d.mkdir(parents=True, exist_ok=True)
    prompt()
    video_prompt()
    transcript_prompt()
    # Downloaded audio is only a cache: clear what's past its week.
    for old in VIDEO_AUDIO.glob('*'):
        if old.is_file() and time.time() - old.stat().st_mtime > AUDIO_TTL:
            old.unlink(missing_ok=True)
    print(f'AI OCR helper on http://127.0.0.1:{PORT}  (claude: {find_claude()}, model: {MODEL})', flush=True)
    print(f'Prompt: {PROMPT_FILE}', flush=True)
    pairing_token()
    print(f'Pairing token for /search: {TOKEN_FILE}' if rem_search else
          'rem_search.py not found next to the helper: /search is off', flush=True)
    if rem_search:
        rem_search.rem_index.warm_known_kbs(log=lambda m: print(m, flush=True))
    if history_archive:
        history_archive.start_background_scans(log=lambda m: print(m, flush=True))
    else:
        print('history_archive.py not found next to the helper: review-history archiving is off', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()


if __name__ == '__main__':
    main()
