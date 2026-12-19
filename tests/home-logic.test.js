const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../public/home-logic.js');

const mkSeries = (id, n, dur = 540) => ({ id, title: id, episodes: Array.from({ length: n }, () => ({ duration: dur })) });
const at = (h) => new Date(2026, 11, 17, h, 0);

test('greeting by time of day', () => {
  assert.equal(H.greeting(at(7)), 'Good morning.');
  assert.equal(H.greeting(at(14)), 'Good afternoon.');
  assert.equal(H.greeting(at(21)), 'Good evening.');
  assert.equal(H.greeting(at(3)), 'Good evening.');
});

test('stopped near the end', () => {
  const s = H.seriesState(mkSeries('T', 50), { ep: 11, t: 470, dur: 540, frac: { 11: 0.87 } });
  assert.equal(s.action, 'resume');
  assert.equal(s.epIndex, 11);
  assert.equal(s.buttonLabel, 'Resume episode 12');
  assert.equal(s.statusLine, 'You stopped a minute before the end.');
  assert.equal(s.metaLine, 'Episode 12 of 50, 1 min left');
});

test('stopped a few minutes in', () => {
  const s = H.seriesState(mkSeries('T', 50), { ep: 11, t: 300, dur: 540, frac: { 11: 0.55 } });
  assert.equal(s.statusLine, 'You stopped 5 minutes into episode 12.');
  assert.equal(s.metaLine, 'Episode 12 of 50, 4 min left');
});

test('finished an episode: next is up', () => {
  const s = H.seriesState(mkSeries('T', 50), { ep: 11, t: 539, dur: 540, frac: { 11: 1 } });
  assert.equal(s.action, 'play');
  assert.equal(s.epIndex, 12);
  assert.equal(s.buttonLabel, 'Play episode 13');
  assert.equal(s.statusLine, 'Episode 13 is up next.');
  assert.equal(s.metaLine, 'Episode 13 of 50');
});

test('finished the series', () => {
  const s = H.seriesState(mkSeries('T', 3), { ep: 2, t: 540, dur: 540, frac: { 0: 1, 1: 1, 2: 1 } });
  assert.equal(s.finished, true);
  assert.equal(s.action, 'again');
  assert.equal(s.epIndex, 0);
  assert.equal(s.buttonLabel, 'Watch again from episode 1');
  assert.equal(s.statusLine, 'You finished it. Pick something new below.');
  assert.equal(s.watchedCount, 3);
});

test('not started', () => {
  const s = H.seriesState(mkSeries('T', 13), {});
  assert.equal(s.started, false);
  assert.equal(s.action, 'start');
  assert.equal(s.buttonLabel, 'Start episode 1');
  assert.equal(s.statusLine, 'Pick a series to begin.');
  assert.equal(s.metaLine, '13 episodes');
});

test('old progress without dur falls back to the episode duration, then to no time', () => {
  const s = H.seriesState(mkSeries('T', 50, 540), { ep: 11, t: 300, frac: { 11: 0.55 } });
  assert.equal(s.metaLine, 'Episode 12 of 50, 4 min left');
  const u = H.seriesState(mkSeries('T', 50, null), { ep: 11, t: 300, frac: { 11: 0.55 } });
  assert.equal(u.action, 'resume');
  assert.equal(u.statusLine, 'You stopped partway through episode 12.');
  assert.equal(u.metaLine, 'Episode 12 of 50');
});

test('order: most recent first, then unstarted alphabetically', () => {
  const lib = [mkSeries('Zed', 3), mkSeries('Alpha', 3), mkSeries('Mid', 3), mkSeries('Old', 3)];
  const prog = { Mid: { ep: 0, t: 10, at: 200 }, Old: { ep: 1, t: 10 }, Zed: { ep: 0, t: 5, at: 300 } };
  const { hero, rest } = H.orderSeries(lib, prog);
  assert.equal(hero.id, 'Zed');
  assert.deepEqual(rest.map((s) => s.id), ['Mid', 'Old', 'Alpha']);
});

test('order: nothing watched -> first alphabetically is the hero', () => {
  const { hero, rest } = H.orderSeries([mkSeries('B', 1), mkSeries('A', 1)], {});
  assert.equal(hero.id, 'A');
  assert.deepEqual(rest.map((s) => s.id), ['B']);
});

test('facts line', () => {
  const s = { id: 'T', episodes: [{ duration: 84 }, { duration: 130 }, { duration: 95 }] };
  assert.equal(H.factsLine(s, { frac: { 0: 1 } }), '3 episodes, about 1–2 min each. 1 watched.');
  assert.equal(H.factsLine({ id: 'U', episodes: [{ duration: 290 }] }, {}), '1 episode, about 5 min.');
});
