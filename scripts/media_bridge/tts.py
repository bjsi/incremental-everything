#!/usr/bin/env python3
"""Text to speech for spoken scripts: the engine behind the media-bridge helper's /tts
endpoint (the plugin's "Read aloud" command) and the author's audio skills.

Engines, chosen by ear on notes that mix English and Portuguese:
  - Gemini TTS (default): ONE CALL PER LANGUAGE BLOCK, because speechConfig.languageCode
    takes a single code (a list or "en-US,pt-BR" is rejected, and without a code
    Portuguese comes out Spanish). Voice drawn from an approved list. Never put style
    instructions in the text: Gemini reads them aloud.
    Gemini TTS is generative: a call can add invented sentences, loop or skip words. So
    calls are short (GEMINI_CALL_CHARS) and each one is transcribed with a local
    whisper.cpp (whisper-cli + model, see verify_speech) and redone up to
    VERIFY_ATTEMPTS times when the transcript does not match; without whisper only the
    duration is checked. What still does not match comes back in "warnings".
  - Azure en-US-AndrewMultilingualNeural, when the script has >= 3 Portuguese terms
    marked inside English lines: the only engine that switches language mid-sentence.
    Gemini reads English terms inside a Portuguese line well, but Portuguese terms inside
    an English line come out Spanish or English, so only those count (2026-11-18). Each language run goes in its
    own <voice> (inside a single <voice>, word-level <lang> is ignored).
  - ElevenLabs (eleven_multilingual_v2 by default), offered for users who have its key;
    like Gemini, one call per language block (no word-level language switch: the
    author's tests had it read Portuguese terms as English, or Portuguese as Spanish).
    Voices are the account's own (GET /v2/voices, cached), shown by first name.
  - Gemini TTS on Google Cloud (Vertex AI generateContent, same model and voices), with
    an API key: billed to a Google Cloud billing account (and its credits) instead of
    the Gemini API's; preferred over the Gemini API when both keys are set. One call per
    language block with its languageCode, as with Gemini (without one, a short
    Portuguese line came out European Portuguese).
  - Mixed (Gemini + Azure): each line goes to the engine that reads it best. An English
    line with Portuguese terms marked in it (at least `mixedAzureTerms` in tts.json,
    default 1) goes to Azure, every other line to Gemini (on Google Cloud when its key is
    set, else the Gemini API), so the listener hears two voices. "auto" suggests it
    instead of Azure when both keys are set: most of the note keeps the Gemini voice.
Only engines whose keys are set are offered; "auto" suggests one of them, and any
available engine may be picked instead. The script keeps its marks either way: Azure
switches language on them, Gemini drops them and reads the term in the line's language.

Script format (plain text, one idea per line):
  [pt] / [en] at the start of a line   the line's language (default en)
  <pt>termo</pt> / <en>term</en>       a foreign TERM inside a line; names and acronyms
                                       are never marked (spoken in the line's language)
  [pause] / [pausa] alone on a line     answer gap before the next line:
                                       max(5 s, 2 s + 0.5 s per word of that line)
  [pause N]                            N seconds

Keys: GEMINI_API_KEY, GOOGLE_CLOUD_API_KEY (+ optional GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION),
AZURE_SPEECH_KEY, AZURE_SPEECH_REGION, ELEVENLABS_API_KEY, from the environment or
from the .env file named by "envFile" in ~/.remnote-media-bridge/tts.json (or
~/.remnote-media-bridge/.env). They are never printed.

tts.json (optional): {"envFile": "...", "audioHome": "...", "geminiVoices": [...],
"geminiModel": "...", "azureVoices": [...], "elevenModel": "...", "elevenUsdPerMChars": N,
"pronunciationHome": "..." (default <audioHome>/pronunciations),
"spokenAs": {"pt": {"IMO": "Imo"}} (acronyms said as a word in that language; see SPOKEN_AS)}
("azureVoice": "..." is still read)

CLI:
  tts.py script.txt --plan              engine, calls, estimate; no API call
  tts.py script.txt [--out x.mp3] [--engine auto|gemini|azure] [--voice NAME]
  tts.py script.txt --batch WORKDIR [--out x.mp3] [--voice NAME]   Gemini API Batch Mode: half price,
                                       minutes to hours; run it again with the same WORKDIR to resume
  tts.py joins x.mp3                   the join map the mp3 carries: its script and where each call sits
                                       (see JOIN_TAG; every mp3 made since 2026-12-08)
Standard library only (certifi is used when present, for python.org builds).
"""
from __future__ import annotations

import argparse
import base64
import difflib
import hashlib
import json
import os
import random
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.request
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from xml.sax.saxutils import escape

BRIDGE_HOME = Path(os.environ.get("REMNOTE_MEDIA_BRIDGE_HOME", Path.home() / ".remnote-media-bridge"))
CONFIG_FILE = BRIDGE_HOME / "tts.json"

GEMINI_MODEL = "gemini-3.8-flash-tts"
GEMINI_VOICES = ["Kore", "Sadaltager", "Charon", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe",
                 "Autonoe", "Enceladus", "Umbriel", "Despina", "Gacrux", "Sulafat"]
AZURE_VOICE = "en-US-AndrewMultilingualNeural"
LOCALE = {"en": "en-US", "pt": "pt-BR"}

INLINE_LIMIT = 3          # <pt> terms in English lines from which "auto" picks Mixed (or Azure)
MIXED_AZURE_TERMS = 1     # Mixed: <pt> terms an English line needs to go to Azure
MAX_CALL_CHARS = 1500     # characters per API call (~2 min of speech): Azure, ElevenLabs
# Gemini TTS is a generative model: on long calls it sometimes keeps talking past the
# text (invented sentences), loops on a phrase or skips words (found 2026-11-16 on a
# 1,420-character call: 40 s of made-up content). Short calls go wrong far less often,
# and every Gemini call is checked by transcription (verify_speech) and redone if needed.
GEMINI_CALL_CHARS = 600
CALL_CHARS = {"vertex": GEMINI_CALL_CHARS, "gemini": GEMINI_CALL_CHARS}
# Every take is billed, a rejected one too, so the check stops only what spoils listening
# (the user's choice, 2026-12-07: small slips are tolerated, re-takes were the largest avoidable
# cost of the audio, at least 65% over one take per call on a book).
VERIFY_ATTEMPTS = 2       # takes per Gemini call when the transcript does not match (1 re-take)
NOAUDIO_ATTEMPTS = 3      # tries for a call Gemini refuses (no audio: little or nothing billed);
#                           the 2nd and 3rd unblock the text (unblocked), then Azure reads it
# A call fails the check when more words than max(VERIFY_MIN_WORDS, VERIFY_SHARE x words)
# are added or missing in its transcript (a quarter of it hollowed out or invented), or when it
# lasts far longer or shorter than the text warrants (a loop, a stall, a cut).
VERIFY_SHARE = 0.25
VERIFY_MIN_WORDS = 6
# ...or when VERIFY_RUN_ADDED consecutive words are added (invented text, a loop: it says what the
# text does not) or VERIFY_RUN_MISSING are missing (a whole sentence dropped; a lost clause is let
# through). Was 5 for both until 2026-12-07.
VERIFY_RUN_ADDED = 10
VERIFY_RUN_MISSING = 15
VERIFY_RUN = VERIFY_RUN_ADDED      # the old name, for callers that read it
# Billed this much over one take per call (re-takes, refusals), the audio says so: a warning on it,
# and the Corpus Reader sends a notice (the user's request, 2026-12-07: such costs must not pass unnoticed).
COST_OVERRUN = 0.10


def overrun_note(billed: float, expected: float) -> str | None:
    """'cost +N% over one take per call (US$billed for US$expected)' when billed >= expected x (1 + COST_OVERRUN)."""
    if expected <= 0 or billed < expected * (1 + COST_OVERRUN) - 1e-9:
        return None
    return (f"cost +{(billed / expected - 1) * 100:.0f}% over one take per call "
            f"(US${billed:.3f} for US${expected:.3f}): re-takes")
VERIFY_LONG = (1.4, 3.0)   # fails when seconds > expected x 1.4 + 3
VERIFY_LONG_MATCHED = (2.0, 5.0)   # ... or, when the transcript matches the text, > expected x 2 + 5 (a stall)
VERIFY_SHORT = (0.6, 2.0)  # fails when seconds < expected x 0.6 - 2
WHISPER_MODEL = Path.home() / ".incremental-remnote" / "ai-ocr" / "whisper" / "ggml-large-v3-turbo-q5_0.bin"
# Voice activity detection keeps whisper from inventing words in silences, and no carried
# context keeps it from looping ("clark clark clark…") on a long recording.
WHISPER_VAD = WHISPER_MODEL.with_name("ggml-silero-v5.1.2.bin")
GAP_S = 0.7               # silence between calls
MIN_ANSWER_PAUSE_S = 5.0
RATE = 24000              # Hz, what both engines return
TIMEOUT_S = 180
ATTEMPTS = 6

# Estimates. Speech rate in WORDS per minute of speech (pauses and gaps excluded), which
# holds across languages where characters per second do not (Portuguese words are longer:
# 6.6 characters against 5.6). Measured 2026-11-13: Gemini 144 (Portuguese note, 65 s)
# and 142 (mixed 9-minute script); Azure Andrew ~126 (one 25 s mixed clip); ElevenLabs
# ~159 (one 6 s clip, rounded down). Prices are list prices, checked 2026-11-13: check them again.
# Gemini 3.8 Flash TTS bills audio output at 25 tokens per second of speech (pauses are
# silence the helper adds, not billed): US$9 per million tokens through 2026-12-31,
# US$18 from 2027-01-01 (ai.google.dev/gemini-api/docs/pricing; the 3.1 preview was
# US$20). "geminiUsdPerMTokens" in tts.json overrides the schedule.
WORDS_PER_MIN = {"vertex": 143.0, "gemini": 143.0, "azure": 126.0, "elevenlabs": 150.0}  # mixed: per call
AZURE_LINE_BREAK_S = 0.75  # the <break/> between lines inside one Azure call
GEMINI_TOKENS_PER_S = 25.0
GEMINI_PRICE_SCHEDULE = [("2027-01-01", 18.0), ("0000-00-00", 9.0)]  # (from date, US$ per M tokens), newest first
AZURE_USD_PER_M_CHARS = 15.0
ELEVEN_MODEL = "eleven_multilingual_v2"
# ElevenLabs bills credits (1 per character on multilingual v2, 0.5 on flash/turbo) from a
# monthly plan, so a dollar figure is only indicative: ~US$0.20 per 1,000 characters.
ELEVEN_USD_PER_M_CHARS = 200.0
ELEVEN_LANGUAGE_MODELS = ("eleven_flash_v2_5", "eleven_turbo_v2_5")  # accept language_code
ELEVEN_FALLBACK_VOICES = {"George": "JBFqnCBsd6RMkjVDRZzb", "Alice": "Xb7hH8MSUJpSbSDYk0k2",
                          "Brian": "nPczCjzI2devNBz1zQrb", "Eric": "cjVigY5qzO86Huf0OWal",
                          "Matilda": "XrExE9yKIg1WjnnlVkGX", "Daniel": "onwK4e9ZLuTAKqWW03F9"}
VOICE_CACHE_S = 600

# Acronyms said as a word in one language but spelled letter by letter in another. Gemini
# pt-BR spells an all-caps "IMO" (I-eme-ó, ~0.4 s longer each time, 3 voices, 2026-11-19),
# while Brazilians say "Imo" as a word; in English I-M-O is right, so only the pt text
# changes. Whole word, case-sensitive, applied to the text sent to the engine (the script
# and the plan keep the acronym). tts.json "spokenAs": {"pt": {"ABC": "Abc"}} adds to it.
SPOKEN_AS = {"pt": {"IMO": "Imo"}}


def spoken_as(lang: str) -> dict[str, str]:
    table = dict(SPOKEN_AS.get(lang, {}))
    table.update((config().get("spokenAs") or {}).get(lang, {}))
    return table


def _first_case(word: str) -> bool:
    """A word whose first letter goes either way: a capital or small letter followed by a small one ("Euleriano",
    "popa"), not an acronym ("IMO", "MSC.137(…)", "MN")."""
    return len(word) > 1 and word[0].isalpha() and word[1].islower()


