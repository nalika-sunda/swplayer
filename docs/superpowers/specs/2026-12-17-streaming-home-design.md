# SW Player as a streaming site — design

Date: 2026-12-17 · Status: awaiting approval

## Intent
Make SW Player feel nicer to come back to. Today the home screen is a plain list of series
and tapping one drops you straight into the player. It should open like a personal
streaming site: it greets you, shows where you stopped, gets you back in with one tap, and
gives each series a page with a description and an episode list.

Audience: one person, watching on an iPhone (Opera, WebKit), usually in the evening, over
home Wi-Fi from the Mac running `server.js`.

## Goals
- Home screen (direction "E · Good evening, cinematic", approved in mockups).
- Series page with an episode list (approved in mockups).
- Descriptions and episode titles/summaries written locally by Qwen from transcripts.
- Player keeps its behavior; restyled to match.

## Non-goals
- Accounts, multiple users, syncing progress between devices (progress stays in the
  phone's browser storage, as today).
- Search, genres, recommendations, ratings.
- AI-generated cover art (rejected: slow, doesn't match the actors).
- Changing how playback works (swipe, sideways rotation, page-drawn subtitles, autoplay).

## Anti-goals
- Breaking the iPhone fixes: no `<track>` elements (they broke playback with error 4), keep
  sideways rotation and the full-screen behavior.
- Any build step, framework or npm dependency.
- Sending anything off the Mac (Qwen runs locally, offline by default).
- Looking templated: the approved E look is the reference, not a generic dark theme.

## Approaches considered
1. **Grow the current plain HTML/CSS/JS app — chosen.** No build, no dependencies, keeps all
   iPhone fixes.
2. Rebuild with React/Svelte + build tooling — rejected: tooling and rebuilds for three
   screens, risks the iPhone fixes.
3. Jellyfin/Plex — rejected: heavy installs, their look, none of the custom pieces.

## Visual language (from approved mockup E)
- Background deep plum `#120d1c`; raised surfaces `#24183a`; text `#F1EAF7`; secondary text
  `#c8bdd9` / `#a99dbc`; accent soft pink `#F7C8E0` with ink `#2a1236` on pink.
- Display: **Big Shoulders Display 800** for series titles only (large, tight, ~0.9 line
  height). Everything else: **Bricolage Grotesque** (400/600/800).
- Fonts self-hosted as woff2 in `public/fonts/` (works when the Mac is offline).
- Rounded, soft shapes: pill buttons, 10–22 px radii. Progress bars 3 px, pink on 16% white.
- Pictures are video frames under a plum gradient so text stays readable.
- Reference mockups: `.superpowers/brainstorm/32202-1797496204/content/home-combo-v2.html`
  (variant E) and `series-page.html` (episode list).

## Screens

### Home (`#/`)
- **Hero** (top ~65% of screen): frame of the most recently watched series, behind a plum
  gradient that is darker at the top and bottom.
  - Greeting at top by local time: Good morning (5–12), Good afternoon (12–18),
    Good evening (18–5).
  - Status sentence under it, by state:
    - mid-episode with ≤ 2 min left: "You stopped a minute before the end." (or "N minutes")
    - mid-episode otherwise: "You stopped N minutes into episode X."
    - episode finished, next exists: "Episode X is up next."
    - series finished: "You finished it. Pick something new below."
    - nothing watched yet anywhere: greeting + "Pick a series to begin." and the hero
      shows the first series in the list with a "Start episode 1" button.
  - Title in display type, line "Episode X of N, M min left", pink **Resume episode X**
    button (or "Play episode X" / "Start episode 1"). Button plays directly (one tap).
  - Tapping the hero picture or title (not the button) opens that series' page.
- **List** of the other series: 54 px rounded frame, title, "Episode X of N" (or "Not
  started"), 3 px progress bar (episodes watched / total). Order: most recently watched
  first, then not-started series alphabetically. Tap opens the series page.

### Series page (`#/series/<id>`)
- Back button (top left) to home. Hero frame (~45% height) with the title over it.
- Description (2 sentences, from `info.json`; hidden if absent).
- Pink Resume/Play/Start button (same rules as home).
- Facts line: "N episodes, about X–Y min each. K watched." (durations from the server).
- Episode list, one row each: 16:9 frame (92×52), "X. Title" (title from `info.json`, else
  "Episode X"), one-line summary (hidden if absent).
  - Watched (≥ 90%) rows dimmed; in-progress row shows a pink bar under its picture.
  - On open, scroll so the current episode is the first visible row.
  - Tapping a row plays that episode from the start.

### Player (`#/s/<id>/<ep>`, unchanged route)
- Same behavior. Restyle only: plum/pink colors, Bricolage for UI text, titles in the
  display face in the top bar if they fit. Back from the player returns to the series page.

## Data

### Progress (phone, localStorage, existing key `swp:p:<series id>`)
Existing: `{ ep, t, frac: { [episodeIndex]: fraction } }`. Add:
- `at`: timestamp of last save (to find the most recent series and say "yesterday").
- `dur`: duration of episode `ep` in seconds (to compute "M min left" on the home screen).
Watched = `frac[i] ≥ 0.9`. Existing saved progress keeps working; missing `at` sorts last.

### Series info (Mac, `videos/<series>/info.json`, written by Qwen, hand-editable)
```json
{
  "description": "Two sentences.",
  "episodes": { "EP01": { "title": "Short title", "summary": "One line." } }
}
```
Keys are episode file stems. Any field may be missing; the UI falls back gracefully.

### Server (`server.js`)
- `/api/series` adds per series: `description`, and per episode: `title`, `summary`,
  `duration` (seconds, via `ffprobe`, cached in `.cache/`), and `poster` stays.
- Poster frames: chosen from ~40% into the episode; try a few positions and keep the first
  frame that isn't too dark/bright (mean luma between ~0.12 and ~0.85, from ffmpeg's
  `signalstats`). Two sizes: hero (~900 px wide) and thumbnail (~320 px). Cached in
  `.cache/` as today.

## Generating series info
New step in `tools/subtitles.py`: `--only info` (and run automatically after translation).
For each series with English transcripts (`EPxx.en.txt`):
- per episode: Qwen reads that episode's English transcript and returns a short title
  (≤ 6 words) and a one-line summary (≤ 18 words);
- per series: Qwen reads the episode summaries and writes a two-sentence description.
Skips entries already in `info.json` unless `--force`. Writes valid JSON only.
Also fix the names.txt bug found 2026-12-17: the model repeated lines until the token
limit; deduplicate entries and stop at the first repeat.

## Constraints
- iPhone WebKit first (see memory: no `<track>`; full-screen and rotation rules).
- Must stay usable at 390×844 and in sideways (rotated) player mode; also fine on desktop.
- No npm dependencies; Node built-ins + ffmpeg/ffprobe only (already installed).
- Respect reduced motion; visible focus for keyboard on desktop.

## Calls made during review (not discussed; easy to change)
- The hero picture is a frame from the episode you stopped in (or the next one if that
  episode is finished), so it matches the Resume button.
- The home route becomes `#/`; the existing `#/s/<id>/<ep>` player links keep working, and a
  reload on any screen returns to that screen.
- Series that can't get transcripts (non-Mandarin audio) simply show no descriptions; the
  tool reports them and moves on. Behind My Sister-in-Law's Door can be run through the
  tool for descriptions; its subtitles stay switched off with the CC button, since English
  is already in the picture.
- A newly added series appears in the list as "Not started"; it doesn't take over the hero.

## Left to the builder
Exact spacing and type sizes beyond the mockups, gradient stops, transition details
between screens, prompt wording for Qwen, frame-pick thresholds, file split within
`public/`, how the hero picks a frame when the next episode has none cached yet.
