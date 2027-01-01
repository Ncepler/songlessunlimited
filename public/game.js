// Game rules, kept free of the DOM so they can be tested.
import { fold, songKey, artistKey } from './text.js';

export const LENGTHS = [0.1, 0.5, 2, 8, 15]; // seconds unlocked on each try
export const CATEGORIES = [
  ['top-hits', 'Top Hits'], ['pop', 'Pop'], ['rock', 'Rock'], ['hip-hop', 'Hip Hop'], ['edm', 'EDM'], ['musicals', 'Musicals'],
];

export const toSong = ([id, title, artist]) => ({ id, title, artist, key: songKey(title, artist) });

// anyRecording: show songs have film, stage and cover versions, so the title alone is enough.
export function judge(guess, answer, anyRecording = false) {
  const title = (song) => song.key.split('|')[0];
  if (guess.key === answer.key || (anyRecording && title(guess) === title(answer))) return 'right';
  return artistKey(guess.artist) === artistKey(answer.artist) ? 'artist' : 'wrong';
}

/** 'won', 'lost' or null while the round is still open. */
export function outcome(tries) {
  if (tries.some((t) => t.result === 'right')) return 'won';
  return tries.length >= LENGTHS.length ? 'lost' : null;
}

export function buildIndex(lists) {
  const rows = new Map();
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) {
    for (const song of lists.map((l) => l[i])) {
      if (!song) continue;
      const row = rows.get(song.key) ?? { song, title: fold(song.title), artist: fold(song.artist), all: '' };
      // Lists can spell one song differently; any of the spellings should find it.
      row.all += ` ${fold(song.title)} ${fold(song.artist)}`;
      rows.set(song.key, row);
    }
  }
  return [...rows.values()];
}

export function search(index, query, limit = 8) {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(' ');
  const hits = [];
  for (const row of index) {
    if (!words.every((w) => row.all.includes(w))) continue;
    const score = row.title === q ? 0 : row.title.startsWith(q) ? 1 : row.artist.startsWith(q) ? 2 : row.all.includes(` ${q}`) ? 3 : 4;
    hits.push({ score, row });
  }
  // equal scores keep index order, which is roughly most popular first
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map((h) => h.row.song);
}

/** Draws from a shuffled bag, so a song repeats only after every other one has played. */
export function draw(bag, ids, random = Math.random) {
  const valid = new Set(ids);
  let rest = bag.filter((id) => valid.has(id));
  if (!rest.length) rest = [...ids];
  const [id] = rest.splice(Math.floor(random() * rest.length), 1);
  return { id, bag: rest };
}

export const emptyStats = () => ({ played: 0, won: 0, streak: 0, best: 0, dist: LENGTHS.map(() => 0) });

export function record(stats, tries) {
  const won = outcome(tries) === 'won';
  const streak = won ? stats.streak + 1 : 0;
  return {
    played: stats.played + 1,
    won: stats.won + (won ? 1 : 0),
    streak,
    best: Math.max(stats.best, streak),
    dist: stats.dist.map((n, i) => n + (won && i === tries.length - 1 ? 1 : 0)),
  };
}

export function shareText(category, tries, url) {
  const marks = { right: '🟢', artist: '🟡', wrong: '🔴', skip: '⚪' };
  const row = LENGTHS.map((_, i) => (tries[i] ? marks[tries[i].result] : '·')).join('');
  const line = outcome(tries) === 'won' ? `Got it from ${LENGTHS[tries.length - 1]}s` : 'This one beat me';
  return `Needle Drop (${category}): ${line}\n${row}\n${url}`;
}