def respell(lang: str, text: str) -> str:
    """The text as the engine should get it in this language (see SPOKEN_AS). Case counts, except a word's first
    letter (_first_case): "Euleriano" also respells "euleriano", the said form taking the same first letter
    ("oileriano"; 2026-12-19, a card's "O método euleriano" was read as written).
    A reference said with its kind and subject ("A.601(15)" -> "Resolution A 601, on Manoeuvring Information") does not
    say twice what the text around it already says: "Resolution A.601(15)", "MSC.1/Circ.1580 on DP Systems"."""
    for word, said in sorted(spoken_as(lang).items(), key=lambda kv: -len(kv[0])):   # "MSC.1/Circ.1495(…)" first
        if _first_case(word) and said:
            pat = rf"(?<![\w-])[{re.escape(word[0].upper())}{re.escape(word[0].lower())}]{re.escape(word[1:])}(?![\w-])"
            text = re.sub(pat, lambda m, s=said: (s[0].upper() if m.group(0)[0].isupper() else s[0].lower()) + s[1:], text)
        elif word in text:
            pat = rf"(?<![\w-]){re.escape(word)}(?![\w-])"
            if cite := CITE_SAID.match(said):
                pat += _SUBJECT_AGAIN.format(re.escape(cite["subject"]))
            text = re.sub(pat, lambda m, s=said: _after(m.string[:m.start()], s), text)
    return text


# A respelling that says what a reference is and what it is about: "Circular MSC 1580, on DP Systems".
CITE_SAID = re.compile(r"(?P<kind>[^\W\d]+) (?P<name>[^,]*\d[^,]*), (?:on|sobre) (?P<subject>.+)$")
# The subject said again right after the reference: " on DP Systems", ", sobre <en>DP Systems</en>", " (DP Systems)".
_SUBJECT_AGAIN = (r"(?:\s*,?\s*\(?(?:on|about|sobre)\s+(?:(?:the|o|a)\s+)?(?:<(?:en|pt)>)?{0}(?:</(?:en|pt)>)?\)?(?!\w)"
                  r"|\s*\((?:<(?:en|pt)>)?{0}(?:</(?:en|pt)>)?\))?")


def _after(before: str, said: str) -> str:
    """`said` without its first word when the text just before it ends with that word: "Resolution" + "Resolution A 601"."""
    first, _, rest = said.partition(" ")
    return rest if rest and re.search(rf"(?<!\w){re.escape(first)}\s+$", before, re.I) else said


INLINE = re.compile(r"<(pt|en)>(.*?)</\1>", re.S)
# A stress mark: **a few words** inside a line, the one markdown a script may hold. Gemini TTS takes no instruction
# (a system instruction is refused, one in the text is read aloud), but it does not read these asterisks aloud and
# may lean on the words (the Corpus Reader's cloze answers, 2026-12-07). Azure and ElevenLabs get the bare words.
STRESS = re.compile(r"\*\*([^*\n]{1,80}?)\*\*")


def unstressed(text: str) -> str:
    return STRESS.sub(r"\1", text)

# Portuguese phrases an English line says in English instead of reading them in a
# Portuguese voice. The PSCPP index labels a passage the exam does not ask for "fora do
# edital"; in English that is "out of the exam syllabus" (user's wording, 2026-11-21).
# Applied when the script is parsed, so the engine choice, the estimate and the audio all
# see the English. Bare text and a <pt> mark holding exactly the phrase change; a longer
# <pt> term that merely contains it stays as written. Portuguese lines are untouched.
IN_ENGLISH = {"fora do edital": "out of the exam syllabus"}


def _phrase(pt: str) -> str:
    return re.sub(r"\s+", " ", pt.strip()).lower()


def english_phrases(text: str) -> str:
    """An English line with the IN_ENGLISH phrases said in English (see IN_ENGLISH)."""
    table = {_phrase(pt): en for pt, en in IN_ENGLISH.items()}

    def bare(s: str) -> str:
        for pt, en in table.items():
            words = r"\s+".join(map(re.escape, pt.split()))
            s = re.sub(rf"(?<!\w){words}(?!\w)", en, s, flags=re.I)
        return s

    out, pos = [], 0
    for m in INLINE.finditer(text):
        out.append(bare(text[pos:m.start()]))
        said = table.get(_phrase(m.group(2))) if m.group(1) == "pt" else None
        out.append(said or m.group(0))
        pos = m.end()
    out.append(bare(text[pos:]))
    return "".join(out)
LANG_PREFIX = re.compile(r"^\[(pt|en)\]\s*")
PAUSE = re.compile(r"^\[(?:pause|pausa)(?:\s+(\d+(?:[.,]\d+)?))?\]$", re.I)


class TTSError(RuntimeError):
    pass


class NoAudio(TTSError):
    """A generateContent answer without audio. Seen with finishReason SAFETY on a plain
    ten-token heading that the same voice read fine on every later try (2026-11-20): a
    sporadic false positive of the output filter, so the call is worth trying again."""


# --- configuration -------------------------------------------------------------------

