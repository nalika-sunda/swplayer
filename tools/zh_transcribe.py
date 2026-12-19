"""Mandarin speech -> timed Chinese subtitle lines, with FunASR Paraformer (runs locally)."""
import subprocess
import sys
import tempfile
from pathlib import Path

from subs_common import punctuate_segments, split_sentence


def load_asr():
    from funasr import AutoModel

    return AutoModel(
        # Hugging Face copies of the FunASR models (ModelScope downloads are very slow from here).
        model="funasr/paraformer-zh",  # Mandarin recognition
        vad_model="funasr/fsmn-vad",   # finds where speech is, skips music/silence
        punc_model="funasr/ct-punc",   # adds punctuation, which gives sentence boundaries
        hub="hf",
        disable_update=True,
        log_level="ERROR",
    )


def _to_wav(video: Path, out: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(video),
         "-vn", "-ac", "1", "-ar", "16000", str(out)],
        check=True,
    )


def transcribe(model, video: Path) -> list:
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "audio.wav"
        _to_wav(video, wav)
        res = model.generate(input=str(wav), sentence_timestamp=True, batch_size_s=300)
    cues = []
    for r in res:
        # When FunASR can't align punctuation it falls back to unpunctuated speech chunks;
        # put the punctuation back from the full text so lines break at commas, not mid-phrase.
        segs = [(x["start"] / 1000, x["end"] / 1000, x["text"]) for x in r.get("sentence_info", [])]
        for s, e, text in punctuate_segments(segs, r.get("text", "")):
            cues += split_sentence(s, e, text.replace(" ", ""))
    return cues


if __name__ == "__main__":  # quick manual check: python zh_transcribe.py video.mp4
    from subs_common import ts

    m = load_asr()
    for s, e, t in transcribe(m, Path(sys.argv[1])):
        print(ts(s), ts(e), t)
