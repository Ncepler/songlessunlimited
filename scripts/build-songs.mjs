// Rebuilds public/songs/*.js from Deezer playlists. Stores only track id, title and artist.
// Run: node scripts/build-songs.mjs
import { writeFile } from 'node:fs/promises';
import { songKey, artistKey } from '../public/text.js';

const PER_LIST = 300;
const MIN_RANK = 250_000; // Deezer popularity; screens out self-promoted obscurities
const CATEGORIES = {
  'top-hits': ['greatest hits of all time', 'all time hits', 'best songs ever', '70s hits', '80s hits', '90s hits', '2000s hits', '2010s hits', 'top hits 2020s', 'classic hits', 'throwback hits', 'karaoke classics'],
  pop: ['pop classics', 'pop all time hits', 'best pop songs ever', '80s pop', '90s pop', '2000s pop', '2010s pop', 'pop hits', 'pop anthems', 'teen pop throwback'],
  rock: ['rock classics', 'classic rock', 'rock anthems', 'best rock songs ever', '70s rock', '80s rock', '90s rock', '2000s rock', 'alternative rock classics', 'grunge classics', 'hard rock classics', 'indie rock anthems'],
  'hip-hop': ['hip hop classics', 'rap classics', 'best hip hop songs ever', '90s hip hop', '2000s hip hop', '2010s hip hop', 'old school hip hop', 'rap hits', 'hip hop anthems', 'trap hits', 'us rap hits'],
  musicals: ['the greatest showman', 'musicals', 'best musical songs', 'broadway hits', 'broadway musicals', 'movie musicals', 'disney songs', 'disney hits', 'hamilton', 'high school musical', 'west end musicals', 'musical theatre', 'show tunes', 'encanto frozen moana', 'grease mamma mia'],
  edm: ['edm classics', 'edm anthems', 'best edm songs ever', 'dance classics', 'festival anthems', 'electro house classics', '2010s edm', '90s dance', 'house classics', 'trance classics', 'edm hits', 'dubstep classics', 'edm bangers', 'electronic dance hits', 'tomorrowland classics', 'progressive house anthems', 'eurodance 90s', 'club classics 2000s'],
};
const PLAYLISTS_PER_QUERY = 20;
// Covers and filler that would make a round unfair.
const JUNK = /karaoke|tribute|made famous|originally performed|cover(ed)? version|instrumental version|workout|8.?bit|lullaby|ringtone|\bhits crew\b|party band|christmas|xmas|jingle bells/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url, tries = 6) {
  const wait = last + 130 - Date.now(); // Deezer allows 50 requests per 5 seconds
  last = Math.max(Date.now(), last + 130);
  if (wait > 0) await sleep(wait);
  try {
    const res = await fetch(url);
    const body = await res.json();
    if (body.error) throw new Error(JSON.stringify(body.error));
    return body;
  } catch (e) {
    if (tries <= 1) throw e;
    await sleep(2000);
    return get(url, tries - 1);
  }
}

async function findPlayable({ title, artist }) {
  const q = `artist:"${artist.replace(/"/g, '')}" track:"${title.replace(/"/g, '')}"`;
  const res = await get(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=25`).catch(() => ({ data: [] }));
  const key = songKey(title, artist);
  return res.data
    .filter((t) => t.preview && t.readable !== false && songKey(t.title_short || t.title, t.artist.name) === key && !JUNK.test(t.title))
    .sort((a, b) => b.rank - a.rank)[0]?.id ?? null;
}

// Name categories to rebuild only those: node scripts/build-songs.mjs musicals
const only = process.argv.slice(2);
for (const [name, queries] of Object.entries(CATEGORIES).filter(([n]) => !only.length || only.includes(n))) {
  const playlists = new Set();
  for (const q of queries) {
    const res = await get(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=40`);
    res.data.filter((p) => p.nb_tracks >= 20 && p.nb_tracks <= 600 && !/karaoke version|workout|christmas/i.test(p.title))
      .slice(0, PLAYLISTS_PER_QUERY).forEach((p) => playlists.add(p.id));
  }
  const songs = new Map();
  for (const id of playlists) {
    let url = `https://api.deezer.com/playlist/${id}/tracks?limit=100`;
    const seen = new Set();
    while (url) {
      const page = await get(url).catch(() => ({ data: [] }));
      for (const t of page.data) {
        const title = (t.title_short || t.title).trim();
        const artist = t.artist?.name?.trim();
        if (!artist) continue;
        const playable = Boolean(t.preview) && t.readable !== false;
        if (JUNK.test(`${t.title} ${artist}`)) continue;
        const key = songKey(title, artist);
        if (seen.has(key)) continue;
        seen.add(key);
        const s = songs.get(key) ?? { id: null, title, artist, count: 0, rank: 0, best: -1 };
        s.count++;
        s.rank = Math.max(s.rank, t.rank);
        // keep the most popular playable release of the song
        if (playable && t.rank > s.best) Object.assign(s, { id: t.id, title, artist, best: t.rank });
        songs.set(key, s);
      }
      url = page.next;
    }
  }
  const perArtist = new Map();
  const ranked = [...songs.values()]
    .filter((s) => s.rank >= MIN_RANK)
    .sort((a, b) => b.count - a.count || b.rank - a.rank);
  const top = [];
  for (const s of ranked) {
    if (top.length === PER_LIST) break;
    const a = artistKey(s.artist);
    if ((perArtist.get(a) ?? 0) >= 15) continue;
    // Playlists often point at a retired release; look for one that still plays.
    if (!s.id) s.id = await findPlayable(s);
    if (!s.id) continue;
    perArtist.set(a, (perArtist.get(a) ?? 0) + 1);
    top.push(s);
  }
  const rows = top.map((s) => JSON.stringify([s.id, s.title, s.artist])).join(',\n');
  await writeFile(new URL(`../public/songs/${name}.js`, import.meta.url), `// [Deezer track id, title, artist], most popular first\nexport default [\n${rows}\n];\n`);
  console.log(name, 'playlists', playlists.size, 'candidates', songs.size, 'kept', top.length, 'min count', top.at(-1)?.count);
}