def config() -> dict:
    try:
        return json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _read_env_file(path: Path) -> dict:
    out = {}
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out[k.strip().removeprefix("export ").strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return out


def keys() -> dict:
    """The TTS keys and ANTHROPIC_API_KEY (whatever is set)."""
    names = ("GEMINI_API_KEY", "GOOGLE_CLOUD_API_KEY", "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION",
             "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "ELEVENLABS_API_KEY",
             "ANTHROPIC_API_KEY")
    found = {}
    env_file = config().get("envFile")
    for source in (dict(os.environ),
                   _read_env_file(Path(os.path.expanduser(env_file))) if env_file else {},
                   _read_env_file(BRIDGE_HOME / ".env")):
        for n in names:
            if n not in found and source.get(n):
                found[n] = source[n]
    return found


def audio_home() -> Path:
    return Path(os.path.expanduser(config().get("audioHome") or BRIDGE_HOME / "audio"))


def pronunciation_home() -> Path:
    """Where "Add pronunciation" copies go: apart from the Read aloud audios."""
    custom = config().get("pronunciationHome")
    return Path(os.path.expanduser(custom)) if custom else audio_home() / "pronunciations"


def _tool(name: str) -> str:
    path = os.pathsep.join([os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin"])
    exe = shutil.which(name, path=path)
    if not exe:
        raise TTSError(f"{name} not found (brew install ffmpeg)")
    return exe


def _ssl_context() -> ssl.SSLContext:
    try:
        import certifi  # python.org builds ship without system certificates
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


# --- script ----------------------------------------------------------------------------

@dataclass
class Line:
    lang: str
    text: str            # with inline marks


@dataclass
class Pause:
    seconds: float


def plain(text: str) -> str:
    return unstressed(INLINE.sub(lambda m: m.group(2), text))


def parse(script: str) -> list[Line | Pause]:
    items: list[Line | Pause] = []
    lines = [l.strip() for l in script.splitlines() if l.strip()]
    for i, line in enumerate(lines):
        p = PAUSE.match(line)
        if p:
            if p.group(1):
                sec = float(p.group(1).replace(",", "."))
            else:
                nxt = LANG_PREFIX.sub("", lines[i + 1]) if i + 1 < len(lines) else ""
                sec = max(MIN_ANSWER_PAUSE_S, 2 + 0.5 * len(plain(nxt).split()))
            items.append(Pause(round(sec, 1)))
            continue
        m = LANG_PREFIX.match(line)
        lang, text = (m.group(1), line[m.end():]) if m else ("en", line)
        items.append(Line(lang, english_phrases(text) if lang == "en" else text))
    return items


def runs(lang: str, text: str) -> list[tuple[str, str]]:
    """A line -> flat [(lang, text)] runs following its inline marks."""
    out, pos = [], 0
    for m in INLINE.finditer(text):
        if m.start() > pos:
            out.append((lang, text[pos:m.start()]))
        out.append((m.group(1), m.group(2)))
        pos = m.end()
    if pos < len(text):
        out.append((lang, text[pos:]))
    return [(g, t) for g, t in out if t.strip()]


FORBIDDEN = [
    (re.compile(r"\\[\(\[]|\$"), "LaTeX: say the formula in words"),
    (re.compile(r"\*\*|__|^#|^- |^> ", re.M), "markdown: the script is plain text"),
    (re.compile(r"\[\[|\]\(|https?://|/doc/"), "reference or link: say only the name"),
    (re.compile(r"\bPDF p\.|\bp\. ?\d"), "page number: not read aloud"),
    (re.compile(r"\[…\]|\[\.\.\.\]"), "elision […]: remove it"),
    (re.compile(r"[🤖🔊📌⇒⇐⇔→←]"), "emoji or arrow: remove it"),
    (re.compile(r"\[(?!pt\]|en\]|pause|pausa)[^\]]*\]"), "brackets would be read aloud (only [pt], [en], [pause])"),
]


def check(script: str) -> list[str]:
    """Things the engine would read aloud, or broken marks."""
    errors = []
    for n, line in enumerate(script.splitlines(), 1):
        body = line.strip()
        if PAUSE.match(body):
            continue
        body = unstressed(LANG_PREFIX.sub("", body))
        for pattern, why in FORBIDDEN:
            if pattern.search(body):
                errors.append(f"line {n}: {why}: {body[:70]}")
        if re.search(r"</?(pt|en)>", INLINE.sub("", body)):
            errors.append(f"line {n}: unbalanced <pt>/<en> mark: {body[:70]}")
    return errors


def inline_count(items) -> int:
    return sum(len(INLINE.findall(i.text)) for i in items if isinstance(i, Line))


def azure_terms(items) -> int:
    """Portuguese terms marked inside English lines: what Gemini mispronounces (Spanish or
    English), and so what sends "auto" to Azure. English terms in Portuguese lines do not
    count: Gemini reads them well."""
    return sum(1 for i in items if isinstance(i, Line) and i.lang == "en"
               for m in INLINE.finditer(i.text) if m.group(1) == "pt")


def pt_terms(line: Line) -> int:
    """Portuguese terms marked in an English line (0 for a Portuguese line)."""
    return 0 if line.lang != "en" else sum(1 for m in INLINE.finditer(line.text) if m.group(1) == "pt")


def mixed_azure_terms() -> int:
    try:
        return max(1, int(config().get("mixedAzureTerms") or MIXED_AZURE_TERMS))
    except (TypeError, ValueError):
        return MIXED_AZURE_TERMS


def mixed_gemini(key_set: dict) -> str:
    """The Gemini engine Mixed uses: the Gemini API when its key is set, else Google Cloud. (Google Cloud came
    first while its free credits lasted; they ended 2026-12-07, and it is billed in full since.)"""
    return "gemini" if key_set.get("GEMINI_API_KEY") or not key_set.get("GOOGLE_CLOUD_API_KEY") else "vertex"


ENGINES = {
    "gemini": {"label": "Gemini TTS", "needs": ("GEMINI_API_KEY",), "mixes": False},
    "vertex": {"label": "Gemini TTS (Google Cloud)", "needs": ("GOOGLE_CLOUD_API_KEY",), "mixes": False},
    "azure": {"label": "Azure multilingual", "needs": ("AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"),
              "mixes": True},
    "mixed": {"label": "Gemini + Azure (mixed)",
              "needs": ("GOOGLE_CLOUD_API_KEY", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"),
              # GEMINI_API_KEY stands in for GOOGLE_CLOUD_API_KEY (see mixed_gemini)
              "alt": {"GOOGLE_CLOUD_API_KEY": "GEMINI_API_KEY"}, "mixes": True},
    "elevenlabs": {"label": "ElevenLabs", "needs": ("ELEVENLABS_API_KEY",), "mixes": False},
}
# Engines that make one call per language block (the line's language for every word).
BLOCK_ENGINES = ("vertex", "gemini", "elevenlabs")
# Engines billed per audio token (Gemini TTS); the others per character.
TOKEN_ENGINES = ("vertex", "gemini")

_eleven_voices: dict = {"at": 0.0, "voices": {}}


def eleven_voices(key: str | None = None) -> dict[str, str]:
    """First name -> voice id: the account's voices (cached), else a few stock ones."""
    key = key or keys().get("ELEVENLABS_API_KEY")
    if key and time.time() - _eleven_voices["at"] > VOICE_CACHE_S:
        _eleven_voices["at"] = time.time()
        try:
            req = urllib.request.Request("https://api.elevenlabs.io/v2/voices?page_size=100",
                                         headers={"xi-api-key": key})
            with urllib.request.urlopen(req, timeout=15, context=_ssl_context()) as res:
                found = {}
                for v in json.loads(res.read()).get("voices", []):
                    name = re.split(r"\s+-\s+", v.get("name") or "", maxsplit=1)[0].strip()
                    if name and v.get("voice_id"):
                        found.setdefault(name, v["voice_id"])
                _eleven_voices["voices"] = found
        except (OSError, ValueError):
            pass  # keep the last list (or the stock voices)
    return _eleven_voices["voices"] or ELEVEN_FALLBACK_VOICES


def engine_voices(engine: str) -> list[str]:
    """Mixed: the Gemini voices (Azure reads its lines with its first voice)."""
    cfg = config()
    if engine == "azure":
        return cfg.get("azureVoices") or [cfg.get("azureVoice") or AZURE_VOICE]
    if engine == "elevenlabs":
        return list(eleven_voices())
    return cfg.get("geminiVoices") or GEMINI_VOICES


def missing_keys(engine: str, key_set: dict) -> list[str]:
    alt = ENGINES[engine].get("alt", {})
    return [n for n in ENGINES[engine]["needs"]
            if not key_set.get(n) and not (n in alt and key_set.get(alt[n]))]


def suggest_engine(n_pt_in_en: int, available: list[str]) -> str | None:
    """Many Portuguese terms inside English lines (only Azure switches mid-sentence, see
    azure_terms): Mixed, which gives only those lines to Azure, else Azure; otherwise
    Gemini: the Gemini API before Google Cloud (Vertex), whose free credits ended 2026-12-07 (the
    Gemini API also has Batch Mode, half price: synthesize_batch). Among the available."""
    order = (["mixed", "azure", "gemini", "vertex"] if n_pt_in_en >= INLINE_LIMIT
             else ["gemini", "vertex", "azure", "mixed"]) + ["elevenlabs"]
    return next((e for e in order if e in available), None)


def choose_engine(requested: str, n_pt_in_en: int, available: list[str] | None = None) -> str | None:
    if requested and requested != "auto":
        return requested
    return suggest_engine(n_pt_in_en, list(ENGINES) if available is None else available)


def engine_note(engine: str, n_inline: int, n_azure_lines: int = 0) -> str:
    """How the engine treats the script's <pt>/<en> marks."""
    if engine == "mixed":
        if not n_azure_lines:
            return "no line has enough Portuguese terms for Azure: all read by Gemini, one voice"
        azure_voice = voice_label(engine_voices("azure")[0])
        return (f"{n_azure_lines} English line{'s' if n_azure_lines != 1 else ''} with Portuguese terms "
                f"read by Azure ({azure_voice}), the rest by Gemini: two voices")
    if not n_inline:
        return ""
    terms = f"{n_inline} marked term{'s' if n_inline != 1 else ''}"
    if ENGINES[engine]["mixes"]:
        return f"{terms} switch language mid-sentence"
    return f"{terms} read in the line's language ({ENGINES[engine]['label']} cannot switch mid-sentence)"


def _repeats(line: str, block: str) -> bool:
    """Does `line` (8+ words) repeat, word for word, a stretch already in `block`?"""
    a = " ".join(re.sub(r"[^\w]+", " ", line.lower()).split())
    b = " ".join(re.sub(r"[^\w]+", " ", block.lower()).split())
    words = a.split()
    if len(words) < 8:
        return bool(a) and len(words) >= 4 and a in b
    return any(" ".join(words[i:i + 8]) in b for i in range(0, len(words) - 7, 4))


def _pieces(text: str, limit: int) -> list[str]:
    """A line longer than `limit`, cut at sentence ends (or, failing that, at spaces)."""
    if len(text) <= limit:
        return [text]
    out, cur = [], ""
    for sent in re.split(r"(?<=[.!?;:])\s+", text):
        while len(sent) > limit:
            cut = sent.rfind(" ", 0, limit)
            cut = cut if cut > 0 else limit
            if cur:
                out.append(cur)
                cur = ""
            out.append(sent[:cut])
            sent = sent[cut:].lstrip()
        if cur and len(cur) + 1 + len(sent) > limit:
            out.append(cur)
            cur = sent
        else:
            cur = f"{cur} {sent}".strip()
    if cur:
        out.append(cur)
    return out


def azure_line(line: Line) -> bool:
    """Mixed: does this line go to Azure?"""
    return pt_terms(line) >= mixed_azure_terms()


def build_calls(items, engine: str, gemini_engine: str = "vertex", call_chars: int | None = None,
                spans: list | None = None) -> list:
    """Calls and pauses, in order. `call_chars` overrides the engine's call length (CALL_CHARS): the Corpus
    Reader's batch audio cuts shorter calls, as Gemini skips more of a long one (2026-12-07).
    Gemini, ElevenLabs: (engine, lang, text)  consecutive lines of one language, no pause between.
    Azure:  ("azure", [Line, ...])  consecutive lines, no pause between.
    Mixed: each line as Azure (azure_line) or as `gemini_engine`, so c[0] names the real engine.
    GAP_S goes between consecutive calls; a [pause] takes its place.
    `spans`, when given, gets one entry per call: {"lines": [first, past last]} in the script's lines (parse()'s
    items, one per non-empty line), with "split": True for a call that holds only part of one line (the join map)."""
    calls: list = []
    sp: list = []
    for n, it in enumerate(items):
        if isinstance(it, Pause):
            calls.append(("pause", it.seconds))
            sp.append({"lines": [n, n + 1]})
            continue
        last = calls[-1] if calls else None
        eng = engine
        if engine == "mixed":
            eng = "azure" if azure_line(it) else gemini_engine
        if eng in BLOCK_ENGINES:
            limit = call_chars or CALL_CHARS.get(eng, MAX_CALL_CHARS)
            # Gemini keeps a stress mark (**words**: the reader's cloze answers); plain() drops it, and every Gemini
            # call went out flat 2026-12-07..10 though the script held it. ElevenLabs gets the bare words.
            said = INLINE.sub(lambda m: m.group(2), it.text) if eng in TOKEN_ENGINES else plain(it.text)
            parts = _pieces(respell(it.lang, said), limit)
            for txt in parts:
                last = calls[-1] if calls else None
                # Gemini TTS tends to loop when one call repeats a passage (forum report,
                # gemini-3.8-flash-tts): a line already in the call starts a new one
                repeat = (eng in TOKEN_ENGINES and last and last[0] == eng
                          and _repeats(txt, last[2]))
                if (last and last[0] == eng and last[1] == it.lang and not repeat
                        and len(last[2]) + len(txt) <= limit):
                    calls[-1] = (eng, it.lang, last[2] + "\n\n" + txt)
                    sp[-1]["lines"][1] = n + 1
                    if len(parts) > 1:
                        sp[-1]["split"] = True
                else:
                    calls.append((eng, it.lang, txt))
                    sp.append({"lines": [n, n + 1], **({"split": True} if len(parts) > 1 else {})})
        else:
            if last and last[0] == "azure" and sum(len(f.text) for f in last[1]) + len(it.text) <= MAX_CALL_CHARS:
                last[1].append(it)
                sp[-1]["lines"][1] = n + 1
            else:
                calls.append(("azure", [it]))
                sp.append({"lines": [n, n + 1]})
    if spans is not None:
        spans.extend(sp)
    return calls


def gemini_usd_per_m_tokens() -> float:
    override = config().get("geminiUsdPerMTokens")
    if override:
        return float(override)
    today = time.strftime("%Y-%m-%d")
    return next(price for start, price in GEMINI_PRICE_SCHEDULE if today >= start)


def usd_per_m_chars(engine: str) -> float:
    if engine == "elevenlabs":
        return float(config().get("elevenUsdPerMChars") or ELEVEN_USD_PER_M_CHARS)
    return AZURE_USD_PER_M_CHARS


def voice_label(voice: str) -> str:
    """en-US-AndrewMultilingualNeural -> Andrew; Kore -> Kore."""
    m = re.match(r"^[a-z]{2}-[A-Z]{2}-(.+?)(?:Multilingual)?Neural$", voice)
    return m.group(1) if m else voice


_UNBILLED_TAGS = re.compile(r"</?(?:speak|voice)\b[^>]*>")


def azure_billed_chars(calls) -> int:
    """Azure bills every SSML character except the <speak> and <voice> tags, so the
    <lang> and <break> marks around each run count (learn.microsoft.com, Speech quotas)."""
    return sum(len(_UNBILLED_TAGS.sub("", ssml(c[1], AZURE_VOICE))) for c in calls if c[0] == "azure")


def _mixed_estimate(calls) -> tuple[float, float, int]:
    """Mixed: (seconds of speech, US$, Azure billed characters), each call at its engine's rate."""
    speech, cost = 0.0, 0.0
    for c in calls:
        if c[0] == "pause":
            continue
        if c[0] == "azure":
            secs = sum(len(plain(l.text).split()) for l in c[1]) / WORDS_PER_MIN["azure"] * 60
            secs += AZURE_LINE_BREAK_S * (len(c[1]) - 1)
        else:
            secs = len(c[2].split()) / WORDS_PER_MIN[c[0]] * 60
            cost += secs * GEMINI_TOKENS_PER_S * gemini_usd_per_m_tokens() / 1e6
        speech += secs
    billed = azure_billed_chars(calls)
    return speech, cost + billed * usd_per_m_chars("azure") / 1e6, billed


def _estimate(items, lines, engine: str, gemini_engine: str = "vertex") -> dict:
    calls = build_calls(items, engine, gemini_engine)
    n_calls = sum(1 for c in calls if c[0] != "pause")
    pauses = [c[1] for c in calls if c[0] == "pause"]
    chars = sum(len(plain(l.text)) for l in lines)
    words = sum(len(plain(l.text).split()) for l in lines)
    if engine == "mixed":
        speech, cost, billed = _mixed_estimate(calls)
        wpm = round(words / speech * 60, 1) if speech else WORDS_PER_MIN[gemini_engine]
        seconds = speech + sum(pauses) + GAP_S * max(0, n_calls - 1)
        return {"calls": n_calls, "answerPauses": pauses, "characters": chars, "billedCharacters": billed,
                "wordsPerMinute": wpm, "estSeconds": round(seconds), "estCostUsd": round(cost, 3),
                "azureLines": sum(1 for l in lines if azure_line(l))}
    speech = words / WORDS_PER_MIN[engine] * 60
    seconds = speech + sum(pauses) + GAP_S * max(0, n_calls - 1)
    if engine == "azure":
        seconds += AZURE_LINE_BREAK_S * max(0, len(lines) - n_calls)
    billed = azure_billed_chars(calls) if engine == "azure" else chars
    cost = (speech * GEMINI_TOKENS_PER_S * gemini_usd_per_m_tokens() / 1e6 if engine in TOKEN_ENGINES
            else billed * usd_per_m_chars(engine) / 1e6)
    return {"calls": n_calls, "answerPauses": pauses, "characters": chars, "billedCharacters": billed,
            "wordsPerMinute": WORDS_PER_MIN[engine],
            "estSeconds": round(seconds), "estCostUsd": round(cost, 3)}


def plan(script: str, engine: str = "auto", voice: str | None = None,
         key_set: dict | None = None) -> dict:
    """What a run would do and cost. No API call.
    `engines` lists every engine with its availability (keys set), voices, note on the
    marks and estimate; `suggested` is the one "auto" picks; `engine` the one planned."""
    errors = check(script)
    items = parse(script) if not errors else []
    lines = [i for i in items if isinstance(i, Line)]
    if not errors and not lines:
        errors = ["the script is empty"]
    if errors:
        return {"ok": False, "errors": errors}
    ks = keys() if key_set is None else key_set
    n_inline = inline_count(items)
    n_azure = azure_terms(items)
    available = [e for e in ENGINES if not missing_keys(e, ks)]
    suggested = suggest_engine(n_azure, available)
    gem = mixed_gemini(ks)
    n_azure_lines = sum(1 for l in lines if azure_line(l))
    engines = [{"id": e, "label": ENGINES[e]["label"], "available": e in available,
                "missing": missing_keys(e, ks), "voices": engine_voices(e),
                "note": engine_note(e, n_inline, n_azure_lines), **_estimate(items, lines, e, gem)}
               for e in ENGINES]
    for e in engines:   # Batch Mode (synthesize_batch): the Gemini API only
        e["batch"] = e["id"] in BATCH_ENGINES
        if e["batch"]:
            e["batchCostUsd"] = round(e["estCostUsd"] * batch_usd_per_m_tokens() / gemini_usd_per_m_tokens(), 3)
    eng = choose_engine(engine, n_azure, available)
    if eng is None:
        return {"ok": False, "engines": engines, "errors": [
            "no TTS key found: set GEMINI_API_KEY, or AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, "
            f"in the environment or the envFile named in {CONFIG_FILE}"]}
    chosen = next(e for e in engines if e["id"] == eng)
    voices = chosen["voices"]
    return {
        "ok": True, "engine": eng, "suggested": suggested, "engines": engines,
        "ready": chosen["available"], "missing": chosen["missing"],
        "voice": voice if voice in voices else (voices[0] if len(voices) == 1 else None),
        "voices": voices, "note": chosen["note"],
        "words": sum(len(plain(l.text).split()) for l in lines),
        "inlineTerms": n_inline, "title": plain(lines[0].text),
        **{k: chosen[k] for k in ("calls", "answerPauses", "characters", "billedCharacters",
                                  "wordsPerMinute", "estSeconds", "estCostUsd")},
        "batch": chosen["batch"], **({"batchCostUsd": chosen["batchCostUsd"]} if chosen["batch"] else {}),
    }


# --- engines ---------------------------------------------------------------------------

def _post(url: str, headers: dict, body: bytes, log: Callable[[str], None]) -> bytes:
    error = ""
    ctx = _ssl_context()
    for attempt in range(1, ATTEMPTS + 1):
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S, context=ctx) as res:
                return res.read()
        except urllib.error.HTTPError as e:
            error = f"HTTP {e.code}: {e.read()[:300].decode('utf-8', 'replace')}"
            if e.code == 429:          # per-minute limit: really wait
                log(f"rate limited; waiting {20 * attempt} s")
                time.sleep(20 * attempt)
                continue
            if e.code < 500:
                break
        except (urllib.error.URLError, OSError) as e:
            error = str(e)
        time.sleep(3 * attempt)
    raise TTSError(f"TTS request failed: {error}")


def _ffmpeg(*args) -> None:
    proc = subprocess.run([_tool("ffmpeg"), "-y", "-loglevel", "error", *map(str, args)],
                          capture_output=True, text=True)
    if proc.returncode:
        raise TTSError(f"ffmpeg: {proc.stderr.strip()[-300:]}")


def gemini(lang: str, text: str, dest: Path, key: str, voice: str, log) -> int:
    model = config().get("geminiModel") or GEMINI_MODEL
    body = {"contents": [{"parts": [{"text": text}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                "languageCode": LOCALE[lang],
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
    raw = _post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                {"x-goog-api-key": key, "Content-Type": "application/json"},
                json.dumps(body).encode(), log)
    return _gemini_audio(json.loads(raw), dest)


def vertex(lang: str, text: str, dest: Path, key: str, voice: str, log) -> int:
    """Gemini TTS through Google Cloud (Vertex AI); each call holds one language block,
    with its locale. Without a languageCode the model guesses the language from the text,
    and on a short Portuguese line it picked European Portuguese (2026-11-18). Without
    GOOGLE_CLOUD_PROJECT the key's own project is used (the short publisher path)."""
    cfg, ks = config(), keys()
    model = cfg.get("vertexModel") or cfg.get("geminiModel") or GEMINI_MODEL
    project = ks.get("GOOGLE_CLOUD_PROJECT")
    location = ks.get("GOOGLE_CLOUD_LOCATION") or "global"
    host = ("https://aiplatform.googleapis.com" if location == "global"
            else f"https://aiplatform.{location}.rep.googleapis.com")
    path = (f"/v1/projects/{project}/locations/{location}/publishers/google/models/{model}"
            if project else f"/v1/publishers/google/models/{model}")
    body = {"contents": [{"role": "user", "parts": [{"text": text}]}],
            "generationConfig": {"responseModalities": ["AUDIO"],
                                 "speechConfig": {"languageCode": LOCALE[lang],
                                                  "voiceConfig": {"voice": voice}}}}
    raw = _post(f"{host}{path}:generateContent",
                {"x-goog-api-key": key, "Content-Type": "application/json"},
                json.dumps(body).encode(), log)
    return _gemini_audio(json.loads(raw), dest)


def unblocked(text: str, attempt: int) -> str:
    """The text for this Gemini try. Short fragments split by a blank line ("Restricted
    Channel.\n\nCanais dragados.", from a Classifique list) come back finishReason SAFETY on
    every try, while the same words split by a single line break or a space pass
    (gemini-3.8-flash-tts, 2026-11-20). A refused call is retried that way, and then flat."""
    if attempt == 2:
        return re.sub(r"\n\s*\n", "\n", text)
    if attempt >= 3:
        return " ".join(text.split())
    return text


def _gemini_audio(d: dict, dest: Path) -> int:
    """A generateContent answer -> WAV at dest; returns the audio tokens billed."""
    try:
        data = d["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
    except (KeyError, IndexError):
        raise NoAudio(f"Gemini returned no audio: {json.dumps(d)[:400]}")
    audio = base64.b64decode(data)
    if audio[:4] == b"RIFF":
        dest.write_bytes(audio)
    else:   # raw 16-bit PCM
        pcm = dest.with_suffix(".pcm")
        pcm.write_bytes(audio)
        _ffmpeg("-f", "s16le", "-ar", RATE, "-ac", 1, "-i", pcm, dest)
    return int(d.get("usageMetadata", {}).get("candidatesTokenCount", 0))


LINE_BREAK = "<break/>"  # strength medium = 750 ms; 8 billed characters (a timed one is 21)


def ssml(lines: list[Line], voice: str) -> str:
    """One <voice> per language run (inside a single <voice>, word-level <lang> is
    ignored), but consecutive lines in one language share their run, and lines are
    separated by a bare <break/>: Azure bills the <lang> and <break> markup."""
    merged: list[list[str]] = []
    for ln in lines:
        rs = runs(ln.lang, ln.text)
        for i, (g, t) in enumerate(rs):
            piece = escape(respell(g, unstressed(t))) + (LINE_BREAK if i == len(rs) - 1 else "")
            if merged and merged[-1][0] == g:
                merged[-1][1] += piece
            else:
                merged.append([g, piece])
    if merged and merged[-1][1].endswith(LINE_BREAK):  # the gap between calls follows
        merged[-1][1] = merged[-1][1][: -len(LINE_BREAK)]
    parts = [f'<voice name="{voice}"><lang xml:lang="{LOCALE[g]}">{t}</lang></voice>' for g, t in merged]
    return ('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">'
            + "".join(parts) + "</speak>")


def azure(lines: list[Line], dest: Path, key: str, region: str, voice: str, log) -> None:
    region = region.lower().replace(" ", "")
    dest.write_bytes(_post(
        f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
        {"Ocp-Apim-Subscription-Key": key, "Content-Type": "application/ssml+xml",
         "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm", "User-Agent": "remnote-media-bridge"},
        ssml(lines, voice).encode("utf-8"), log))


def elevenlabs(lang: str, text: str, dest: Path, key: str, voice: str, log) -> None:
    model = config().get("elevenModel") or ELEVEN_MODEL
    voice_id = eleven_voices(key).get(voice, voice)
    body = {"text": unstressed(text), "model_id": model}
    if model in ELEVEN_LANGUAGE_MODELS:
        body["language_code"] = lang
    pcm = dest.with_suffix(".pcm")
    pcm.write_bytes(_post(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=pcm_{RATE}",
        {"xi-api-key": key, "Content-Type": "application/json"}, json.dumps(body).encode(), log))
    _ffmpeg("-f", "s16le", "-ar", RATE, "-ac", 1, "-i", pcm, dest)


def silence(seconds: float, dest: Path) -> Path:
    _ffmpeg("-f", "lavfi", "-i", f"anullsrc=r={RATE}:cl=mono", "-t", seconds, "-c:a", "pcm_s16le", dest)
    return dest


def duration(path: Path) -> float:
    r = subprocess.run([_tool("ffprobe"), "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", str(path)], capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


# --- the join map: how an mp3 was put together -----------------------------------------
# Every mp3 this script joins carries, in its own tags (ID3 TXXX "ie_joins", so it travels with the file into
# RemNote, iCloud, a copy), the script it says and where each call of it sits: {"v", "script", "linesSha1",
# "lines", "voice", "seconds", "calls": [{"from", "to", "lines": [first, past last], "split"?, "engine"?, "lang"?,
# "pause"?, "kept"?}]}, times in seconds, lines counted from 0 among the script's non-empty lines. A boundary
# between two calls is a clean cut that needs no guessing: the gap of silence between them. An audio can then be
# made current after its text changed by speaking anew only the calls the change touches (the Corpus Reader's
# patch, 2026-12-08; Read Aloud's own re-record is to come). Decoding and encoding again drops the tags: whatever
# joins audio writes a new map (join_parts).
JOIN_TAG = "ie_joins"
JOIN_MAP_VERSION = 1


def script_lines(script: str) -> list[str]:
    """The script's lines as the join map counts them: non-empty, stripped (parse()'s items)."""
    return [l.strip() for l in script.splitlines() if l.strip()]


def lines_sha1(lines: list[str]) -> str:
    return hashlib.sha1("\n".join(lines).encode("utf-8")).hexdigest()


def wav_seconds(path: Path) -> float:
    try:
        with wave.open(str(path), "rb") as w:
            return w.getnframes() / float(w.getframerate())
    except (wave.Error, EOFError, OSError):
        return duration(path)


def join_parts(parts: list, out: Path, script: str, voice: str | None = None, extra: dict | None = None) -> dict:
    """[(wav, entry or None), …] in order → the mp3 at `out` (mono, RATE, 64 kbps) with its join map in its tags.
    `entry` is the call's {"lines": [a, b], …} (None: silence between calls), or a list of them, each with "at":
    [from, to] in seconds within that wav (a stretch of an older recording that holds several calls). Returns
    the map. `extra` adds fields to the map (Read Aloud: "source", the note's outline the script was written from)."""
    t, calls = 0.0, []
    for wav, entry in parts:
        secs = wav_seconds(Path(wav))
        for e in (entry if isinstance(entry, list) else [entry] if entry is not None else []):
            a, b = e.get("at") or (0.0, secs)
            calls.append({**{k: v for k, v in e.items() if k != "at"}, "from": round(t + max(0.0, a), 3),
                          "to": round(t + min(secs, b), 3)})
        t += secs
    lines = script_lines(script)
    jm = {"v": JOIN_MAP_VERSION, "script": "\n".join(lines), "linesSha1": lines_sha1(lines), "lines": len(lines),
          "voice": voice, "seconds": round(t, 3), "calls": calls, **(extra or {})}
    out = Path(out)
    listing = out.with_name(out.stem + ".list.txt")
    listing.write_text("".join(f"file '{Path(w).resolve()}'\n" for w, _ in parts))
    try:
        _ffmpeg("-f", "concat", "-safe", "0", "-i", listing, "-ar", RATE, "-ac", 1, "-b:a", "64k",
                "-metadata", f"{JOIN_TAG}={json.dumps(jm, ensure_ascii=False, separators=(',', ':'))}", out)
    finally:
        listing.unlink(missing_ok=True)
    return jm


def read_joins(mp3: Path) -> dict | None:
    """The join map an mp3 carries (join_parts), or None: an mp3 made before 2026-12-08, or encoded again since."""
    r = subprocess.run([_tool("ffprobe"), "-v", "error", "-show_entries", f"format_tags={JOIN_TAG}", "-of", "json",
                        str(mp3)], capture_output=True, text=True)
    try:
        raw = (json.loads(r.stdout).get("format") or {}).get("tags", {}).get(JOIN_TAG)
        jm = json.loads(raw) if raw else None
    except ValueError:
        return None
    return jm if isinstance(jm, dict) and jm.get("v") == JOIN_MAP_VERSION and isinstance(jm.get("calls"), list) else None


# --- checking what a generative engine said ------------------------------------------

def _whisper() -> tuple[str, Path] | None:
    """whisper.cpp's CLI and model, or None (then only the duration is checked).
    tts.json: "whisperCli", "whisperModel"; "verifySpeech": false turns the check off."""
    cfg = config()
    if cfg.get("verifySpeech") is False:
        return None
    cli = cfg.get("whisperCli") or shutil.which("whisper-cli") or "/opt/homebrew/bin/whisper-cli"
    model = Path(cfg.get("whisperModel") or WHISPER_MODEL).expanduser()
    return (cli, model) if Path(cli).exists() and model.exists() else None


_UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
_TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def _en_number(n: int) -> str:
    """140 -> 'one hundred and forty' (British 'and'), up to 9,999; else the digits."""
    if n < 20:
        return _UNITS[n]
    if n < 100:
        return _TENS[n // 10] + ("" if n % 10 == 0 else " " + _UNITS[n % 10])
    if n < 1000:
        rest = n % 100
        return _UNITS[n // 100] + " hundred" + ("" if rest == 0 else " and " + _en_number(rest))
    if n < 10000:
        rest = n % 1000
        return (_UNITS[n // 1000] + " thousand"
                + ("" if rest == 0 else (" and " if rest < 100 else " ") + _en_number(rest)))
    return str(n)


_PT_UNITS = ("zero um dois tres quatro cinco seis sete oito nove dez onze doze treze catorze quinze "
             "dezesseis dezessete dezoito dezenove").split()
_PT_TENS = "_ _ vinte trinta quarenta cinquenta sessenta setenta oitenta noventa".split()
_PT_HUNDREDS = "_ cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos".split()


def _pt_number(n: int) -> str:
    """2026 -> 'dois mil e vinte e seis', up to 9,999; else the digits. Accents left out,
    as _norm_words strips them before numbers are spelled."""
    if n < 20:
        return _PT_UNITS[n]
    if n < 100:
        return _PT_TENS[n // 10] + ("" if n % 10 == 0 else " e " + _PT_UNITS[n % 10])
    if n < 1000:
        if n == 100:
            return "cem"
        rest = n % 100
        return _PT_HUNDREDS[n // 100] + ("" if rest == 0 else " e " + _pt_number(rest))
    if n < 10000:
        rest = n % 1000
        head = "mil" if n < 2000 else _PT_UNITS[n // 1000] + " mil"
        if rest == 0:
            return head
        # "e" before a round hundred or anything under 100: dois mil e trezentos, dois mil e seis
        return head + (" e " if rest < 100 or rest % 100 == 0 else " ") + _pt_number(rest)
    return str(n)


# Portuguese forms a spelled number can take in the text but not in _pt_number
_PT_SPELLING = {"uma": "um", "duas": "dois", "quatorze": "catorze",
                "sessao": "secao", "sessoes": "secoes"}     # whisper hears "secao" as "sessao"
_PT_FEMININE_HUNDREDS = re.compile(r"(?<=[a-z]{3})entas$")

# British and American spellings compared as one (scripts are British, whisper American)
_SPELLING = [(re.compile(r"oeuvre(s?)$"), r"euver\1"), (re.compile(r"oeuvr(ed|ing)$"), r"euver\1"),
             (re.compile(r"(?<=[a-z])tre(s?)$"), r"ter\1"),
             (re.compile(r"our(s?)$"), r"or\1"), (re.compile(r"(?<=[a-z]{3})is(e|ed|es|ing)$"), r"iz\1")]


def _norm_words(text: str, lang: str = "en") -> list[str]:
    """Words to compare a script line with its transcript. Numbers are spelled in the
    line's language: whisper writes "20 de novembro de 2026" where the script says
    "vinte de novembro de dois mil e vinte e seis" (spelled in English, every take of
    such a line failed as words added and missing, and was paid for three times)."""
    pt = lang == "pt"
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    if pt:
        t = re.sub(r"(\d)\.(\d{3})\b", r"\1\2", t)  # 1.500 = mil e quinhentos
    else:
        t = re.sub(r"(\d),(\d{3})", r"\1\2", t)
    speller = _pt_number if pt else _en_number
    t = re.sub(r"\d+", lambda m: f" {speller(int(m.group()))} " if len(m.group()) <= 4 else m.group(), t)
    out = []
    for w in re.sub(r"[^a-z0-9]+", " ", t).split():
        if pt:
            w = _PT_FEMININE_HUNDREDS.sub("entos", _PT_SPELLING.get(w, w))
        else:
            for pat, rep in _SPELLING:
                w = pat.sub(rep, w)
        out.append(w)
    return out


def transcribe(wav: Path, lang: str, vad: bool = True) -> str | None:
    w = _whisper()
    if not w:
        return None
    w16 = wav.with_name(wav.stem + "_16k.wav")
    _ffmpeg("-i", wav, "-ar", 16000, "-ac", 1, w16)
    try:
        vad_model = Path(config().get("whisperVadModel") or WHISPER_VAD).expanduser()
        extra = ["--vad", "-vm", str(vad_model)] if vad and vad_model.exists() else []
        r = subprocess.run([w[0], "-m", str(w[1]), "-f", str(w16), "-l", lang, "-nt", "-np",
                            "-mc", "0", *extra],
                           capture_output=True, text=True, timeout=600)
    except (OSError, subprocess.TimeoutExpired):
        return None
    finally:
        w16.unlink(missing_ok=True)
    return r.stdout if r.returncode == 0 else None


def verify_speech(text: str, wav: Path, lang: str, engine: str, vad: bool = True) -> dict:
    """Did the audio say the text? {seconds, expected, added, missing, problem}. `problem`
    is None when it did. Words come from a local whisper transcript when available.
    vad=False transcribes without the VAD model: a second opinion on a take that failed
    with it (the VAD sometimes drops a stretch the take did say, which reads as "N words in
    a row missing"; seen on the Corpus Reader's batch audio, 2026-12-07).
    A take whose words all check out may run up to VERIFY_LONG_MATCHED: a list of acronyms
    or figures is read slower than the words-per-minute estimate, and a loop or an invented
    sentence would show as added words."""
    n = len(_norm_words(text, lang))
    secs = duration(wav)
    expected = n / WORDS_PER_MIN.get(engine, 143.0) * 60
    res = {"seconds": round(secs, 1), "expected": round(expected, 1)}
    problems = []
    heard = transcribe(wav, lang, vad)
    if heard is not None:
        res.update(compare_words(text, heard, lang))
        problems = res.pop("problems")
    long_ = VERIFY_LONG_MATCHED if heard is not None and not problems else VERIFY_LONG
    if secs > expected * long_[0] + long_[1]:
        problems.insert(0, f"{secs:.0f} s for ~{expected:.0f} s of text")
    elif secs < expected * VERIFY_SHORT[0] - VERIFY_SHORT[1]:
        problems.insert(0, f"only {secs:.0f} s for ~{expected:.0f} s of text")
    res["problem"] = "; ".join(problems) or None
    return res


# Words that whisper writes as figures, symbols or one acronym ("P A P" -> "PAP", "zero oito zero zero" -> "0800",
# "tres ponto tres" -> "3.3", "quinto" -> "5º", "dolares" -> "US$"), after _norm_words (no accents, numbers spelled).
# On 2026-12-11 every one of 24 sampled takes still failing after two batch rounds failed on such notation only,
# never on a word the take left out or made up (the Corpus Reader's audio, its notices of +13% and +33%).
_NOTATION_WORDS = set("""
zero um uma dois duas tres quatro cinco seis sete oito nove dez onze doze treze catorze quatorze quinze dezesseis
dezessete dezoito dezenove vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem cento duzentos
trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos mil milhao milhoes bilhao bilhoes e
primeiro primeira segundo segunda terceiro terceira quarto quarta quinto quinta sexto sexta setimo setima oitavo
oitava nono nona decimo decima vigesimo trigesimo
one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen
nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion and oh
first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth twentieth thirtieth
ponto traco virgula barra menos mais por cento point dash slash minus plus percent comma dot hyphen
dolar dolares americanos real reais euro euros libra libras dollar dollars pound pounds us
""".split())
# Separators whisper writes as punctuation: a gap made only of these is not a word left out
_NOTATION_SEPARATORS = {"ponto", "traco", "virgula", "barra", "point", "dash", "slash", "comma", "dot", "hyphen"}


def _notation(words: list[str]) -> bool:
    return all(len(w) == 1 or w.isdigit() or w in _NOTATION_WORDS for w in words)


def compare_words(text: str, heard: str, lang: str) -> dict:
    """The script's words against a transcript: {added, missing, words, run_added, run_missing, problems}.
    A stretch where the two differ only in notation is not counted:
    - the same letters once the spaces are gone ("a t p r" / "atpr", "sub net" / "subnet", "alinea" / "a linea",
      "por que" / "porque");
    - a script stretch made only of spelled letters, number words, ordinals, separators or currency where whisper
      heard no more words than it holds ("zero oito zero zero" / "800", "m s c" / "msc", "quinto" / "5"), or heard
      only such words too ("two one eight two point zero" / "2182.0", spelled "two thousand one hundred and…");
    - separators the transcript left out ("tres ponto tres" / "3.3": "ponto" is the dot), and an "and" / "e" it
      put in ("one hundred and twenty-three").
    A real slip still counts: a sentence left out is a gap of ordinary words, an invented one adds ordinary words.
    A figure read wrong ("vinte" for "trinta") is not caught: whisper's notation hides it either way."""
    a, b = _norm_words(text, lang), _norm_words(heard, lang)
    added = missing = run_add = run_miss = 0
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            continue
        said, got = a[i1:i2], b[j1:j2]
        if op == "replace" and "".join(said) == "".join(got):
            continue
        if op == "replace" and _notation(said) and (len(got) <= len(said) or _notation(got)):
            continue
        if op == "delete" and all(w in _NOTATION_SEPARATORS for w in said):
            continue
        if op == "insert" and all(w in ("and", "e") for w in got):     # "one hundred (and) twenty-three"
            continue
        added, missing = added + len(got), missing + len(said)
        run_add, run_miss = max(run_add, len(got)), max(run_miss, len(said))
    allowed = max(VERIFY_MIN_WORDS, VERIFY_SHARE * len(a))
    problems = []
    if added > allowed:
        problems.append(f"{added} words added")
    if missing > allowed:
        problems.append(f"{missing} of {len(a)} words missing")
    if run_add >= VERIFY_RUN_ADDED and added <= allowed:
        problems.append(f"{run_add} words in a row added")
    if run_miss >= VERIFY_RUN_MISSING and missing <= allowed:
        problems.append(f"{run_miss} words in a row missing")
    return {"added": added, "missing": missing, "words": len(a), "run_added": run_add, "run_missing": run_miss,
            "problems": problems}


def check_take(text: str, wav: Path, lang: str, engine: str) -> tuple[dict, int]:
    """A take's check and score (added + missing words, +1000 with a problem; lower is better): whisper with the
    VAD model, and when that fails, a second opinion without it, the better of the two kept. The VAD sometimes
    drops a stretch the take did say: about 6 in 10 of the "N words in a row missing" were that (2026-12-07); and
    without the VAD whisper may invent words in a silence, so it is only the second opinion."""
    def score(c: dict) -> int:
        return c.get("added", 0) + c.get("missing", 0) + (1000 if c["problem"] else 0)
    chk = verify_speech(text, wav, lang, engine)
    if chk["problem"]:
        second = verify_speech(text, wav, lang, engine, vad=False)
        if score(second) < score(chk):
            chk = second
    return chk, score(chk)


def synthesize(script: str, out: Path, engine: str = "auto", voice: str | None = None,
               key_set: dict | None = None,
               progress: Callable[[str], None] | None = None, extra: dict | None = None,
               _update: dict | None = None) -> dict:
    """Script -> mono 64 kbps mp3 at `out`. Returns a summary; raises TTSError. `extra`: more fields for the join
    map. `_update` (update() only): {"calls", "spans", "wav"}: the layout update_layout made, whose ("kept", from,
    to, entry) calls are cut from `wav`, the old audio decoded, instead of spoken."""
    log = progress or (lambda _msg: None)
    ks = key_set if key_set is not None else keys()
    if engine not in ("auto", *ENGINES):
        raise TTSError(f"unknown engine {engine!r}")
    p = plan(script, engine, voice, key_set=ks)
    if not p["ok"]:
        raise TTSError("script problems:\n  " + "\n  ".join(p["errors"]))
    eng = p["engine"]
    if p["missing"]:
        raise TTSError(f"missing {', '.join(p['missing'])} (environment, or the envFile in {CONFIG_FILE})")
    voice = voice if voice in p["voices"] else random.choice(p["voices"])
    # Mixed: `voice` is the Gemini one; Azure reads its lines with its first voice.
    azure_voice = engine_voices("azure")[0] if eng == "mixed" else voice

    spans: list = []
    if _update:
        calls, spans = _update["calls"], _update["spans"]
    else:
        calls = build_calls(parse(script), eng, mixed_gemini(ks), spans=spans)
    total = sum(1 for c in calls if c[0] not in ("pause", "kept"))
    used = {c[0] for c in calls if c[0] != "pause"}
    out = Path(out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="tts-", dir=out.parent))
    tokens, done, prev_speech, parts = 0, 0, False, []
    kept_tokens = 0       # the tokens of the takes used: what one take per call would have cost
    retries, warnings, azure_chars = 0, [], 0
    try:
        for i, c in enumerate(calls):
            if c[0] == "pause":
                parts.append((silence(c[1], tmp / f"p_{i:03d}.wav"), {**spans[i], "pause": c[1]}))
                prev_speech = False
                continue
            if prev_speech:
                parts.append((silence(GAP_S, tmp / f"g_{i:03d}.wav"), None))
            if c[0] == "kept":      # a call of the old audio, cut where it begins and ends (exact: the join map)
                w = tmp / f"k_{i:03d}.wav"
                _ffmpeg("-i", _update["wav"], "-ss", f"{c[1]:.3f}", "-to", f"{c[2]:.3f}", "-ar", RATE, "-ac", 1, w)
                parts.append((w, {**c[3], **spans[i], "kept": True}))
                prev_speech = True
                continue
            done += 1
            log(f"{ENGINES[c[0]]['label']} {done}/{total}")
            w = tmp / f"s_{i:03d}.wav"
            if c[0] in TOKEN_ENGINES:
                best, takes = None, 0
                for attempt in range(1, NOAUDIO_ATTEMPTS + 1):
                    wa = tmp / f"s_{i:03d}_{attempt}.wav"
                    text = unblocked(c[2], attempt)
                    try:
                        if c[0] == "vertex":
                            got = vertex(c[1], text, wa, ks["GOOGLE_CLOUD_API_KEY"], voice, log)
                        else:
                            got = gemini(c[1], text, wa, ks["GEMINI_API_KEY"], voice, log)
                        tokens += got
                    except NoAudio as e:
                        retries += 1
                        reason = (re.search(r'"finishReason": "(\w+)"', str(e)) or [None, "empty answer"])[1]
                        if attempt < NOAUDIO_ATTEMPTS:
                            log(f"call {done}: no audio ({reason}); trying again ({attempt + 1}/{NOAUDIO_ATTEMPTS})")
                            continue
                        if best is not None:
                            log(f"call {done}: no audio ({reason}); keeping the best take")
                            break
                        if missing_keys("azure", ks):
                            raise NoAudio(f"call {done}/{total} ({c[1]}: {c[2][:120]!r}) blocked "
                                          f"{NOAUDIO_ATTEMPTS} times, and no Azure key to read it instead. {e}") from e
                        log(f"call {done}: no audio ({reason}) {NOAUDIO_ATTEMPTS} times; reading it with Azure")
                        azure([Line(c[1], unblocked(c[2], NOAUDIO_ATTEMPTS))], wa, ks["AZURE_SPEECH_KEY"],
                              ks["AZURE_SPEECH_REGION"], engine_voices("azure")[0], log)
                        azure_chars += len(c[2])
                        warnings.append(f"call {done} ({c[2][:50]}…): Gemini refused it {NOAUDIO_ATTEMPTS} times "
                                        f"({reason}); read by Azure")
                        best = (0, wa, {"problem": None}, 0)
                        break
                    chk, score = check_take(text, wa, c[1], c[0])
                    if best is None or score < best[0]:
                        best = (score, wa, chk, got)
                    takes += 1
                    if not chk["problem"]:
                        break
                    if takes >= VERIFY_ATTEMPTS or attempt >= NOAUDIO_ATTEMPTS:
                        log(f"call {done}: {chk['problem']}; keeping the best take")
                        break
                    retries += 1
                    log(f"call {done}: {chk['problem']}; trying again ({takes + 1}/{VERIFY_ATTEMPTS})")
                kept_tokens += best[3]
                shutil.move(best[1], w)
                if best[2]["problem"]:
                    warnings.append(f"call {done} ({c[2][:50]}…): {best[2]['problem']}")
            elif c[0] == "elevenlabs":
                elevenlabs(c[1], c[2], w, ks["ELEVENLABS_API_KEY"], voice, log)
            else:
                azure(c[1], w, ks["AZURE_SPEECH_KEY"], ks["AZURE_SPEECH_REGION"], azure_voice, log)
            parts.append((w, {**spans[i], "engine": c[0], **({"lang": c[1]} if isinstance(c[1], str) else {})}))
            prev_speech = True
        log("joining")
        joins = join_parts(parts, out, script, voice, extra)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    secs = round(duration(out), 1)
    label = voice_label(voice)
    if eng == "mixed":
        azure_chars += azure_billed_chars(calls)  # Azure bills the SSML markup too
        label = " + ".join([voice_label(voice)] * bool(used & set(TOKEN_ENGINES))
                           + [voice_label(azure_voice)] * ("azure" in used)) or label
    summary = {"file": str(out), "engine": eng, "voice": voice, "voiceLabel": label,
               "seconds": secs, "characters": p["characters"], "inlineTerms": p["inlineTerms"],
               "answerPauses": len(p["answerPauses"]), "title": p["title"],
               "retries": retries, "warnings": warnings, "joinCalls": len(joins["calls"])}
    if _update:
        summary["keptCalls"] = sum(1 for c in calls if c[0] == "kept")
        summary["spokenCalls"] = total
    if eng in TOKEN_ENGINES or eng == "mixed":
        summary["audioTokens"] = tokens
        azure_usd = azure_chars * usd_per_m_chars("azure") / 1e6
        summary["costUsd"] = round(tokens * gemini_usd_per_m_tokens() / 1e6 + azure_usd, 3)
        summary["expectedUsd"] = round(kept_tokens * gemini_usd_per_m_tokens() / 1e6 + azure_usd, 3)
        note = overrun_note(tokens * gemini_usd_per_m_tokens() / 1e6 + azure_usd, summary["expectedUsd"])
        if note:
            warnings.append(note)
    elif _update:            # only what was spoken is billed
        billed = (azure_billed_chars(calls) if eng == "azure"
                  else sum(len(c[2]) for c in calls if c[0] == "elevenlabs"))
        summary["costUsd"] = round(billed * usd_per_m_chars(eng) / 1e6, 3)
    else:
        summary["costUsd"] = round(p["billedCharacters"] * usd_per_m_chars(eng) / 1e6, 3)
    return summary


# --- Update: speak anew only what a changed script changed -------------------------------
#
# An audio that carries its join map (every one made since 2026-12-08) knows which script lines each of its calls
# says, and where the call begins and ends. When the script changes (the note was edited), its lines are matched
# against the map's script (difflib): an old call whose lines are all still there, word for word and in a row, is
# kept, cut from the old audio where it begins and ends; the lines left over are spoken anew, in the old audio's
# voice, as calls of their own; [pause] lines become silence again. The result is joined with a new map, so the
# next update works the same way. Pieces of one long line split over several calls are kept only together.

UPDATE_KEEP = ("engine", "lang", "split")   # what a kept call's entry carries over from the old map


def update_engine(jm: dict, ks: dict, requested: str | None = None) -> str | None:
    """The engine an update speaks in: the requested one, else the old audio's (Gemini's API when its Cloud
    credits are gone), so the new lines sound like the old ones."""
    available = [e for e in ENGINES if not missing_keys(e, ks)]
    if requested and requested != "auto":
        return requested
    used = {c.get("engine") for c in jm.get("calls") or [] if c.get("engine")}
    gem = used & set(TOKEN_ENGINES)
    if gem and "azure" in used:
        eng = "mixed"
    elif gem:
        eng = next(iter(gem))
        if eng not in available:
            eng = next((e for e in TOKEN_ENGINES if e in available), eng)
    elif used:
        eng = next(iter(used))
    else:
        return None
    return eng


def update_layout(jm: dict, script: str, eng: str, ks: dict) -> dict:
    """The new script laid out over the old audio's calls: {"calls", "spans"} for synthesize(_update=…), with
    ("kept", from, to, entry) for an old call it keeps, and counts for the plan."""
    import difflib
    old = (jm.get("script") or "").split("\n") if jm.get("script") else []
    new = script_lines(script)
    items = parse(script)
    to_new: dict[int, int] = {}
    for tag, a0, a1, b0, b1 in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if tag == "equal":
            to_new.update({a0 + k: b0 + k for k in range(a1 - a0)})
    speech = [(j, c) for j, c in enumerate(jm.get("calls") or [])
              if "pause" not in c and isinstance(c.get("lines"), list) and len(c["lines"]) == 2
              and c["lines"][1] > c["lines"][0] and isinstance(c.get("from"), (int, float))]

    def fits(c) -> bool:   # every line still there, in a row, and not a [pause] line
        a, b = c["lines"]
        if any(k not in to_new for k in range(a, b)):
            return False
        if to_new[b - 1] - to_new[a] != b - a - 1:
            return False
        return all(isinstance(items[to_new[k]], Line) for k in range(a, b))
    kept = {j for j, c in speech if fits(c)}
    # A line said by more than one call (a long one, split) is kept only if all of them are.
    while True:
        drop = set()
        for j, c in speech:
            if j in kept:
                a, b = c["lines"]
                for k in range(a, b):
                    if any(j2 not in kept for j2, c2 in speech if c2["lines"][0] <= k < c2["lines"][1]):
                        drop.add(j)
        if not drop:
            break
        kept -= drop
    covered = {to_new[k] for j, c in speech if j in kept for k in range(*c["lines"])}
    units = []   # (new line, order, kind, payload)
    for j, c in speech:
        if j in kept:
            a, b = c["lines"]
            units.append((to_new[a], 0, j, ("kept", float(c["from"]), float(c["to"]),
                                             {k: v for k, v in c.items() if k in UPDATE_KEEP}),
                           {"lines": [to_new[a], to_new[b - 1] + 1]}))
    run: list[int] = []

    def flush():
        if run:
            sp: list = []
            calls = build_calls([items[n] for n in run], eng, mixed_gemini(ks), spans=sp)
            for k, (c, e) in enumerate(zip(calls, sp)):
                units.append((run[0], 1, k, c, {**e, "lines": [e["lines"][0] + run[0], e["lines"][1] + run[0]]}))
            run.clear()
    for n, it in enumerate(items):
        if n in covered:
            flush()
        elif isinstance(it, Pause):
            flush()
            units.append((n, 1, 0, ("pause", it.seconds), {"lines": [n, n + 1]}))
        else:
            run.append(n)
    flush()
    units.sort(key=lambda u: u[:3])
    calls, spans = [u[3] for u in units], [u[4] for u in units]
    spoken = [c for c in calls if c[0] not in ("pause", "kept")]
    said = {n for c, e in zip(calls, spans) if c[0] not in ("pause", "kept") for n in range(*e["lines"])}
    return {"calls": calls, "spans": spans, "keptCalls": len(kept), "oldCalls": len(speech),
            "spokenCalls": len(spoken), "spokenLines": sorted(said), "lines": len(new),
            "keptSeconds": round(sum(c[2] - c[1] for c in calls if c[0] == "kept"), 1)}


def update_plan(old_mp3: Path, script: str, engine: str | None = None, key_set: dict | None = None,
                jm: dict | None = None) -> dict:
    """What an update of `old_mp3` to `script` would do and cost: no API call. {"ok", "hasMap", "voice", "engine",
    "oldCalls", "keptCalls", "spokenCalls", "spokenLines" (the new script's line numbers, from 0), "lines",
    "estCostUsd" (the update), "wholeCostUsd" (the whole script anew, same engine), "oldScript"}."""
    jm = jm if jm is not None else read_joins(Path(old_mp3))
    if jm is None:
        return {"ok": False, "hasMap": False,
                "errors": ["this audio carries no join map (made before 2026-12-08): generate it anew"]}
    errors = check(script) if script.strip() else ["the script is empty"]
    if errors:
        return {"ok": False, "hasMap": True, "errors": errors, "oldScript": jm.get("script") or "",
                "oldSource": jm.get("source")}
    ks = keys() if key_set is None else key_set
    eng = update_engine(jm, ks, engine)
    if eng is None:
        return {"ok": False, "hasMap": True, "errors": ["the old audio does not say which engine made it"],
                "oldScript": jm.get("script") or "", "oldSource": jm.get("source")}
    lay = update_layout(jm, script, eng, ks)
    spoken = [c for c in lay["calls"] if c[0] not in ("pause", "kept")]
    lines = [l for c in spoken for l in (c[1] if c[0] == "azure" else [Line(c[1], c[2])])]
    est = _estimate(lines, lines, eng, mixed_gemini(ks)) if lines else {"estCostUsd": 0.0, "estSeconds": 0}
    whole = plan(script, eng, jm.get("voice"), key_set=ks)
    return {"ok": True, "hasMap": True, "engine": eng, "voice": jm.get("voice"),
            "ready": not missing_keys(eng, ks), "missing": missing_keys(eng, ks),
            **{k: lay[k] for k in ("oldCalls", "keptCalls", "spokenCalls", "spokenLines", "lines", "keptSeconds")},
            "estCostUsd": est["estCostUsd"], "spokenSeconds": est["estSeconds"],
            "wholeCostUsd": whole.get("estCostUsd") if whole.get("ok") else None,
            "estSeconds": whole.get("estSeconds") if whole.get("ok") else None,
            "oldScript": jm.get("script") or "", "oldSource": jm.get("source")}


def update(old_mp3: Path, script: str, out: Path, engine: str | None = None, key_set: dict | None = None,
           progress: Callable[[str], None] | None = None, extra: dict | None = None) -> dict:
    """`old_mp3` made current for `script`: its calls whose lines did not change are kept, the rest spoken anew
    (update_layout). Returns synthesize()'s summary with "keptCalls" and "spokenCalls"; raises TTSError."""
    ks = key_set if key_set is not None else keys()
    jm = read_joins(Path(old_mp3))
    if jm is None:
        raise TTSError("this audio carries no join map (made before 2026-12-08): generate it anew")
    eng = update_engine(jm, ks, engine)
    if eng is None:
        raise TTSError("the old audio does not say which engine made it")
    lay = update_layout(jm, script, eng, ks)
    out = Path(out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    wav = out.with_name(out.stem + ".old.wav")
    try:
        _ffmpeg("-i", Path(old_mp3), "-ar", RATE, "-ac", 1, wav)
        res = synthesize(script, out, eng, jm.get("voice"), key_set=ks, progress=progress, extra=extra,
                         _update={"calls": lay["calls"], "spans": lay["spans"], "wav": wav})
    finally:
        wav.unlink(missing_ok=True)
    return {**res, "oldCalls": lay["oldCalls"], "spokenLines": len(lay["spokenLines"]), "lines": lay["lines"]}


# --- Batch Mode (Gemini API) -------------------------------------------------------------
#
# Half the price of a call, but Google answers in minutes, sometimes hours (its target is 24 h; a batch not done in
# 48 h expires). The same design as the Corpus Reader's bulk audio (PSCPP-Semantic-Search, reader/tts_batch.py),
# for one script: its calls ("pieces", BATCH_CALL_CHARS long) go out in one batch; each take is checked by whisper
# (check_take); a piece that fails gets one more round (BATCH_ROUNDS), as two halves when it can be cut; after that
# its best take is used, its problem noted. Only a piece with no take at all is made call by call. Vertex AI's batch
# prediction has no TTS model, so Batch Mode is the Gemini API's (GEMINI_API_KEY). Everything is kept in `work`
# (state.json and the takes), so a run cut by a restart of the helper picks up where it was: nothing goes twice.

BATCH_ENGINES = ("gemini",)
BATCH_API = "https://generativelanguage.googleapis.com"
BATCH_FACTOR = 0.5        # the Batch price is half the standard one (pricing page, gemini-3.8-flash-tts)
BATCH_CALL_CHARS = 400    # a batch piece's length (call by call: 600): Gemini skips more of a long one
BATCH_ROUNDS = 2          # batch tries for a piece whose take fails the check; then its best take is used
BATCH_SPLIT_MIN_CHARS = 120   # a failed piece shorter than this is not cut in halves for its next round
BATCH_POLL_S = 30
BATCH_DONE = {"BATCH_STATE_SUCCEEDED", "JOB_STATE_SUCCEEDED"}
BATCH_BAD = {"BATCH_STATE_FAILED", "BATCH_STATE_CANCELLED", "BATCH_STATE_EXPIRED",
             "JOB_STATE_FAILED", "JOB_STATE_CANCELLED", "JOB_STATE_EXPIRED"}


def batch_usd_per_m_tokens() -> float:
    override = config().get("geminiBatchUsdPerMTokens")
    return float(override) if override else gemini_usd_per_m_tokens() * BATCH_FACTOR


def _batch_req(key: str, method: str, url: str, body: bytes | None = None, headers: dict | None = None,
               timeout: int = 120):
    h = {"x-goog-api-key": key, **(headers or {})}
    error = ""
    for attempt in range(1, 5):
        req = urllib.request.Request(url, data=body, headers=h, method=method)
        try:
            return urllib.request.urlopen(req, timeout=timeout, context=_ssl_context())
        except urllib.error.HTTPError as e:
            error = f"HTTP {e.code}: {e.read()[:400].decode('utf-8', 'replace')}"
            if e.code < 500 and e.code != 429:
                break
        except (urllib.error.URLError, OSError) as e:
            error = str(e)
        time.sleep(5 * attempt)
    raise TTSError(f"batch: {method} {url.split('?')[0]}: {error}")


def _batch_json(key: str, method: str, url: str, payload: dict | None = None) -> dict:
    body = json.dumps(payload).encode() if payload is not None else None
    with _batch_req(key, method, url, body, {"Content-Type": "application/json"} if body else None) as res:
        return json.loads(res.read() or b"{}")


def _batch_create(key: str, lines: list[dict], src: Path, display: str) -> dict:
    """lines: [{"key", "request"}] → {"name": batches/…, "input": files/…}, through an uploaded JSONL file (the
    answers then come back as a file too: base64 audio, ~2.6 MB per 40-second piece, too much to inline)."""
    src.write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in lines), encoding="utf-8")
    size = src.stat().st_size
    with _batch_req(key, "POST", f"{BATCH_API}/upload/v1beta/files",
                    json.dumps({"file": {"display_name": display}}).encode(),
                    {"X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start",
                     "X-Goog-Upload-Header-Content-Length": str(size),
                     "X-Goog-Upload-Header-Content-Type": "application/jsonl",
                     "Content-Type": "application/json"}) as res:
        url = res.headers.get("X-Goog-Upload-URL") or res.headers.get("x-goog-upload-url")
    if not url:
        raise TTSError("batch: the Files API gave no upload URL")
    with _batch_req(key, "POST", url, src.read_bytes(), {"X-Goog-Upload-Offset": "0",
                                                         "X-Goog-Upload-Command": "upload, finalize",
                                                         "Content-Length": str(size)}, timeout=600) as res:
        name = json.loads(res.read())["file"]["name"]
    src.unlink(missing_ok=True)
    model = config().get("geminiModel") or GEMINI_MODEL
    d = _batch_json(key, "POST", f"{BATCH_API}/v1beta/models/{model}:batchGenerateContent",
                    {"batch": {"display_name": display, "input_config": {"file_name": name}}})
    return {"name": d.get("name") or d.get("metadata", {}).get("name"), "input": name}


def _batch_state(d: dict) -> str:
    return d.get("metadata", {}).get("state") or d.get("state") or ""


def _batch_answers(key: str, d: dict):
    """(key, response or None, error text) for each answer of an ended batch, read as a stream."""
    fname, inline = None, None
    for part in (d.get("response") or {}, d.get("metadata", {}).get("output") or {}, d.get("output") or {},
                 d.get("dest") or {}):
        fname = part.get("responsesFile") or part.get("fileName")
        if fname:
            break
        inl = part.get("inlinedResponses")
        if inl:
            inline = inl.get("inlinedResponses") if isinstance(inl, dict) else inl
            break
    if inline is not None:
        for x in inline:
            yield ((x.get("metadata") or {}).get("key") or x.get("key"), x.get("response"),
                   json.dumps(x.get("error"))[:300] if x.get("error") else "")
        return
    if not fname:
        raise TTSError(f"batch: no answers in {json.dumps(d)[:300]}")
    with _batch_req(key, "GET", f"{BATCH_API}/download/v1beta/{fname}:download?alt=media", timeout=1800) as res:
        for raw in res:
            if raw.strip():
                x = json.loads(raw)
                err = x.get("error") or x.get("status")
                yield x.get("key"), x.get("response"), json.dumps(err)[:300] if err and not x.get("response") else ""


def _halves(text: str) -> tuple[str, str] | None:
    """A piece cut in two near its middle: at a paragraph break, else a sentence end, else a comma, else a space."""
    mid = len(text) / 2
    for pat in (r"\n\n", r"(?<=[.!?;:])\s+", r",\s+", r"\s+"):
        cuts = [m for m in re.finditer(pat, text) if len(text) * 0.25 < m.start() < len(text) * 0.75]
        if cuts:
            m = min(cuts, key=lambda m: abs(m.start() - mid))
            a, b = text[:m.start()].strip(), text[m.end():].strip()
            if a and b:
                return a, b
    return None


def _join(layout: list, wavs: dict, tmp: Path, out: Path, script: str, voice: str | None,
          extra: dict | None = None) -> dict:
    """The batch's layout ({"pause": s} | {"piece": id}, with their "lines") → the mp3, GAP_S between consecutive
    calls, as synthesize() makes it, with its join map (a layout from before the map has no "lines": its calls
    go without them). Returns the map."""
    files, prev = [], False
    for i, x in enumerate(layout):
        entry = {k: v for k, v in x.items() if k in ("lines", "split")}
        if "pause" in x:
            files.append((silence(x["pause"], tmp / f"p_{i:03d}.wav"), {**entry, "pause": x["pause"]}))
            prev = False
            continue
        if prev:
            files.append((silence(GAP_S, tmp / f"g_{i:03d}.wav"), None))
        files.append((Path(wavs[x["piece"]]).resolve(), {**entry, "engine": "gemini"}))
        prev = True
    return join_parts(files, out, script, voice, extra)


def synthesize_batch(script: str, out: Path, work: Path, voice: str | None = None, key_set: dict | None = None,
                     progress: Callable[[str], None] | None = None, extra: dict | None = None) -> dict:
    """Script -> mp3 at `out` through the Gemini API's Batch Mode (see above). `work` keeps the run's state: call
    again with the same `work` after a restart and it goes on. Returns synthesize()'s summary (+ "batch": True,
    "batchRounds"); raises TTSError."""
    log = progress or (lambda _msg: None)
    ks = key_set if key_set is not None else keys()
    key = ks.get("GEMINI_API_KEY")
    if not key:
        raise TTSError(f"Batch Mode needs GEMINI_API_KEY (environment, or the envFile in {CONFIG_FILE})")
    work = Path(work).resolve()   # the takes' paths go into ffmpeg's concat list, read from elsewhere
    work.mkdir(parents=True, exist_ok=True)
    state_file = work / "state.json"
    if state_file.exists():
        st = json.loads(state_file.read_text(encoding="utf-8"))
    else:
        p = plan(script, "gemini", voice, key_set=ks)
        if not p["ok"]:
            raise TTSError("script problems:\n  " + "\n  ".join(p["errors"]))
        voices = p["voices"]
        layout, pieces, spans = [], {}, []
        for i, c in enumerate(build_calls(parse(script), "gemini", call_chars=BATCH_CALL_CHARS, spans=spans)):
            if c[0] == "pause":
                layout.append({"pause": c[1], **spans[i]})
            else:
                layout.append({"piece": str(i), **spans[i]})
                pieces[str(i)] = {"lang": c[1], "text": c[2], "round": 0, "state": "todo", "split": False,
                                  "wav": None, "score": None, "problem": None, "tokens": 0, "syncTokens": 0,
                                  "keptUsd": 0.0}
        st = {"voice": voice if voice in voices else random.choice(voices), "layout": layout, "pieces": pieces,
              "next": len(layout), "batch": None, "rounds": 0, "azureChars": 0, "refusals": 0,
              "plan": {k: p[k] for k in ("characters", "inlineTerms", "answerPauses", "title")}}

    def save() -> None:
        tmp = state_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")
        tmp.replace(state_file)

    def take(pid: str, wav: Path, tokens: int, sync: bool) -> bool:
        """Check a take; keep it when it is the best so far. True when it passed."""
        pc = st["pieces"][pid]
        chk, score = check_take(pc["text"], wav, pc["lang"], "gemini")
        pc["syncTokens" if sync else "tokens"] += tokens
        if pc["score"] is None or score < pc["score"]:
            if pc["wav"] and Path(pc["wav"]) != wav:
                Path(pc["wav"]).unlink(missing_ok=True)
            pc.update(wav=str(wav), score=score, problem=chk["problem"],
                      keptUsd=tokens * (gemini_usd_per_m_tokens() if sync else batch_usd_per_m_tokens()) / 1e6)
        elif Path(pc["wav"] or "") != wav:
            wav.unlink(missing_ok=True)
        return not chk["problem"]

    def next_round(pid: str) -> None:
        """A failed batch try: the next round, else the best take, else call by call."""
        pc = st["pieces"][pid]
        pc["round"] += 1
        pc["state"] = ("todo" if pc["round"] < BATCH_ROUNDS
                       else "ok" if pc["wav"] and Path(pc["wav"]).exists() else "sync")

    voice = st["voice"]
    save()
    while True:
        b = st["batch"]
        if b:   # a batch out: wait for it
            try:
                d = _batch_json(key, "GET", f"{BATCH_API}/v1beta/{b['name']}")
            except TTSError as e:   # offline, asleep, a server error: the batch is still out (and billed)
                if time.time() - b["at"] > 50 * 3600:
                    raise
                log(f"batch round {b['round']}: no answer from Google ({str(e)[:100]}); trying again")
                time.sleep(BATCH_POLL_S * 4)
                continue
            state = _batch_state(d)
            if state not in BATCH_DONE | BATCH_BAD:
                waited = (time.time() - b["at"]) / 60
                log(f"batch round {b['round']}: {len(b['pieces'])} pieces at Google, "
                    f"{state.replace('BATCH_STATE_', '').lower() or 'queued'}, {waited:.0f} min")
                time.sleep(BATCH_POLL_S)
                continue
            log(f"batch round {b['round']}: reading the answers")
            seen = set()
            if state in BATCH_DONE:
                for k, resp, err in _batch_answers(key, d):
                    pid = str(k or "").split(".")[0]
                    pc = st["pieces"].get(pid)
                    if not pc or pc["state"] != "sent" or pid not in b["pieces"] or pid in seen:
                        continue
                    seen.add(pid)
                    wav = work / f"{int(pid):03d}_b{pc['round']}.wav"
                    try:
                        if not resp:
                            raise NoAudio(err or "no answer")
                        tokens = _gemini_audio(resp, wav)
                    except TTSError as e:
                        st["refusals"] += 1
                        log(f"piece {pid}: no audio ({str(e)[:120]})")
                        next_round(pid)
                        continue
                    if take(pid, wav, tokens, sync=False):
                        pc.update(state="ok", problem=None)
                    else:
                        log(f"piece {pid}: {pc['problem']}")
                        next_round(pid)
            else:
                log(f"batch round {b['round']}: {state}")
            for pid in b["pieces"]:   # unanswered (or the batch failed): the next round
                if pid not in seen and st["pieces"].get(pid, {}).get("state") == "sent":
                    next_round(pid)
            st["batch"] = None
            save()
            continue
        # a piece failed a round: its next one as two halves, when it can be cut
        for pid, pc in list(st["pieces"].items()):
            if pc["state"] == "todo" and pc["round"] >= 1 and not pc["split"] \
                    and len(pc["text"]) >= BATCH_SPLIT_MIN_CHARS:
                halves = _halves(pc["text"])
                if not halves:
                    continue
                a, b2 = str(st["next"]), str(st["next"] + 1)
                st["next"] += 2
                at = next(i for i, x in enumerate(st["layout"]) if x.get("piece") == pid)
                half = {k: v for k, v in st["layout"][at].items() if k in ("lines",)}    # the join map: both
                st["layout"][at:at + 1] = [{"piece": a, **half, "split": True}, {"piece": b2, **half, "split": True}]
                for n, (new, text) in enumerate(((a, halves[0]), (b2, halves[1]))):
                    st["pieces"][new] = {**pc, "text": text, "split": True, "wav": None, "score": None,
                                         "problem": None, "keptUsd": 0.0,
                                         "tokens": pc["tokens"] if n == 0 else 0,
                                         "syncTokens": pc["syncTokens"] if n == 0 else 0}
                if pc["wav"]:
                    Path(pc["wav"]).unlink(missing_ok=True)
                del st["pieces"][pid]
                log(f"piece {pid} sent again as two halves ({len(halves[0])} + {len(halves[1])} characters)")
        todo = [pid for pid, pc in st["pieces"].items() if pc["state"] == "todo"]
        if todo:
            st["rounds"] += 1
            lines = [{"key": f"{pid}.{st['pieces'][pid]['round']}", "request": {
                "contents": [{"parts": [{"text": st["pieces"][pid]["text"]}]}],
                "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                    "languageCode": LOCALE[st["pieces"][pid]["lang"]],
                    "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}} for pid in todo]
            log(f"batch round {st['rounds']}: sending {len(todo)} pieces")
            made = _batch_create(key, lines, work / "input.jsonl", f"read-aloud-{work.name}-{st['rounds']}")
            for pid in todo:
                st["pieces"][pid]["state"] = "sent"
            st["batch"] = {"name": made["name"], "input": made["input"], "round": st["rounds"], "pieces": todo,
                           "at": time.time()}
            save()
            continue
        break
    # no take at all after the rounds: call by call (2 takes, 3 tries for refusals), Azure for one refused each time
    for pid, pc in st["pieces"].items():
        if pc["state"] != "sync":
            continue
        log(f"piece {pid}: no batch take; call by call")
        takes = 0
        for attempt in range(1, NOAUDIO_ATTEMPTS + 1):
            wav = work / f"{int(pid):03d}_s{attempt}.wav"
            try:
                tokens = gemini(pc["lang"], unblocked(pc["text"], attempt), wav, key, voice, log)
            except NoAudio:
                st["refusals"] += 1
                continue
            takes += 1
            if take(pid, wav, tokens, sync=True) or takes >= VERIFY_ATTEMPTS:
                break
        if not pc["wav"]:
            if missing_keys("azure", ks):
                raise NoAudio(f"piece {pid} ({pc['text'][:80]!r}) gave no audio in batch or call by call, "
                              "and no Azure key to read it instead")
            wav = work / f"{int(pid):03d}_azure.wav"
            azure([Line(pc["lang"], unblocked(pc["text"], NOAUDIO_ATTEMPTS))], wav, ks["AZURE_SPEECH_KEY"],
                  ks["AZURE_SPEECH_REGION"], engine_voices("azure")[0], log)
            st["azureChars"] += len(pc["text"])
            pc.update(wav=str(wav), problem="read by Azure: Gemini gave no audio",
                      keptUsd=len(pc["text"]) * usd_per_m_chars("azure") / 1e6)
        pc["state"] = "ok"
        save()

    log("joining")
    out = Path(out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="tts-", dir=out.parent))
    try:
        joins = _join(st["layout"], {pid: pc["wav"] for pid, pc in st["pieces"].items()}, tmp, out, script, voice, extra)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    pieces = [st["pieces"][x["piece"]] for x in st["layout"] if "piece" in x]
    tokens = sum(pc["tokens"] for pc in pieces)
    sync_tokens = sum(pc["syncTokens"] for pc in pieces)
    azure_usd = st["azureChars"] * usd_per_m_chars("azure") / 1e6
    billed = tokens * batch_usd_per_m_tokens() / 1e6 + sync_tokens * gemini_usd_per_m_tokens() / 1e6 + azure_usd
    expected = sum(pc["keptUsd"] for pc in pieces)
    warnings = [f"piece {i + 1} ({pc['text'][:50]}…): {pc['problem']}" for i, pc in enumerate(pieces) if pc["problem"]]
    note = overrun_note(billed, expected)
    if note:
        warnings.append(note)
    retries = sum(pc["round"] for pc in pieces) + st["refusals"]
    return {"file": str(out), "engine": "gemini", "voice": voice, "voiceLabel": voice_label(voice),
            "seconds": round(duration(out), 1), **{k: st["plan"][k] for k in ("characters", "inlineTerms", "title")},
            "answerPauses": len(st["plan"]["answerPauses"]), "retries": retries, "warnings": warnings,
            "audioTokens": tokens + sync_tokens, "costUsd": round(billed, 3), "expectedUsd": round(expected, 3),
            "batch": True, "batchRounds": st["rounds"], "joinCalls": len(joins["calls"])}


# --- keeping a copy --------------------------------------------------------------------

def short_subject(text: str, limit: int = 40) -> str:
    """'Holding efficiency of the OSS anchor.' -> 'holding-efficiency-of-the-oss-anchor'."""
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    out = ""
    for w in re.findall(r"[a-z0-9]+", t):
        if len(out) + len(w) + 1 > limit:
            break
        out = f"{out}-{w}" if out else w
    return out or "audio"


def keep_copy(script: str, mp3: Path, rem_id: str, subject: str, folder: Path | None = None) -> Path:
    """<folder>/<short subject>_<rem id>.txt/.mp3, with -2, -3… instead of overwriting."""
    folder = folder or audio_home()
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{short_subject(subject)}_{re.sub(r'[^A-Za-z0-9]', '', rem_id) or 'rem'}"
    base, n = folder / name, 1
    while base.with_suffix(".mp3").exists():
        n += 1
        base = folder / f"{name}-{n}"
    base.with_suffix(".txt").write_text(script, encoding="utf-8")
    shutil.copyfile(mp3, base.with_suffix(".mp3"))
    return base.with_suffix(".mp3")


# --- CLI -------------------------------------------------------------------------------

def main() -> None:
    if sys.argv[1:2] == ["joins"]:                 # tts.py joins <mp3>: the join map the mp3 carries
        if len(sys.argv) < 3:
            sys.exit("usage: tts.py joins <mp3>")
        jm = read_joins(Path(sys.argv[2]))
        if jm is None:
            sys.exit(f"{sys.argv[2]}: no join map (made before 2026-12-08, or encoded again since)")
        print(json.dumps(jm, ensure_ascii=False, indent=1))
        return
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("script", type=Path)
    ap.add_argument("--engine", choices=["auto", *ENGINES], default="auto")
    ap.add_argument("--voice")
    ap.add_argument("--out", type=Path, help="mp3 (default: next to the script)")
    ap.add_argument("--plan", action="store_true", help="engine, calls and estimate; no API call")
    ap.add_argument("--batch", type=Path, metavar="WORKDIR",
                    help="Gemini API Batch Mode (half price; minutes to hours); WORKDIR keeps its state")
    a = ap.parse_args()
    text = a.script.read_text(encoding="utf-8")
    if a.plan:
        print(json.dumps(plan(text, a.engine, a.voice), ensure_ascii=False, indent=2))
        return
    say = lambda m: print(m, file=sys.stderr, flush=True)  # noqa: E731
    try:
        if a.batch:
            res = synthesize_batch(text, a.out or a.script.with_suffix(".mp3"), a.batch, a.voice, progress=say)
        else:
            res = synthesize(text, a.out or a.script.with_suffix(".mp3"), a.engine, a.voice, progress=say)
    except TTSError as e:
        sys.exit(str(e))
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
