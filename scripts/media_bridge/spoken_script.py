#!/usr/bin/env python3
"""LLM-written spoken scripts for the plugin's "Read aloud" (helper endpoint /tts/write).

Two modes, both starting from the outline the plugin builds from the rem tree (same
rems and skips as the Literal script, but formulas kept as LaTeX, italics as *x*):
  - adapted: the whole note, content unchanged, made listenable (formulas and units in
    words, foreign terms marked, abbreviations expanded); with simplify_long_formulas (the
    popup's checkbox), a formula too long to follow by ear is said by what it computes and
    depends on instead of symbol by symbol, and a long table by what it gives, its pattern
    and a few anchor values (LONG_FORMULAS + LONG_TABLES; the PSCPP Corpus Reader's audio
    always adds both);
  - summary: a spoken summary of about a target number of words (the plugin sets it: a
    share of the note's length, capped by a maximum duration), plus the user's
    additional instructions. A summary more than 25 % over the target gets one retry
    asking to shorten it.

The answer is a script in tts.py's format, checked with tts.check(); one retry fixes
what the check finds. The LLM is tried in this order, each one only when the one
before failed (quota used up, not installed, any error):
  1. Adapted only: the Antigravity CLI (`agy --print`, the user's Google plan) with
     Claude Sonnet, so the Claude subscription is kept for the rest;
  2. the user's `claude` CLI (`claude -p`, their subscription, no per-call charge);
  3. when ANTHROPIC_API_KEY is set (same places as the TTS keys, see tts.py), the
     Anthropic API (official `anthropic` SDK; about US$0.05-0.10 a note).
The retries (format fix, shortening) stay on the route that wrote the first answer.

Config in ~/.remnote-media-bridge/tts.json (optional): "llmModel", one model for both
modes or {"adapted": ..., "summary": ...} (defaults: claude-sonnet-5-5 for adapted, a
rewording job the format check catches; claude-opus-5-5 for summary, which has to judge
what to keep; same model for the CLI and the API). "agyModel", same shape, is the
Antigravity model (see `agy models`; default claude-sonnet-5-5-medium for adapted,
none for summary); "" or null turns Antigravity off for that mode. "names": {"pt": {"Mesquita":
"Mesquita: masculino (o autor)"}} gives, per language, the gender of names the note may mention, for when the
script uses an article with them (the article stays optional): the ones found in the note go in the prompt
(names_part). A file
~/.remnote-media-bridge/read-aloud-adapted.md or read-aloud-summary.md replaces that
mode's task instructions (the script-format rules are always added).

CLI (for testing): spoken_script.py outline.md --mode summary --lang pt [--words 350]
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable

MODES = ("adapted", "summary")
# Adapted only rewrites the note for the ear (and tts.check() plus a retry guard the
# format), so Sonnet does it; Summary decides what matters, so it keeps Opus.
DEFAULT_MODELS = {"adapted": "claude-sonnet-5-5", "summary": "claude-opus-5-5"}
# Tried before claude -p: Adapted goes to Sonnet on the Antigravity quota first.
DEFAULT_AGY_MODELS = {"adapted": "claude-sonnet-5-5-medium", "summary": None}
# agy takes the prompt as an argument; macOS caps argv + environment at 1 MB.
AGY_MAX_PROMPT_BYTES = 600_000
CLI_TIMEOUT_S = 300
MAX_TOKENS = 16000
# A summary this much over its target gets one retry asking to shorten it.
OVERSHOOT = 1.25
# US$ per million tokens (input, output), for the API fallback's cost line.
PRICES = {"claude-opus-5": (4.0, 20.0), "claude-sonnet-5": (2.0, 10.0), "claude-haiku-5": (0.10, 0.50)}

LANG_NAME = {"pt": "Portuguese", "en": "English"}


class LLMError(RuntimeError):
    pass


def _tts():
    """tts.py (check, keys, config): the helper may already have loaded it by path."""
    mod = sys.modules.get("remnote_bridge_tts")
    if mod is None:
        spec = importlib.util.spec_from_file_location("remnote_bridge_tts", Path(__file__).with_name("tts.py"))
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        spec.loader.exec_module(mod)
    return mod


# --- prompts ---------------------------------------------------------------------------

SCRIPT_RULES = """\
The script is plain text for a text-to-speech engine, one idea per line:
- A Portuguese line starts with "[pt] ". An English line has no prefix.
- A foreign technical term inside a line goes between <en>…</en> (an English term in a \
Portuguese line) or <pt>…</pt> (a Portuguese term in an English line). Mark only terms \
written in the other language (the outline usually has them in *italics*); never names, \
acronyms or units.
- "fora do edital" (a passage the exam does not ask for) is said "out of the exam \
syllabus" in an English line, unmarked; a Portuguese line keeps "fora do edital".
- Nothing that would be read aloud wrongly: no markdown (no **, #, list dashes, "> "), \
no LaTeX or $, no links, no page numbers, no square brackets except [pt], [en] and \
[pause], no emoji or arrows, no "[…]".
- Formulas are said in words, the way a teacher reads them aloud ("F equals m times a"; \
"a força é igual à massa vezes a aceleração"). A subscript is read with "sub" in English and "índice" in Portuguese \
(never just the two letters, which sound like a product): V_A is "V sub A" / "V índice \
A", C_{Th} is "C sub T h" / "C índice T h", r_0 is "r sub zero" / "r índice zero", \
V_{corr} is "V sub corr" / "V índice corr", V_\\infty is "V sub infinity" / "V índice \
infinito". Units are spelled out (kN: quilonewtons / \
kilonewtons). Abbreviations a listener would not understand are expanded the first time.
- A quotation of a book is introduced aloud by the book's or author's name ("Nayak says:", \
"Nas palavras do Mesquita:"). Quotations of the same book that follow one another are \
introduced once: name the book before the first, then read the others right after it, \
each on its own line, without naming the book again. When only the note's own words stand \
between two quotations of the same book, introduce the second one shortly, never with the \
full name or reference again: "The circular also says:", "Nayak also says:", "From the \
same book:", "Mesquita também diz:", "Do mesmo livro:". After a quotation of another book, \
name the book in full.
- To quiz the listener: the question on one line, "[pause]" alone on the next line, then \
the answer on its own line. The pause is the time to answer, so a question for the \
listener is always followed by [pause] and its answer.
Answer with the script only: no preamble, no comments, no code fences."""

TASKS = {
    "adapted": """\
Turn this outline of a study note into a spoken script that follows it exactly. Keep \
every fact, number and example, in the same order; do not summarise, add or drop \
anything. Only make it listenable: headings become short sentences that announce the \
section, formulas and units go into words, foreign terms are marked, and a flashcard \
written "X ⇒ Y" is read as a question and its answer, or as one statement.""",
    "summary": """\
Write a spoken summary of this study note, for a student revising by ear. Start with \
one line naming the subject. Cover what matters most first: definitions, mechanisms, \
numbers and rules the student must remember. Use short sentences, one idea per line, \
and plain spoken transitions; no lists read as lists. Do not invent facts that are \
not in the note.""",
}


# Added to the Adapted task when the popup's "long formulas and tables" checkbox is on.
LONG_FORMULAS = """\
Long formulas are the one exception to keeping everything word for word. A listener \
cannot follow a formula with an integral, a sum, nested fractions or more than about a \
dozen symbols, so never read such a formula aloud, not even partly: no integral limits, \
no "dx", no "divided by" inside "divided by". Say instead, in one or two short \
sentences, what it computes, what it is proportional to and which quantities it depends \
on, and keep any definition of a new symbol it introduces; add no interpretation the \
note does not give (no ranges, limits or trends worked out from it). Example: for \
$N(t) \\propto \\int_{-L/2}^{L/2} x \\sin(kx\\cos\\chi - \\omega_e t)\\,dx = \
\\frac{L^2}{2}\\,\\frac{\\sin a - a\\cos a}{a^2}\\cos(\\omega_e t)$, say "O momento de \
guinada, somando a força ao longo do casco, sai proporcional a L ao quadrado, vezes uma \
função de a, vezes o cosseno de ômega índice e vezes t." Short formulas (F = m a, \
k = 2 pi over L sub w) are still read in full."""

# Added with LONG_FORMULAS (the same checkbox): a long table said by what it gives.
LONG_TABLES = """\
Long tables are not read out either. A listener cannot hold a grid of numbers, so a table \
with more than about four rows of values, or more than about twelve numbers in all, is \
never read row by row or cell by cell. Say instead, in one or two sentences, what it lists \
against what, the range of its rows and columns, and the units; then the trend or pattern \
the note gives or the values plainly show (what grows or falls with what), adding no \
interpretation beyond that; then at most three values as anchors (the extremes, or a row \
or value the note itself uses or names); and close by saying that the other values are in \
the table ("the other values are in Table 2.7"). Still read in full: a short table (a few \
rows of a few values), and a table of conditions whose rows are each a value and when it \
applies, up to about ten rows, read as plain sentences. Example: for a table of C2 against \
significant wave height (0.5 to 4 m) and ship length (75 m or less to 400 m), say "Table \
two point seven gives C two for significant wave heights from half a metre to four metres \
and ship lengths from 75 metres or less to 400 metres. C two grows with wave height and \
falls with ship length: from zero for the longest ships in the lowest waves, to 0.40 for \
ships of 75 metres or less in four-metre waves. The other values are in the table.\""""



UPDATE_TASK = """\
An audio of an earlier version of this note already exists, made from the script in <old_script>. The note has
changed since. Write the script for the note as it is now by revising that script, not by writing a new one:
- every line whose content the note still says stays word for word as it is (same words, prefix, marks and
  punctuation): its audio is reused, so a changed comma or a better word costs a new recording;
- change only the lines the note's changes touch; add lines for what is new, where it goes in the note; drop the
  lines of what the note no longer says;
- follow the rules above in the lines you change or add, as the old script does.\
"""


def update_part(old_script: str, old_source: str | None, source: str) -> str:
    """The update's part of the prompt: the old script, and what changed in the note when its old outline is
    known (the join map's "source")."""
    import difflib
    part = f"{UPDATE_TASK}\n\n<old_script>\n{old_script}\n</old_script>"
    if old_source and old_source.strip():
        diff = "\n".join(difflib.unified_diff(old_source.splitlines(), source.splitlines(), "note before",
                                               "note now", n=2, lineterm=""))
        part += ("\n\nWhat changed in the note since that script (a unified diff of its outline: - removed, "
                 f"+ added):\n<changes>\n{diff or '(no change)'}\n</changes>")
    return part


def task_text(mode: str) -> str:
    custom = _tts().BRIDGE_HOME / f"read-aloud-{mode}.md"
    try:
        return custom.read_text(encoding="utf-8").strip() or TASKS[mode]
    except OSError:
        return TASKS[mode]


def build_prompt(mode: str, source: str, lang: str, title: str,
                 target_words: int | None = None, instructions: str = "",
                 simplify_long_formulas: bool = False, update_from: dict | None = None) -> tuple[str, str]:
    """(system, user) for one run. `update_from` (adapted): {"script", "source"?}, the script an existing audio was
    made from, to be revised rather than written anew."""
    language = LANG_NAME.get(lang, "the note's language")
    system = (f"You write scripts that are turned into speech.\n\n{SCRIPT_RULES}\n\n"
              f"Write in {language}, the note's language; a line the note writes in the other "
              "language keeps that language and its prefix.")
    parts = [task_text(mode)]
    if mode == "adapted" and simplify_long_formulas:
        parts += [LONG_FORMULAS, LONG_TABLES]
    if mode == "summary" and target_words:
        parts.append(f"Length: about {target_words} words, never more. Any questions and answers "
                     "asked for below count within it. Leave out the less important details to "
                     "fit; do not just shorten every sentence.")
    if mode == "summary" and instructions.strip():
        parts.append("Additional instructions from the student:\n" + instructions.strip())
    if mode == "adapted" and update_from and (update_from.get("script") or "").strip():
        parts.append(update_part(update_from["script"], update_from.get("source"), source))
    names = names_part(source, lang)
    if names:
        parts.append(names)
    parts.append(f"The note{f' ({title})' if title else ''}, as an outline (indentation = "
                 f"structure):\n<note>\n{source}\n</note>")
    return system, "\n\n".join(parts)


def names_part(source: str, lang: str) -> str:
    """The gender of the names (books, people) the note mentions, for when the script uses an article with them:
    tts.json "names": {"pt": {"Mesquita": "Mesquita: masculino (o autor)"}}. The article stays optional (a name alone
    is often what the language writes: "Mesquita, seção 1.2:"); only the names found in the note go in, so the
    writer does not guess a gender from the look of a name ("pela Mesquita")."""
    try:
        table = ((_tts().config().get("names") or {}).get((lang or "")[:2]) or {})
    except Exception:  # noqa: BLE001 - no config: nothing to add
        return ""
    found, taken = {}, []
    for key, how in sorted(table.items(), key=lambda kv: -len(kv[0])):   # "MSC.530(106)" before "MSC"
        if not key:
            continue
        spans = [m.span() for m in re.finditer(r"(?<![\w.])" + re.escape(key) + r"(?![\w])", source or "")]
        spans = [(a, b) for a, b in spans if not any(x <= a and b <= y for x, y in taken)]   # not inside a longer one
        if not spans:
            continue
        taken += spans
        # the name as the note writes it, when the table's entry is under another ("MSC.530(106) = MSC.530(ECDIS)")
        found.setdefault(key, how if how.startswith(key + ":") else f"{key} = {how}")
    if not found:
        return cites_part(source, lang)
    head = {"pt": ("O artigo não é obrigatório: cite pelo nome sozinho sempre que for o natural em português "
                   "(\"Mesquita, seção 1.2:\", \"segundo Mesquita\"). Mas, quando usar artigo ou contração com um "
                   "destes nomes (o/a, do/da, no/na, pelo/pela, ao/à), siga o gênero dado; nunca o adivinhe pela forma "
                   "do nome. Uma citação marcada \"dito\" é lida assim, sem ler pontos, barras nem parênteses. "
                   "Gênero: ")}.get((lang or "")[:2], "When you use one of these names with an article, use "
                                                               "this form (the article itself stays optional): ")
    return head + "; ".join(dict.fromkeys(found.values())) + "."


def cites_part(source: str, lang: str) -> str:
    """How to say the references the note cites, for a language with no "names" table: the respellings of tts.json
    "spokenAs" that name a kind and a subject ("MSC.1/Circ.1580" -> "Circular MSC 1580, on DP Systems")."""
    tts, found, left = _tts(), {}, source or ""
    try:
        table = tts.spoken_as((lang or "")[:2])
    except Exception:  # noqa: BLE001 - no config: nothing to add
        return ""
    for key, said in sorted(table.items(), key=lambda kv: -len(kv[0])):
        if tts.CITE_SAID.match(said) and key in left:
            found[key] = said
            left = left.replace(key, " ")
    if not found:
        return ""
    return ("Say these references exactly like this, never with their dots, slashes or brackets: "
            + "; ".join(f'{key} ⇒ "{said}"' for key, said in found.items()) + ".")


# --- what a script must not say ---------------------------------------------------------------

# How a model speaks of its own work in the middle of a script ("Wait — I must output only the script. Corrected
# script:"): it would be read aloud. Counted only where the note does not say it.
RE_REMARK = re.compile(r"""(?imx)
    \bhmm+\b | ^\W*(?:\[\w\w\]\s*)?wait\b\W*(?:$|[,.:;—–-]\s*(?:no\b|i\b|let\b|the\b|that\b|this\b|correct|["“'‘]))
  | \b(?:let\ me|i(?:['’]ll|\ (?:should|must|will|need\ to|have\ to)))\ (?:not\ |only\ |just\ )?
      (?:redo|rewrite|re-write|finali[sz]e|keep\ the\ format|write|output|produce|include|mark|add\ anything|give\ (?:it|the)
        |correct|fix|say\ the\ words|start\ over)\b
  | \b(?:final|corrected?|revised|clean)\ (?:script|version)\b(?=\s*(?::|below|follows|from|$))
  | \bhere(?:\ is|['’]s)\ the\ (?:final\ |corrected\ |clean\ |whole\ |full\ )?script\b
  | \b(?:output|produce)\ (?:only\ the\ script|the\ script\ only)\b
  | \b(?:not|need(?:s|ed)?)\ (?:be\ )?(?:to\ be\ )?marked\b | \bportuguese\ (?:term\S*\ )?in\ a?\ ?portuguese\ lines?\b
  | \bthe\ (?:instructions?|brief|prompt)\ (?:says?|asks?|requires?)\b
  | ^\W*(?:\[\w\w\]\s*)?(?:correction|correcting|correção)\s*[:,—–]
  | \b(?:segue|aqui\ está)\ o\ (?:roteiro|script)\b | \b(?:roteiro|script)\ (?:final|corrigido|completo)\s*[:.]
""")
REMARK_TRIES = 2       # a script with the model's remarks is written again this many times; then the writing fails


def remark(script: str, source: str = "") -> str | None:
    """The model's own remark in a script (RE_REMARK), one the note does not say; None: only the text."""
    plain = " ".join((source or "").lower().split())
    for m in RE_REMARK.finditer(script.replace("**", "")):
        words = re.sub(r"^(?:\W*\[\w\w\])?\W*", "", " ".join(m.group().lower().split()))
        if words not in plain:
            return " ".join(m.group().split())
    return None


_KINDS = {"circular": ("circular", "f"), "resolução": ("resolution", "f"), "lei": ("law", "f"), "decreto": ("decree", "m"),
          "portaria": ("ordinance", "f")}


def _known_names() -> dict[str, tuple[str, str]]:
    """{a book's name or spoken reference, in small letters: (which book it is, what it is: "a Circular", "o autor")},
    from tts.json's "names" and "spokenAs"."""
    tts, out = _tts(), {}
    try:
        names, langs = tts.config().get("names") or {}, tts.config().get("spokenAs") or {}
    except Exception:  # noqa: BLE001
        return out
    for lang in {*langs, *names}:
        for key, said in tts.spoken_as(lang).items():
            if cite := tts.CITE_SAID.match(said):
                out[said.lower()] = out[key.lower()] = (cite["name"], cite["kind"])
    for table in names.values():
        for key, how in table.items():
            what = re.search(r"\(([^()]*)\)(?:, dito|$)", how)
            out.setdefault(key.lower(), (how.split(":")[0].lower(), what[1] if what else ""))
    return out


def short_again(script: str, keep: set[str] | frozenset[str] = frozenset()) -> str:
    """The script with a book named in full once in a row: a line that introduces a quotation by the name of the book
    introduced last ("Circular MSC 1580, on DP Systems says:") gets a short introduction ("The circular also says:").
    Only names tts.json knows; the lines of `keep` (an old script's, whose audio is reused) stay as they are."""
    known = _known_names()
    if not known:
        return script
    intro = re.compile(r"^(\s*(?:\[(\w\w)\]\s*)?)((?:the|o|a|os|as)\s+)?(nas palavras d[oae]s?\s+|in the words of\s+)?(?:<en>|<pt>)?("
                       + "|".join(re.escape(n) for n in sorted(known, key=len, reverse=True))
                       + r")(?:</en>|</pt>)?,?(?:\s+(?:says|states|diz|dizem|afirma))?\s*:", re.I)
    out, last = [], None
    for line in script.split("\n"):
        if m := intro.match(line):
            book, what = known[m[5].lower()]
            if book == last and line.strip() not in keep:
                pt, kind = m[2] == "pt", what.split(" ")[-1].lower()
                en, gender = _KINDS.get(kind) or next(((e, g) for e, g in _KINDS.values() if e == kind), ("", ""))
                if en:
                    noun = next(k for k, v in _KINDS.items() if v[0] == en).capitalize()
                    said = f"{'A' if gender == 'f' else 'O'} {noun} também diz:" if pt else f"The {en} also says:"
                elif m[4]:
                    said = "Do mesmo texto:" if pt else "From the same text:"
                else:
                    name = (m[3] or "") + m[5]
                    many = (m[3] or "").strip().lower() in ("os", "as")
                    said = f"{name[0].upper()}{name[1:]} também {'dizem' if many else 'diz'}:" if pt else f"{name[0].upper()}{name[1:]} also says:"
                line = m[1] + said + line[m.end():]
            last = book
        out.append(line)
    return "\n".join(out)


def clean(text: str) -> str:
    """Strip what models add anyway: code fences, list dashes, bold."""
    text = re.sub(r"^```\w*\n|\n```\s*$", "", text.strip())
    lines = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(?:[-*•]\s+)", "", line).replace("**", "")
        lines.append(line.rstrip())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


# --- the three ways to call the model ------------------------------------------------------

ROUTE_LABELS = {"antigravity": "Antigravity", "claude-cli": "claude -p", "anthropic-api": "Anthropic API"}


def find_agy() -> str | None:
    for c in (shutil.which("agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy",
              Path.home() / ".local/bin/agy"):
        if c and Path(c).exists():
            return str(c)
    return None


def _quota_error(text: str) -> bool:
    t = text.lower()
    return any(k in t for k in ("resource_exhausted", "quota", "rate limit", "rate_limit",
                                "usage limit", "exhausted", "429"))


def run_agy(system: str, user: str, model: str) -> dict:
    """One turn of the Antigravity CLI. agy has no system-prompt flag, so the rules go
    first in the prompt. It runs as an agent: the working folder is an empty one, and
    the prompt says not to use tools (headless mode denies the ones that ask anyway)."""
    agy = find_agy()
    if not agy:
        raise LLMError("the agy CLI is not installed (brew install --cask antigravity-cli)")
    prompt = (f"<instructions>\n{system}\n\nDo not use any tools and do not read or write "
              f"files: answer in this one reply.\n</instructions>\n\n{user}")
    if len(prompt.encode("utf-8")) > AGY_MAX_PROMPT_BYTES:
        raise LLMError("the note is too long to pass to agy")
    cwd = _tts().BRIDGE_HOME / "agy-work"
    cwd.mkdir(parents=True, exist_ok=True)
    cmd = [agy, "--print", prompt, "--model", model, "--disable-slash-commands",
           "--output-format", "stream-json", "--print-timeout", f"{CLI_TIMEOUT_S}s"]
    try:
        proc = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                              timeout=CLI_TIMEOUT_S + 60, cwd=cwd)
    except subprocess.TimeoutExpired:
        raise LLMError(f"agy took more than {CLI_TIMEOUT_S} s")
    # The result's "response" is only the turn's LAST agent message, which can be empty
    # (measured in formulatex.py): rebuild each step from its deltas, keep the last one
    # with text.
    steps: dict[int, str] = {}
    res: dict = {}
    for line in proc.stdout.splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        su = ev.get("step_update") or {}
        if su.get("step_type") == "agent_response" and su.get("text_delta"):
            steps[su.get("step_index", 0)] = steps.get(su.get("step_index", 0), "") + su["text_delta"]
        if ev.get("event") == "result":
            res = ev.get("result") or {}
    if proc.returncode or res.get("status") != "SUCCESS":
        detail = (str(res.get("error") or "") or proc.stderr or proc.stdout).strip()
        if _quota_error(detail):
            raise LLMError(f"the quota for {model} is used up")
        raise LLMError(f"agy status {res.get('status') or proc.returncode}: {detail.splitlines()[0][:300] if detail else 'no output'}")
    texts = [t for t in steps.values() if t.strip()] or [res.get("response") or ""]
    if not texts[-1].strip():
        raise LLMError("agy returned no text")
    return {"text": texts[-1], "via": "antigravity", "model": model}


def find_claude() -> str | None:
    # launchd carries a minimal PATH, so check the usual install spots too.
    for c in (shutil.which("claude"), Path.home() / ".local/bin/claude",
              "/opt/homebrew/bin/claude", "/usr/local/bin/claude"):
        if c and Path(c).exists():
            return str(c)
    return None


def run_cli(system: str, user: str, model: str) -> dict:
    claude = find_claude()
    if not claude:
        raise LLMError("the claude CLI is not installed")
    # Strip everything a text task does not need: tools, MCP servers, settings (hooks),
    # session files. ANTHROPIC_API_KEY is removed so the CLI uses the subscription login.
    cmd = [claude, "-p", "--output-format", "json", "--tools", "", "--strict-mcp-config",
           "--setting-sources", "", "--no-session-persistence", "--model", model,
           "--system-prompt", system]
    env = {k: v for k, v in os.environ.items() if k != "ANTHROPIC_API_KEY"}
    cwd = _tts().BRIDGE_HOME
    cwd.mkdir(parents=True, exist_ok=True)
    try:
        proc = subprocess.run(cmd, input=user, capture_output=True, text=True,
                              timeout=CLI_TIMEOUT_S, cwd=cwd, env=env)
    except subprocess.TimeoutExpired:
        raise LLMError(f"claude -p took more than {CLI_TIMEOUT_S} s")
    try:
        out = json.loads(proc.stdout)
    except ValueError:
        raise LLMError(f"claude exited {proc.returncode}: {(proc.stderr or proc.stdout).strip()[-300:]}")
    if out.get("is_error") or not out.get("result"):
        raise LLMError(f"claude: {str(out.get('result') or out.get('subtype'))[:300]}")
    return {"text": out["result"], "via": "claude-cli",
            "model": next(iter(out.get("modelUsage") or {}), model)}


def run_api(system: str, user: str, model: str, key: str) -> dict:
    try:
        import anthropic
    except ImportError:
        raise LLMError("the Python package anthropic is not installed for the helper "
                       f"({sys.executable} -m pip install anthropic)")
    client = anthropic.Anthropic(api_key=key)
    try:
        with client.messages.stream(model=model, max_tokens=MAX_TOKENS, system=system,
                                    messages=[{"role": "user", "content": user}]) as stream:
            msg = stream.get_final_message()
    except anthropic.APIError as err:
        raise LLMError(f"Anthropic API: {err}")
    if msg.stop_reason == "refusal":
        raise LLMError("the model declined to write this script")
    text = "".join(b.text for b in msg.content if b.type == "text")
    if not text.strip():
        raise LLMError(f"the API returned no text (stop reason {msg.stop_reason})")
    price_in, price_out = next((p for prefix, p in PRICES.items() if model.startswith(prefix)), (0.0, 0.0))
    cost = (msg.usage.input_tokens * price_in + msg.usage.output_tokens * price_out) / 1e6
    return {"text": text, "via": "anthropic-api", "model": msg.model, "costUsd": round(cost, 3),
            "truncated": msg.stop_reason == "max_tokens"}


# --- the whole run -------------------------------------------------------------------------

def word_count(script: str) -> int:
    tts = _tts()
    return sum(len(tts.plain(i.text).split()) for i in tts.parse(script) if isinstance(i, tts.Line))


def model_for(mode: str, configured) -> str:
    """tts.json "llmModel": a model for both modes, or a {mode: model} object."""
    if isinstance(configured, dict):
        configured = configured.get(mode)
    return configured if isinstance(configured, str) and configured.strip() else DEFAULT_MODELS[mode]


def agy_model_for(mode: str, config: dict) -> str | None:
    """tts.json "agyModel" (same shape as llmModel); "" or null turns Antigravity off."""
    if "agyModel" not in config:
        return DEFAULT_AGY_MODELS[mode]
    configured = config["agyModel"]
    if isinstance(configured, dict):
        if mode not in configured:
            return DEFAULT_AGY_MODELS[mode]
        configured = configured[mode]
    return configured.strip() if isinstance(configured, str) and configured.strip() else None


def write(mode: str, source: str, lang: str = "pt", title: str = "",
          target_words: int | None = None, instructions: str = "",
          key_set: dict | None = None, simplify_long_formulas: bool = False,
          progress: Callable[[str], None] | None = None, update_from: dict | None = None) -> dict:
    """Outline -> {script, errors, via, model, costUsd, fallbackReason?, seconds}; with `update_from` (adapted: the
    old audio's script, and its note outline when known) the old script revised, plus "keptLines" (its lines
    still there word for word) and "oldLines".
    Raises LLMError when neither the CLI nor the API answered."""
    if mode not in MODES:
        raise LLMError(f"unknown mode {mode!r}")
    if not source.strip():
        raise LLMError("nothing to read")
    log = progress or (lambda _m: None)
    tts = _tts()
    config = tts.config()
    model = model_for(mode, config.get("llmModel"))
    agy_model = agy_model_for(mode, config)
    key = (tts.keys() if key_set is None else key_set).get("ANTHROPIC_API_KEY")
    system, user = build_prompt(mode, source, lang, title, target_words, instructions,
                                simplify_long_formulas, update_from)
    started = time.time()
    cost = 0.0
    routes = (["antigravity"] if agy_model else []) + ["claude-cli"] + (["anthropic-api"] if key else [])

    def call(prompt: str, route: str) -> dict:
        nonlocal cost
        if route == "antigravity":
            res = run_agy(system, prompt, agy_model)
        elif route == "claude-cli":
            res = run_cli(system, prompt, model)
        else:
            res = run_api(system, prompt, model, key)
        cost += res.get("costUsd", 0.0)
        return res

    failures: list[str] = []
    res = None
    for route in routes:
        log(f"writing with {ROUTE_LABELS[route]}"
            + (f" ({agy_model})" if route == "antigravity" else ""))
        try:
            res = call(user, route)
            break
        except LLMError as err:
            failures.append(f"{ROUTE_LABELS[route]} failed: {err}")
            log(failures[-1])
    if res is None:
        hint = "" if key else " Set ANTHROPIC_API_KEY for the helper to use the API as a last resort."
        raise LLMError("; ".join(failures) + "." + hint)
    fallback = "; ".join(failures) or None
    route = res["via"]
    script = clean(res["text"])
    for _ in range(REMARK_TRIES):
        said = remark(script, source)
        if not said:
            break
        log("the script holds the AI's own remarks: writing it again")
        script = clean(call(f"{user}\n\nYour last answer held a remark of yours on the script ({said!r}), and the voice would have "
                            "read it aloud. Settle every doubt before you answer. Answer with the finished script only: no first "
                            "try, no correction, no word about the script or these rules.", route)["text"])
    if said := remark(script, source):
        raise LLMError(f"the AI's own remarks stay in the script ({said!r}): press the button again")
    errors = tts.check(script)
    if errors:
        log(f"fixing {len(errors)} problem{'s' if len(errors) != 1 else ''}")
        retry = (f"{user}\n\nYour script:\n<script>\n{script}\n</script>\n\nIt breaks these rules:\n"
                 + "\n".join(errors) + "\n\nAnswer with the whole corrected script only.")
        try:
            fixed = clean(call(retry, route)["text"])
            if len(tts.check(fixed)) < len(errors) and not remark(fixed, source):
                script, errors = fixed, tts.check(fixed)
        except LLMError:
            pass  # keep the first answer; the popup shows what is left to fix
    words = word_count(script)
    if mode == "summary" and target_words and words > target_words * OVERSHOOT:
        log(f"shortening ({words} words for a target of {target_words})")
        retry = (f"{user}\n\nYour script:\n<script>\n{script}\n</script>\n\nIt has {words} words. "
                 f"Shorten it to about {target_words} words: drop the less important points, keep "
                 "the format and any questions asked for. Answer with the whole script only.")
        try:
            shorter = clean(call(retry, route)["text"])
            n = word_count(shorter)
            if n < words and len(tts.check(shorter)) <= len(errors) and not remark(shorter, source):
                script, words, errors = shorter, n, tts.check(shorter)
        except LLMError:
            pass
    kept = set(tts.script_lines(update_from["script"])) if update_from and (update_from.get("script") or "").strip() else set()
    script = short_again(script, kept)
    out = {"script": script, "errors": errors, "words": words, "targetWords": target_words, "via": res["via"], "model": res["model"],
           "costUsd": round(cost, 3), "seconds": round(time.time() - started)}
    if fallback:
        out["fallbackReason"] = fallback
    if mode == "adapted" and update_from and (update_from.get("script") or "").strip():
        old = tts.script_lines(update_from["script"])
        new = set(tts.script_lines(script))
        out.update({"keptLines": sum(1 for l in old if l in new), "oldLines": len(old)})
    if res.get("truncated"):
        out["errors"] = out["errors"] + ["the answer was cut off at the length limit"]
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("outline", type=Path)
    ap.add_argument("--mode", choices=MODES, default="summary")
    ap.add_argument("--lang", choices=["pt", "en"], default="pt")
    ap.add_argument("--words", type=int, help="summary target in words")
    ap.add_argument("--instructions", default="")
    ap.add_argument("--simplify-long-formulas", action="store_true",
                    help="adapted: say long formulas by what they compute, not symbol by symbol, "
                         "and long tables by what they give, not cell by cell")
    ap.add_argument("--prompt", action="store_true", help="print the prompt; no call")
    a = ap.parse_args()
    source = a.outline.read_text(encoding="utf-8")
    if a.prompt:
        system, user = build_prompt(a.mode, source, a.lang, "", a.words, a.instructions,
                                    a.simplify_long_formulas)
        print(system, "\n\n---\n\n", user)
        return
    try:
        res = write(a.mode, source, a.lang, "", a.words, a.instructions,
                    simplify_long_formulas=a.simplify_long_formulas,
                    progress=lambda m: print(f"  {m}", file=sys.stderr, flush=True))
    except LLMError as e:
        raise SystemExit(str(e))
    print(res.pop("script"))
    print(json.dumps(res, ensure_ascii=False), file=sys.stderr)


if __name__ == "__main__":
    main()
