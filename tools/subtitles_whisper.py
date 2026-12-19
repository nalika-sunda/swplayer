"""OLD VERSION (Whisper translate mode), kept for comparison. See subtitles.py.

Make English subtitles (.en.vtt) and a transcript (.en.txt) for every video in videos/.

Runs Whisper locally on Apple Silicon (mlx-whisper); nothing is uploaded anywhere.
Whisper listens to the original language and writes English directly ("translate" task).

Usage (from the project folder):
    uv run --python 3.12 --with mlx-whisper tools/subtitles_whisper.py              # all series
    uv run --python 3.12 --with mlx-whisper tools/subtitles_whisper.py "Mom Azhi"   # one series
Options:
    --force          redo videos that already have subtitles
    --model NAME     Hugging Face model (default: mlx-community/whisper-large-v3-mlx)
    --language CODE  spoken language if auto-detect gets it wrong, e.g. zh
    --limit N        only process the first N episodes (for a quick test)
"""
import argparse
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VIDEO_DIR = ROOT / "videos"
VIDEO_EXT = {".mp4", ".m4v", ".mov"}
# large-v3, not large-v3-turbo: turbo was not trained to translate and gives poor English.
DEFAULT_MODEL = "mlx-community/whisper-large-v3-mlx"


def ts(sec: float, sep: str = ".") -> str:
    ms = int(round(sec * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"


def clean_segments(segments):
    """Drop empty lines and the repeated-line loops Whisper sometimes produces in silence/music."""
    out, last = [], None
    for seg in segments:
        text = seg["text"].strip()
        if not text or text == last:
            continue
        if seg.get("no_speech_prob", 0) > 0.6 and seg.get("avg_logprob", 0) < -1.0:
            continue
        out.append((seg["start"], seg["end"], text))
        last = text
    return out


def write_outputs(video: Path, segs, language: str):
    vtt = ["WEBVTT", ""]
    txt = [f"# {video.parent.name} — {video.stem}", f"# spoken language: {language}; English by Whisper", ""]
    for i, (start, end, text) in enumerate(segs, 1):
        vtt += [str(i), f"{ts(start)} --> {ts(end)}", text, ""]
        txt.append(f"[{ts(start)[3:8]}] {text}")
    video.with_suffix(".en.vtt").write_text("\n".join(vtt), encoding="utf-8")
    video.with_suffix(".en.txt").write_text("\n".join(txt) + "\n", encoding="utf-8")


def natural_key(p: Path):
    import re
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", p.name)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("series", nargs="*", help="series folder names (default: all)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--language", default=None)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    import mlx_whisper  # imported late so --help works without it

    folders = [VIDEO_DIR / s for s in args.series] if args.series else sorted(
        p for p in VIDEO_DIR.iterdir() if p.is_dir() and not p.name.startswith(".")
    )
    for folder in folders:
        if not folder.is_dir():
            sys.exit(f"Not a series folder: {folder}")
        videos = sorted((p for p in folder.iterdir() if p.suffix.lower() in VIDEO_EXT and not p.name.startswith(".")), key=natural_key)
        if args.limit:
            videos = videos[: args.limit]
        print(f"\n== {folder.name} ({len(videos)} videos)", flush=True)
        for v in videos:
            if v.with_suffix(".en.vtt").exists() and not args.force:
                print(f"  skip {v.name} (already done)", flush=True)
                continue
            t0 = time.time()
            result = mlx_whisper.transcribe(
                str(v),
                path_or_hf_repo=args.model,
                task="translate",
                language=args.language,
                condition_on_previous_text=False,  # avoids runaway repetition
                verbose=None,
            )
            segs = clean_segments(result["segments"])
            write_outputs(v, segs, result.get("language", "?"))
            print(f"  done {v.name}: {len(segs)} lines, language={result.get('language')}, {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
