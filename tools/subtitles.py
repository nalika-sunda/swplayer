"""Chinese transcript + English subtitles for each video, made locally on this Mac.

1. Paraformer (FunASR) writes down the Mandarin with timings  -> EPxx.zh.vtt / EPxx.zh.txt
2. Qwen (mlx-lm) translates each whole episode, using names.txt -> EPxx.en.vtt / EPxx.en.txt
   (the player shows EPxx.en.vtt). The English lines use the Chinese lines' timings.

names.txt (one per series folder, lines like `阿芝 = Azhi`) keeps character names consistent.
It is drafted from the first episodes if missing; edit it and rerun with
`--only translate --force` to apply your fixes.

Usage (from the project folder):
    uv run --python 3.12 --with funasr --with torch==2.15.0 --with torchaudio==2.11.1 --with huggingface_hub \\
        --with mlx-lm==0.32.2 tools/subtitles.py                 # Mom Azhi
    ... tools/subtitles.py "Some Series" --limit 1               # first episode only
Options:
    --force                       redo episodes that are already done
    --only transcribe|translate|info   run one step (info = series description and
                                  episode titles/summaries in info.json, from the English)
    --model NAME                  mlx-lm model for translation
    --download                    allow downloading models (first run, or a new --model)

By default it runs offline: it only uses models already saved in ~/.cache/huggingface
and never contacts Hugging Face.
"""
import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from subs_common import read_vtt, write_txt, write_vtt  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
VIDEO_DIR = ROOT / "videos"
VIDEO_EXT = {".mp4", ".m4v", ".mov"}
DEFAULT_SERIES = ["Mom Azhi"]  # Behind My Sister-in-Law's Door has English burned into the picture
NAMES_SAMPLE_CHARS = 4000


def natural_key(p: Path):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", p.name)]


def out(video: Path, kind: str) -> Path:  # kind like "zh.vtt", "en.txt", "whisper.en.vtt"
    return video.with_name(f"{video.stem}.{kind}")


def backup_whisper(video: Path) -> None:
    """Old Whisper English has no matching .zh.vtt; keep it as EPxx.whisper.en.* once."""
    if out(video, "en.vtt").exists() and not out(video, "zh.vtt").exists() \
            and not out(video, "whisper.en.vtt").exists():
        for ext in ("vtt", "txt"):
            if out(video, f"en.{ext}").exists():
                out(video, f"en.{ext}").rename(out(video, f"whisper.en.{ext}"))


def transcribe_all(series: str, videos: list, force: bool) -> None:
    asr = None
    for v in videos:
        if out(v, "zh.vtt").exists() and not force:
            print(f"  skip {v.name} (Chinese already done)", flush=True)
            continue
        if asr is None:
            from zh_transcribe import load_asr
            asr = load_asr()
        from zh_transcribe import transcribe
        t0 = time.time()
        backup_whisper(v)
        cues = transcribe(asr, v)
        write_vtt(out(v, "zh.vtt"), cues)
        write_txt(out(v, "zh.txt"), cues, f"# {series} — {v.stem} (Chinese, Paraformer)")
        print(f"  zh {v.name}: {len(cues)} lines, {time.time() - t0:.0f}s", flush=True)


_TRANSLATOR = {}


def get_translator(model: str):
    if model not in _TRANSLATOR:
        from zh_translate import Translator
        _TRANSLATOR[model] = Translator(model)
    return _TRANSLATOR[model]


def _transcript_text(path: Path) -> str:
    return "\n".join(r for r in path.read_text(encoding="utf-8").splitlines() if r and not r.startswith("#"))


