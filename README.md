# Afterglow

Full-screen vertical (9:16) video player for your phone. Serves a folder of mp4 episodes
from your Mac and plays them back to back, short-drama style.

## Run

```bash
node server.js          # Node 18+, no npm install needed
```

It prints a `phone:` URL (e.g. `http://192.168.1.15:8787`). Open it on a phone on the
same Wi-Fi. Change the port with `PORT=9000 node server.js`, or the folder with `VIDEO_DIR=/path`.

## Adding videos

```
videos/
  <Series Name>/
    EP01.mp4
    EP02.mp4 ...
```

Each folder is a series; episodes are sorted naturally (EP2 before EP10). Loose mp4s in
`videos/` appear as "Loose videos". Cover thumbnails are made with `ffmpeg` if it's
installed (cached in `.cache/`).

## On the phone

- **Swipe up / down**: next / previous episode
- **Tap**: play/pause · **double-tap left/right edge**: −10s / +10s
- Episodes auto-advance; turn it off with "Auto-next" in the episode grid
- Speaker button: opens a volume slider with a mute button (`m` on a keyboard). The level is
  remembered. iPhone doesn't let web pages set a video's volume, so there the sound goes
  through Web Audio; until you turn it below 100% the app leaves iPhone audio untouched.
- Fit/Fill button: letterboxed, or cropped to fill the whole screen
- Sideways (16:9) videos rotate automatically to fill the screen — just turn the phone.
  The rotate button (top bar, only shown for sideways videos) turns this off. If your phone
  is already in landscape, or Android full screen is on, the screen turns instead.
- Progress is remembered per series; tapping a series resumes where you stopped
- Screen stays awake while playing; lock-screen next/prev buttons work

**Full screen**
- Android (Chrome): goes full screen automatically when you start a series.
- iPhone: Safari can't make a web page full screen, so tap **Share → Add to Home Screen**
  and open Afterglow from the icon. It then runs full screen with no browser bars.

## Chinese transcripts and English subtitles

`tools/subtitles.py` runs entirely on this Mac (nothing uploaded), in two steps:

1. **Paraformer** (FunASR) writes down the Mandarin with timings: `EP01.zh.vtt`, `EP01.zh.txt`
2. **Qwen** (`Huihui-Qwen3.5-9B-abliterated-mlx-4bit` through mlx-lm) translates each whole
   episode: `EP01.en.vtt` (the player shows this; CC button toggles) and `EP01.en.txt`

### How to generate subtitles

1. Open Terminal and go to the project folder:

   ```bash
   cd /Users/muslim/Code/scratches/swplayer
   ```

2. Run the tool. For **Mom Azhi** (the default):

   ```bash
   uv run --python 3.12 --with funasr --with torch==2.15.0 --with torchaudio==2.11.1 --with huggingface_hub \
     --with mlx-lm==0.32.2 tools/subtitles.py
   ```

   For **another series**, add its folder name from `videos/`, in quotes:

   ```bash
   uv run --python 3.12 --with funasr --with torch==2.15.0 --with torchaudio==2.11.1 --with huggingface_hub \
     --with mlx-lm==0.32.2 tools/subtitles.py "Series Name"
   ```

   To try only the **first episode** before doing a whole series, add `--limit 1`:

   ```bash
   uv run --python 3.12 --with funasr --with torch==2.15.0 --with torchaudio==2.11.1 --with huggingface_hub \
     --with mlx-lm==0.32.2 tools/subtitles.py "Series Name" --limit 1
   ```

3. Check `videos/<Series Name>/names.txt` (made on the first run of a series). If a name is
   spelled wrong, fix it and redo the English:

   ```bash
   uv run --python 3.12 --with funasr --with torch==2.15.0 --with torchaudio==2.11.1 --with huggingface_hub \
     --with mlx-lm==0.32.2 tools/subtitles.py "Series Name" --only translate --force
   ```

4. Reload the page on the phone. Subtitles show automatically; the CC button turns them off.

5. Series descriptions and episode titles/summaries (shown on the series page) are written by
   Qwen into `videos/<Series Name>/info.json` right after the English. To make or redo only
   those (edit `info.json` by hand any time):

   ```bash
   uv run --python 3.12 --with funasr --with torch==2.15.0 --with torchaudio==2.11.1 --with huggingface_hub \
     --with mlx-lm==0.32.2 tools/subtitles.py "Series Name" --only info
   ```

### Details

- **Names:** each series folder gets a `names.txt` (`阿芝 = Azhi`, one per line), drafted
  from the transcripts. Fix any wrong spelling there, then rerun with
  `--only translate --force` to redo the English.
- **Offline by default:** it only uses models already saved on this Mac and never contacts
  Hugging Face. Add `--download` the first time on a new Mac, or after changing `--model`.
- Done episodes are skipped, so you can stop and rerun. `--force` redoes them;
  `--only transcribe` / `--only translate` runs one step.
- About 10 s (Chinese) + 5 s (English) per episode once the models are downloaded.
  Reload the page after new subtitles are made.
- The older Whisper subtitles are kept as `EP01.whisper.en.*`; the old tool is
  `tools/subtitles_whisper.py`.
- Tests: `uv run --python 3.12 --with pytest pytest tools/tests -q` and `node --test tests/home-logic.test.js`
