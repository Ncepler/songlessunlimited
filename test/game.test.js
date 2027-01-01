import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, outcome, search, buildIndex, draw, record, emptyStats, shareText, toSong, CATEGORIES, LENGTHS } from '../public/game.js';

const a = toSong([1, 'Some Song (Remastered 2011)', 'The Band']);

test('judges right song, right artist and wrong', () => {
  assert.equal(judge(toSong([2, 'Some Song', 'Band']), a), 'right');
  assert.equal(judge(toSong([3, 'Other', 'The Band']), a), 'artist');
  assert.equal(judge(toSong([4, 'Some Song', 'Someone Else']), a), 'wrong');
});

test('in musicals any recording of the song counts', () => {
  const cover = toSong([5, 'Some Song', 'Someone Else']);
  assert.equal(judge(cover, a, true), 'right');
  assert.equal(judge(cover, a), 'wrong');
});

test('a round ends on a correct guess or after the last try', () => {
  assert.equal(outcome([{ result: 'skip' }]), null);
  assert.equal(outcome([{ result: 'skip' }, { result: 'right' }]), 'won');
  assert.equal(outcome(LENGTHS.map(() => ({ result: 'wrong' }))), 'lost');
});

test('search ignores accents and punctuation and matches title plus artist', () => {
  const index = buildIndex([[toSong([1, "Don't Stop", 'Beyoncé'])]]);
  assert.equal(search(index, 'dont beyonce').length, 1);
  assert.equal(search(index, '   ').length, 0);
});

test('the bag plays every song once before repeating', () => {
  let bag = [];
  const seen = [];
  for (let i = 0; i < 5; i++) {
    const next = draw(bag, [1, 2, 3, 4, 5]);
    bag = next.bag;
    seen.push(next.id);
  }
  assert.deepEqual(seen.sort(), [1, 2, 3, 4, 5]);
});

test('stats track streaks and the winning try', () => {
  const won = record(emptyStats(), [{ result: 'skip' }, { result: 'right' }]);
  assert.deepEqual([won.played, won.won, won.streak, won.dist[1]], [1, 1, 1, 1]);
  assert.equal(record(won, LENGTHS.map(() => ({ result: 'skip' }))).streak, 0);
  assert.match(shareText('Pop', [{ result: 'right' }], 'u'), /from 0\.1s\n🟢····/);
});

test('every category has 300 distinct songs', async () => {
  for (const [slug] of CATEGORIES) {
    const songs = (await import(`../public/songs/${slug}.js`)).default.map(toSong);
    assert.equal(songs.length, 300, slug);
    assert.equal(new Set(songs.map((s) => s.key)).size, 300, slug);
    assert.ok(songs.every((s) => Number.isInteger(s.id) && s.title && s.artist), slug);
  }
});

test('every song can be found by its own title and artist', async () => {
  const lists = [];
  for (const [slug] of CATEGORIES) lists.push((await import(`../public/songs/${slug}.js`)).default.map(toSong));
  const index = buildIndex(lists);
  const missed = lists.flat().filter((s) => !search(index, `${s.title} ${s.artist}`).some((m) => m.key === s.key));
  assert.deepEqual(missed, []);
});

test('every musicals song names its show', async () => {
  const shows = (await import('../public/songs/shows.js')).default;
  const songs = (await import('../public/songs/musicals.js')).default.map(toSong);
  assert.deepEqual(songs.filter((s) => !shows[s.key]), []);
});