def info_all(series: str, folder: Path, videos: list, force: bool, model: str) -> None:
    """Write videos/<series>/info.json: a series description plus a title and summary per episode."""
    info_file = folder / "info.json"
    try:
        info = json.loads(info_file.read_text(encoding="utf-8")) if info_file.exists() else {}
    except json.JSONDecodeError:
        print("  info.json is not valid JSON; leaving it alone", flush=True)
        return
    episodes = info.setdefault("episodes", {})
    have_text = [v for v in videos if out(v, "en.txt").exists()]
    if not have_text:
        print("  skip (no English transcripts yet)", flush=True)
        return
    changed = False
    for v in have_text:
        if not force and episodes.get(v.stem, {}).get("title"):
            continue
        t0 = time.time()
        ep = get_translator(model).make_episode_info(_transcript_text(out(v, "en.txt"))[:6000])
        if ep:
            episodes[v.stem] = ep
            changed = True
            print(f"  info {v.name}: {ep.get('title', '?')} ({time.time() - t0:.0f}s)", flush=True)
            info_file.write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if changed or force or not info.get("description"):
        summaries = [episodes[v.stem]["summary"] for v in videos if episodes.get(v.stem, {}).get("summary")]
        if summaries:
            info["description"] = get_translator(model).make_description(summaries)
            print(f"  description: {info['description']}", flush=True)
    info_file.write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def translate_all(series: str, folder: Path, videos: list, force: bool, model: str) -> None:
    todo = [v for v in videos if out(v, "zh.vtt").exists() and (force or not out(v, "en.vtt").exists())]
    for v in videos:
        if not out(v, "zh.vtt").exists():
            print(f"  skip {v.name} (no Chinese transcript yet)", flush=True)
        elif v not in todo:
            print(f"  skip {v.name} (English already done)", flush=True)
    if not todo:
        return
    tr = get_translator(model)

    names_file = folder / "names.txt"
    if not names_file.exists():
        sample = "\n".join(c[2] for v in videos if out(v, "zh.vtt").exists() for c in read_vtt(out(v, "zh.vtt")))
        names = tr.make_names(sample[:NAMES_SAMPLE_CHARS])
        if names:
            names_file.write_text(names + "\n", encoding="utf-8")
            print(f"  wrote names.txt ({len(names.splitlines())} names) — edit it if any look wrong", flush=True)
        else:
            print("  no names found; continuing without names.txt", flush=True)
    names = names_file.read_text(encoding="utf-8").strip() if names_file.exists() else ""

    for v in todo:
        t0 = time.time()
        backup_whisper(v)
        zh = read_vtt(out(v, "zh.vtt"))
        en = tr.translate([c[2] for c in zh], names)
        cues = [(s, e, t) for (s, e, _), t in zip(zh, en)]
        write_vtt(out(v, "en.vtt"), cues)
        write_txt(out(v, "en.txt"), cues, f"# {series} — {v.stem} (English, translated from Chinese by Qwen)")
        print(f"  en {v.name}: {len(cues)} lines, {time.time() - t0:.0f}s", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("series", nargs="*", help=f"series folder names (default: {DEFAULT_SERIES})")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", choices=["transcribe", "translate", "info"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--model", default=None)
    ap.add_argument("--download", action="store_true", help="allow downloading models")
    args = ap.parse_args()
    if not args.download:
        # Must be set before huggingface_hub is imported (funasr/mlx-lm are imported later).
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
    try:
        run(args)
    except Exception as e:
        if not args.download and "offline" in f"{type(e).__name__} {e}".lower():
            sys.exit(f"A model isn't saved on this Mac yet ({e}).\nRun again with --download once.")
        raise


def run(args):
    from zh_translate import DEFAULT_MODEL
    jobs = []
    for name in args.series or DEFAULT_SERIES:
        folder = VIDEO_DIR / name
        if not folder.is_dir():
            sys.exit(f"Not a series folder: {folder}")
        videos = sorted((p for p in folder.iterdir()
                         if p.suffix.lower() in VIDEO_EXT and not p.name.startswith(".")), key=natural_key)
        jobs.append((name, folder, videos[: args.limit] if args.limit else videos))

    if args.only in (None, "transcribe"):
        for name, folder, videos in jobs:
            print(f"\n== {name}: Chinese transcript ({len(videos)} videos)", flush=True)
            transcribe_all(name, videos, args.force)
    if args.only in (None, "translate"):
        for name, folder, videos in jobs:
            print(f"\n== {name}: English translation", flush=True)
            translate_all(name, folder, videos, args.force, args.model or DEFAULT_MODEL)
    if args.only in (None, "info"):
        for name, folder, videos in jobs:
            print(f"\n== {name}: series info", flush=True)
            info_all(name, folder, videos, args.force, args.model or DEFAULT_MODEL)


if __name__ == "__main__":
    main()
