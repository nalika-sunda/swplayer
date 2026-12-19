# Mandarin Subtitles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per episode, transcribe Mandarin with Paraformer and translate to English with the local Qwen (mlx-lm), writing zh/en VTT + TXT files the player already loads.

**Architecture:** Small pure-Python modules under `tools/` (VTT/timing helpers, transcriber, translator) driven by the `tools/subtitles.py` CLI. Pure logic is unit-tested with fake model outputs; model calls are thin wrappers verified by a real run on Mom Azhi EP01.

**Tech Stack:** Python 3.12 via `uv run`, FunASR (`paraformer-zh`, `fsmn-vad`, `ct-punc`), torch/torchaudio, mlx-lm 0.32.x, pytest.

**Spec:** `docs/superpowers/specs/2026-12-16-mandarin-subtitles-design.md`

## Global Constraints
- Nothing leaves the Mac (model downloads only).
- LLM: `vanch007/Huihui-Qwen3.5-9B-abliterated-mlx-4bit`, thinking disabled.
- Outputs per `EPxx.mp4`: `EPxx.zh.vtt`, `EPxx.zh.txt`, `EPxx.en.vtt`, `EPxx.en.txt`; en and zh VTT share identical cue timings, 1:1.
- Existing Whisper `EPxx.en.vtt/.en.txt` moved once to `EPxx.whisper.en.vtt/.txt`, never deleted.
- Series names list: `videos/<series>/names.txt`, lines `中文 = English`.
- Default series: `Mom Azhi`. Skip done episodes unless `--force`.
- Subtitle lines ≈ ≤18 Chinese chars and ≤6 s.
- Project is not a git repo: no commit steps.

## Review Focus
- Model reply has missing/extra/merged numbers → chunk retry, then per-line fallback; output always has exactly one English line per cue (test in Task 3).
- Model reply wraps output in `<think>` or prose/markdown → parser ignores non-`N. text` lines (Task 3).
- Episode with no speech (music only) → empty VTT with header, no crash (Task 1/4).
- Very long unpunctuated sentence → split by time into ≤6 s pieces (Task 1).
- Rerun after a crash mid-series → done episodes skipped, Whisper backup not overwritten (Task 4).

---

### Task 1: VTT + line-splitting helpers

**Files:** Create `tools/subs_common.py`; Test `tools/tests/test_subs_common.py`

**Interfaces — Produces:**
- `Cue = tuple[float, float, str]` (start s, end s, text)
- `ts(sec: float) -> str` → `HH:MM:SS.mmm`
- `split_sentence(start: float, end: float, text: str, max_chars=18, max_dur=6.0) -> list[Cue]` — split at punctuation `，。！？；、,.!?;` into pieces ≤max_chars, then any piece still >max_dur split evenly; time allocated proportional to char count; pieces cover [start,end] exactly.
- `write_vtt(path: Path, cues: list[Cue]) -> None`, `write_txt(path: Path, cues: list[Cue], header: str) -> None` (lines `[MM:SS] text`).

- [ ] Tests: `split_sentence(0,4,"你好，我是阿芝。")` → 2 cues, first starts 0, last ends 4, texts without trailing commas kept as spoken; 40-char unpunctuated text over 12 s → every cue ≤6 s and ≤18 chars; `write_vtt` of `[]` → file is `"WEBVTT\n"`; `ts(3661.5) == "01:01:01.500"`.
- [ ] Run `uv run --with pytest pytest tools/tests -q` → FAIL, implement, → PASS.

### Task 2: Paraformer transcriber

**Files:** Create `tools/zh_transcribe.py`

**Interfaces — Produces:** `load_asr() -> AutoModel`; `transcribe(model, video: Path) -> list[Cue]` (FunASR `generate(input=str(video), sentence_timestamp=True, batch_size_s=300)`, read `sentence_info` items `start`/`end` ms + `text`, pass each through `split_sentence`). Audio extracted to 16 kHz mono WAV in a temp dir with `ffmpeg` first if FunASR cannot read mp4.

- [ ] Verify by real run on `videos/Mom Azhi/EP01.mp4`: prints Chinese cues with increasing timestamps.

### Task 3: Qwen translator

**Files:** Create `tools/zh_translate.py`; Test `tools/tests/test_translate.py`

**Interfaces — Consumes:** `Cue`. **Produces:**
- `parse_numbered(reply: str, expected: list[int]) -> dict[int, str]` — strips `<think>…</think>`, accepts lines `N. text` / `N) text` / `N: text`, keeps only expected numbers.
- `chunks(n: int, size=40) -> list[range]`
- `class Translator(model_id)`: `generate(prompt: str, max_tokens: int) -> str` (mlx-lm `load` once, `apply_chat_template(..., enable_thinking=False)`, greedy); `make_names(zh_text: str) -> str`; `translate(lines: list[str], names: str) -> list[str]` — per chunk send previous chunk's zh+en as context; if parsed numbers incomplete retry once, then translate missing lines one by one; always returns `len(lines)` strings.
- [ ] Tests with a fake `generate`: `parse_numbered("<think>x</think>\n1. Hi\n2) Mom\nnote", [1,2]) == {1:"Hi",2:"Mom"}`; translate with fake that drops line 2 on first call → result length 3, line 2 filled by fallback; fake never called with thinking text in output.
- [ ] Run pytest → FAIL, implement, → PASS.

### Task 4: CLI rewrite + real run

**Files:** Move `tools/subtitles.py` → `tools/subtitles_whisper.py`; Create new `tools/subtitles.py`; Modify `README.md` subtitles section.

**Interfaces — Consumes:** Tasks 1–3. CLI: `series…` (default `["Mom Azhi"]`), `--limit N`, `--force`, `--only transcribe|translate`. Flow per episode: backup Whisper files (if `.en.vtt` exists and no `.zh.vtt` and no `.whisper.en.vtt`), transcribe unless `.zh.vtt` exists (and not `--force`), build `names.txt` from first transcribed episode if missing, translate unless `.en.vtt` exists, write files. `--only translate` re-reads cues from `.zh.vtt` (add `read_vtt(path) -> list[Cue]` to Task 1 module with a round-trip test).

- [ ] Real run: `uv run --python 3.12 --with funasr --with torch --with torchaudio --with mlx-lm tools/subtitles.py --limit 1`; check zh/en VTT cue counts and timings match, names.txt exists, Whisper backup present.
- [ ] Load EP01 in the player, confirm English cues appear.
- [ ] Rerun same command → episode skipped. Then run full Mom Azhi in background.
