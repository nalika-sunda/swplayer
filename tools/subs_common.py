"""Subtitle helpers: timestamps, splitting sentences into subtitle lines, VTT/TXT files."""
import math
import re
from pathlib import Path

Cue = tuple  # (start seconds, end seconds, text)

# Clause breaks. Pause marks are dropped at a line end; sentence-final marks are kept.
_PAUSE = "，、,；;：:"
_FINAL = "。！？!?…."
_CLAUSE_RE = re.compile(f"[^{re.escape(_PAUSE + _FINAL)}]+[{re.escape(_PAUSE + _FINAL)}]*")


def ts(sec: float) -> str:
    ms = int(round(sec * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def _even_parts(text: str, n: int) -> list:
    n = max(1, min(n, len(text)))
    size = math.ceil(len(text) / n)
    return [text[i:i + size] for i in range(0, len(text), size)]


def _allocate(start: float, end: float, pieces: list) -> list:
    """Give each piece a share of [start, end] proportional to its length."""
    weights = [max(1, len(p)) for p in pieces]
    total, t, out = sum(weights), start, []
    for i, (p, w) in enumerate(zip(pieces, weights)):
        nxt = end if i == len(pieces) - 1 else t + (end - start) * w / total
        out.append((t, nxt, p))
        t = nxt
    return out


def split_sentence(start: float, end: float, text: str, max_chars: int = 18, max_dur: float = 6.0) -> list:
    text = text.strip()
    if not text:
        return []
    # Join clauses onto one line while they fit; always break after a sentence end.
    pieces, cur = [], ""
    for clause in _CLAUSE_RE.findall(text) or [text]:
        clause = clause.strip()
        body = clause.rstrip(_PAUSE)
        if not body.strip(_FINAL):
            cur += clause
            continue
        if cur and cur[-1] not in _FINAL and len(cur) + len(body) <= max_chars:
            cur += clause
            continue
        if cur:
            pieces.append(cur.rstrip(_PAUSE))
        if len(body) > max_chars:
            pieces += _even_parts(body, math.ceil(len(body) / max_chars))
            cur = ""
        else:
            cur = clause
    if cur.rstrip(_PAUSE):
        pieces.append(cur.rstrip(_PAUSE))
    out = []
    for s, e, p in _allocate(start, end, pieces):
        if e - s > max_dur and len(p) > 1:
            out += _allocate(s, e, _even_parts(p, math.ceil((e - s) / max_dur)))
        else:
            out.append((s, e, p))
    return out


def punctuate_segments(segments: list, punctuated: str) -> list:
    """Copy punctuation from the full punctuated text onto timed, unpunctuated segments.

    Characters are matched in order; marks following a segment's last character go with it.
    If the texts don't line up, the segments are returned unchanged.
    """
    marks = set(_PAUSE + _FINAL + "“”\"'‘’《》（）() ")
    full = punctuated.replace(" ", "")
    out, i = [], 0
    for start, end, raw in segments:
        raw = raw.replace(" ", "")
        buf = []
        for ch in raw:
            while i < len(full) and full[i] != ch and full[i] in marks:
                buf.append(full[i]); i += 1
            if i >= len(full) or full[i] != ch:
                return segments
            buf.append(ch); i += 1
        while i < len(full) and full[i] in marks:
            buf.append(full[i]); i += 1
        out.append((start, end, "".join(buf).lstrip(_PAUSE + _FINAL)))
    return out


def write_vtt(path: Path, cues: list) -> None:
    lines = ["WEBVTT"]
    for i, (s, e, t) in enumerate(cues, 1):
        lines += ["", str(i), f"{ts(s)} --> {ts(e)}", t]
    Path(path).write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_txt(path: Path, cues: list, header: str) -> None:
    body = [f"[{ts(s)[3:8]}] {t}" for s, _, t in cues]
    Path(path).write_text("\n".join([header, ""] + body) + "\n", encoding="utf-8")


def _secs(stamp: str) -> float:
    h, m, s = stamp.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def read_vtt(path: Path) -> list:
    cues = []
    for block in Path(path).read_text(encoding="utf-8").split("\n\n"):
        rows = [r for r in block.strip().splitlines() if r.strip()]
        for i, r in enumerate(rows):
            if "-->" in r:
                a, b = (x.strip().split(" ")[0] for x in r.split("-->"))
                cues.append((_secs(a), _secs(b), "\n".join(rows[i + 1:])))
                break
    return cues
