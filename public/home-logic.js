// Pure logic for the home and series screens: greeting, "where you stopped", button labels,
// ordering. No DOM here, so it can be tested with `node --test tests/`.
(function (root) {
  'use strict';

  const WATCHED = 0.9; // an episode counts as watched at 90%

  function greeting(date = new Date()) {
    const h = date.getHours();
    if (h >= 5 && h < 12) return 'Good morning.';
    if (h >= 12 && h < 18) return 'Good afternoon.';
    return 'Good evening.';
  }

  const minutes = (sec) => Math.max(1, Math.round(sec / 60));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function watchedCount(series, p) {
    const frac = (p && p.frac) || {};
    let n = 0;
    for (let i = 0; i < series.episodes.length; i++) if ((frac[i] || 0) >= WATCHED) n++;
    return n;
  }

  // What to show and do for one series, given its saved progress
  // ({ ep, t, frac: {i: fraction}, at, dur } or {}).
  function seriesState(series, p) {
    p = p || {};
    const n = series.episodes.length;
    const frac = p.frac || {};
    const watched = watchedCount(series, p);
    const started = p.ep != null || Object.keys(frac).length > 0;
    const base = { started, finished: false, watchedCount: watched, timeLeftSec: null, progress: n ? watched / n : 0 };

    if (!started) {
      return { ...base, action: 'start', epIndex: 0, buttonLabel: 'Start episode 1',
        statusLine: 'Pick a series to begin.', metaLine: plural(n, 'episode') };
    }
    const cur = Math.min(Math.max(p.ep || 0, 0), n - 1);
    if ((frac[n - 1] || 0) >= WATCHED && (cur === n - 1 || (frac[cur] || 0) >= WATCHED)) {
      return { ...base, finished: true, action: 'again', epIndex: 0, buttonLabel: 'Watch again from episode 1',
        statusLine: 'You finished it. Pick something new below.', metaLine: `${plural(n, 'episode')}, all watched` };
    }
    if ((frac[cur] || 0) >= WATCHED) {
      const next = cur + 1;
      return { ...base, action: 'play', epIndex: next, buttonLabel: `Play episode ${next + 1}`,
        statusLine: `Episode ${next + 1} is up next.`, metaLine: `Episode ${next + 1} of ${n}` };
    }
    const t = p.t || 0;
    if (t < 5) {
      return { ...base, action: 'play', epIndex: cur, buttonLabel: `Play episode ${cur + 1}`,
        statusLine: `Episode ${cur + 1} is up next.`, metaLine: `Episode ${cur + 1} of ${n}` };
    }
    const dur = p.dur || (series.episodes[cur] && series.episodes[cur].duration) || null;
    const left = dur ? Math.max(0, dur - t) : null;
    let statusLine;
    if (left == null) statusLine = `You stopped partway through episode ${cur + 1}.`;
    else if (left <= 120) {
      const m = minutes(left);
      statusLine = m === 1 ? 'You stopped a minute before the end.' : `You stopped ${m} minutes before the end.`;
    } else {
      const m = minutes(t);
      statusLine = m === 1 ? `You stopped a minute into episode ${cur + 1}.` : `You stopped ${m} minutes into episode ${cur + 1}.`;
    }
    return { ...base, action: 'resume', epIndex: cur, timeLeftSec: left, resumeAt: t,
      buttonLabel: `Resume episode ${cur + 1}`, statusLine,
      metaLine: `Episode ${cur + 1} of ${n}` + (left != null ? `, ${minutes(left)} min left` : '') };
  }

  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });

  // Hero = most recently watched series (or the first alphabetically if nothing is watched);
  // rest = other started series by recency, then not-started ones alphabetically.
  function orderSeries(library, progressById) {
    const prog = (s) => progressById[s.id] || {};
    const started = library.filter((s) => seriesState(s, prog(s)).started)
      .sort((a, b) => (prog(b).at || 0) - (prog(a).at || 0) || byTitle(a, b));
    const fresh = library.filter((s) => !seriesState(s, prog(s)).started).sort(byTitle);
    const all = [...started, ...fresh];
    return { hero: all[0] || null, rest: all.slice(1) };
  }

  function factsLine(series, p) {
    const n = series.episodes.length;
    const mins = series.episodes.map((e) => e.duration).filter(Boolean).map(minutes);
    let length = '';
    if (mins.length) {
      const lo = Math.min(...mins), hi = Math.max(...mins);
      length = lo === hi ? `, about ${lo} min${n === 1 ? '' : ' each'}` : `, about ${lo}–${hi} min each`;
    }
    const w = watchedCount(series, p);
    return `${plural(n, 'episode')}${length}.` + (w ? ` ${w} watched.` : '');
  }

  const api = { WATCHED, greeting, seriesState, orderSeries, factsLine, watchedCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HomeLogic = api;
})(this);
