# Mandarin transcriber + English translator — design

Date: 2026-12-16 · Status: awaiting approval

## Intent
Replace the Whisper "listen-and-translate" subtitles with a two-step pipeline that first
writes down the Mandarin accurately, then translates each whole episode to English, so
names stay consistent and dialogue reads naturally. Everything runs on this Mac; nothing
is uploaded.

## Goals
- Accurate Mandarin transcript with sentence timestamps per episode.
- English subtitles + transcript translated with whole-episode context and consistent names.
- Output files the player already uses — no player changes required.

## Non-goals
- Changing the player UI (Chinese subtitles are written to disk but not shown yet).
- Burned-in subtitles, cloud services, other source languages.

## Anti-goals
- Any dialogue text or audio leaving the Mac.
- English lines drifting out of sync with the Chinese (every English line must map 1:1 to a
  timed Chinese line).

## Approaches considered
1. **Paraformer (FunASR) → local Qwen** — chosen. Built for Mandarin, has punctuation and
   sentence timestamps.
2. Whisper large-v3 transcribing Chinese → local Qwen. Model already cached, but
   hallucinates during music/silence and confuses homophones more.
3. SenseVoice → local Qwen. Accurate but rough timestamps; needs an extra segmentation step.

Translation engine (user's decision): the existing **mlx-lm 0.32.2** with the cached
**vanch007/Huihui-Qwen3.5-9B-abliterated-mlx-4bit** (uncensored, so adult dialogue is not
refused). Tested: loads as text model, ~33 tok/s, 5.3 GB peak.

## Design
`tools/subtitles.py` is rewritten (old Whisper version kept as `tools/subtitles_whisper.py`).
Per episode `EPxx.mp4`:

1. **Transcribe** — FunASR `paraformer-zh` + `fsmn-vad` + `ct-punc`, sentence timestamps.
   Long sentences are split at punctuation into subtitle-length lines (~≤18 chars, ≤6 s).
   Writes `EPxx.zh.vtt` and `EPxx.zh.txt`.
2. **Translate** — Qwen via mlx-lm Python API, model loaded once per run, thinking disabled.
   Lines sent numbered, in chunks (~40 lines) with the preceding chunk's lines as context
   and the series name list. Reply must return the same numbers; on mismatch the chunk is
   retried, then falls back to line-by-line.
3. **Name list** — `videos/<series>/names.txt` (Chinese = English, one per line). Built by
   the model from the first episode's transcript if missing; user can edit it and rerun.
4. Writes `EPxx.en.vtt` (same timings as zh) and `EPxx.en.txt`. Existing Whisper
   `.en.vtt/.en.txt` are moved to `EPxx.whisper.en.*` the first time, not deleted.

CLI: `uv run --python 3.12 --with funasr --with torch --with torchaudio --with mlx-lm tools/subtitles.py [series…] [--limit N] [--force] [--only transcribe|translate]`.
Skips episodes whose outputs exist unless `--force`. Default series: Mom Azhi (Behind My
Sister-in-Law's Door has English burned in; can be named explicitly).

## Left to the builder
Exact chunk size, prompt wording, line-splitting thresholds, progress output format.
