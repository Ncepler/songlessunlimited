import { LENGTHS, CATEGORIES, toSong, judge, outcome, buildIndex, search, draw, emptyStats, record, shareText } from './game.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

// Saved progress. Storage can be blocked or hold junk, so both directions are guarded.
const STORE = 'needle-drop:v1';
let saved;
try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* start fresh */ }
saved = { category: CATEGORIES[0][0], rounds: {}, ...saved };
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* private mode */ } };
if (!CATEGORIES.some(([slug]) => slug === saved.category)) saved.category = CATEGORIES[0][0];

const lists = new Map();
const loadList = async (slug) => {
  if (!lists.has(slug)) lists.set(slug, (await import(`./songs/${slug}.js`)).default.map(toSong));
  return lists.get(slug);
};

let slot;          // saved data for the open category: { bag, id, tries, stats }
let answer;        // the song to guess
let picked = null; // song chosen in the search box, not yet submitted
let index = [];    // every song, for search
let matches = [];
let active = 0;
let clip = null;   // Promise of { buffer, start }
let source = null; // currently playing node
let token = 0;     // bumps on every round change, to drop stale async work
let audio;

// iPhones mute web audio when the ring switch is on silent unless the page says it is playing media.
if (navigator.audioSession) navigator.audioSession.type = 'playback';
const context = () => (audio ??= new (window.AudioContext || window.webkitAudioContext)());

/* ---------- audio ---------- */

// Phones can leave audio dead after you switch apps, so it is rebuilt on the next tap.
let stale = false;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  stop();
  stale = true;
});

function freshContext() {
  if (audio && (stale || audio.state === 'interrupted' || audio.state === 'closed')) {
    audio.close().catch(() => {});
    audio = undefined;
  }
  stale = false;
  return context();
}

async function fetchClip(id) {
  const meta = await fetch(`/api/preview?id=${id}`);
  if (!meta.ok) throw Object.assign(new Error('preview'), { status: meta.status });
  const file = await fetch((await meta.json()).url);
  if (!file.ok) throw new Error('download');
  const buffer = await context().decodeAudioData(await file.arrayBuffer());
  // Skip leading silence so the shortest clip is never empty.
  const data = buffer.getChannelData(0);
  let i = 0;
  while (i < data.length && Math.abs(data[i]) < 0.02) i++;
  return { buffer, start: i < data.length ? i / buffer.sampleRate : 0 };
}

function stop() {
  source?.stop();
  source = null;
  $('disc').classList.remove('spinning');
  document.body.classList.remove('playing');
}

async function play(seconds) {
  const mine = token;
  const ctx = freshContext(); // created and resumed inside the click, as iOS requires
  ctx.resume();
  if (source) return stop();
  try {
    const { buffer, start } = await clip;
    if (mine !== token) return;
    stop();
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    node.onended = () => { if (source === node) stop(); };
    node.start(0, start, seconds ?? buffer.duration);
    source = node;
    $('status').textContent = '';
    setTimeout(() => {
      if (mine === token && ctx.state !== 'running') $('status').textContent = 'Your browser blocked the sound. Tap play again, or reload the page.';
    }, 500);
    $('disc').classList.add('spinning');
    document.body.classList.add('playing');
  } catch {
    if (mine === token) loadClip();
  }
}

function loadClip(attempt = 0) {
  const mine = token;
  $('play').disabled = true;
  $('status').textContent = 'Cueing the record…';
  clip = fetchClip(answer.id);
  clip.then(() => {
    if (mine !== token) return;
    $('play').disabled = false;
    $('status').textContent = '';
  }, (error) => {
    if (mine !== token) return;
    // A track that has lost its preview is swapped out, but only before any guess.
    if (error.status === 404 && !slot.tries.length && attempt < 5) return newRound(attempt + 1);
    $('status').textContent = 'Couldn’t load this clip. Press play to retry.';
    $('play').disabled = false;
    clip = Promise.reject(error);
    clip.catch(() => {});
  });
}

/* ---------- rounds ---------- */

async function openCategory(slug) {
  saved.category = slug;
  save();
  const mine = ++token;
  stop();
  answer = null;
  $('play').disabled = true;
  document.querySelectorAll('#crates button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.slug === slug));
  let songs;
  try { songs = await loadList(slug); } catch {
    $('status').textContent = 'Couldn’t load the song list. Check your connection and reload.';
    return;
  }
  if (mine !== token) return;
  slot = saved.rounds[slug] ??= { bag: [], id: null, tries: [], stats: emptyStats() };
  answer = songs.find((s) => s.id === slot.id);
  if (!answer) return newRound();
  startRound();
}

function newRound(attempt = 0) {
  const songs = lists.get(saved.category);
  const next = draw(slot.bag, songs.map((s) => s.id));
  Object.assign(slot, { bag: next.bag, id: next.id, tries: [] });
  save();
  answer = songs.find((s) => s.id === next.id);
  startRound(attempt);
}

function startRound(attempt) {
  token++;
  stop();
  picked = null;
  $('query').value = '';
  closeMatches();
  render();
  loadClip(attempt);
}

function addTry(entry) {
  if (!answer || outcome(slot.tries)) return;
  stop();
  slot.tries.push(entry);
  if (outcome(slot.tries)) slot.stats = record(slot.stats, slot.tries);
  save();
  picked = null;
  $('query').value = '';
  closeMatches();
  render();
}

/* ---------- drawing ---------- */

function render() {
  const done = outcome(slot.tries);
  const step = Math.min(slot.tries.length - (done === 'won' ? 1 : 0), LENGTHS.length - 1);
  $('seconds').textContent = LENGTHS[step];
  // Square-root widths keep the tiny first segments visible.
  $('meter').replaceChildren(...LENGTHS.map((s, i) => {
    const part = el('i', { className: i <= step ? 'on' : '' });
    part.style.flexGrow = Math.sqrt(s - (LENGTHS[i - 1] ?? 0));
    return part;
  }));
  $('tries').replaceChildren(...LENGTHS.map((_, i) => {
    const t = slot.tries[i];
    const label = !t ? '' : t.result === 'skip' ? 'Skipped' : `${t.title} — ${t.artist}`;
    const note = { right: 'Correct', artist: 'Right artist', wrong: 'Wrong' }[t?.result] ?? '';
    return el('li', { className: t?.result ?? (i === step && !done ? 'current' : '') },
      el('b', { textContent: `A${i + 1}` }), el('span', { textContent: label }), el('em', { textContent: note }));
  }));
  $('form').hidden = Boolean(done);
  $('result').hidden = !done;
  renderAction();
  if (done) {
    $('verdict').textContent = done === 'won' ? `Got it from ${LENGTHS[slot.tries.length - 1]} seconds` : 'Out of tries. It was';
    $('result').className = done;
    $('answer').textContent = answer.title;
    $('by').textContent = answer.artist;
    showSource(answer);
    $('link').href = `https://www.deezer.com/track/${answer.id}`;
    $('share').textContent = 'Share';
  }
}

// Musicals only, and only once the round is over, so it is never a hint.
async function showSource(song) {
  $('from').hidden = true;
  if (saved.category !== 'musicals') return;
  const shows = (await import('./songs/shows.js').catch(() => null))?.default;
  if (song !== answer || !shows?.[song.key]) return;
  $('from').textContent = `From ${shows[song.key]}`;
  $('from').hidden = false;
}

function renderAction() {
  const last = slot.tries.length === LENGTHS.length - 1;
  $('action').textContent = picked ? 'Guess' : last ? 'Give up' : 'Skip';
  $('action').className = picked ? 'primary' : '';
}

/* ---------- search ---------- */

let indexed = 0; // how many lists the index was built from
async function ensureIndex() {
  if (indexed === CATEGORIES.length) return;
  // One list failing to load must not take search down with it.
  const results = await Promise.allSettled(CATEGORIES.map(([slug]) => loadList(slug)));
  const loaded = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (loaded.length === indexed) return;
  indexed = loaded.length;
  index = buildIndex(loaded);
  if (indexed < CATEGORIES.length) $('status').textContent = 'Some songs are missing from search. Reload to fix.';
}

function closeMatches() {
  matches = [];
  $('matches').hidden = true;
  $('query').setAttribute('aria-expanded', 'false');
  $('query').removeAttribute('aria-activedescendant');
}

function showMatches() {
  matches = search(index, $('query').value);
  active = 0;
  if (!matches.length) return closeMatches();
  $('matches').replaceChildren(...matches.map((song, i) => {
    const item = el('li', { id: `match-${i}`, role: 'option' }, el('span', { textContent: song.title }), el('small', { textContent: song.artist }));
    item.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
    item.addEventListener('click', () => choose(song));
    return item;
  }));
  $('matches').hidden = false;
  $('query').setAttribute('aria-expanded', 'true');
  highlight();
}

function highlight() {
  [...$('matches').children].forEach((item, i) => item.setAttribute('aria-selected', i === active));
  $('query').setAttribute('aria-activedescendant', `match-${active}`);
  $('matches').children[active]?.scrollIntoView({ block: 'nearest' });
}

function choose(song) {
  picked = song;
  $('query').value = `${song.title} — ${song.artist}`;
  closeMatches();
  renderAction();
}

$('query').addEventListener('input', async () => {
  picked = null;
  if (slot) renderAction();
  await ensureIndex();
  showMatches();
});
$('query').addEventListener('blur', closeMatches);
$('query').addEventListener('keydown', (e) => {
  if (!matches.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    active = (active + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length;
    highlight();
  } else if (e.key === 'Enter') choose(matches[active]);
  else if (e.key === 'Escape') closeMatches();
  else return;
  e.preventDefault();
});

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!slot || !answer) return;
  if (picked) addTry({ result: judge(picked, answer, saved.category === 'musicals'), title: picked.title, artist: picked.artist });
  // Typed text that was never picked is not silently spent as a skip.
  else if ($('query').value.trim() && document.activeElement === $('query')) $('status').textContent = 'Pick a song from the list first.';
  else addTry({ result: 'skip' });
});

/* ---------- buttons ---------- */

// Tab skips while a round is open. Shift+Tab still moves between controls.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  if (document.querySelector('dialog[open]') || !answer || outcome(slot.tries)) return;
  e.preventDefault();
  if (!e.repeat) addTry({ result: 'skip' });
});

$('play').addEventListener('click', () => play(outcome(slot.tries) ? undefined : LENGTHS[slot.tries.length]));
$('replay').addEventListener('click', () => play());
$('next').addEventListener('click', () => newRound());
$('share').addEventListener('click', async () => {
  const name = CATEGORIES.find(([slug]) => slug === saved.category)[1];
  const text = shareText(name, slot.tries, location.origin);
  try {
    await navigator.clipboard.writeText(text);
    $('share').textContent = 'Copied!';
  } catch {
    prompt('Copy your result:', text);
  }
});

function renderStats() {
  const s = slot?.stats ?? emptyStats();
  $('stats-cat').textContent = CATEGORIES.find(([slug]) => slug === saved.category)[1];
  const rows = [['Played', s.played], ['Win %', s.played ? Math.round((100 * s.won) / s.played) : 0], ['Streak', s.streak], ['Best', s.best]];
  $('numbers').replaceChildren(...rows.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
  const max = Math.max(1, ...s.dist);
  $('bars').replaceChildren(...s.dist.map((n, i) => {
    const bar = el('i', { textContent: n });
    bar.style.width = `${Math.max(8, (100 * n) / max)}%`;
    return el('div', {}, el('b', { textContent: `${LENGTHS[i]}s` }), bar);
  }));
}

document.querySelectorAll('[data-open]').forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.open === 'stats') renderStats();
  $(button.dataset.open).showModal();
}));

$('crates').append(...CATEGORIES.map(([slug, name]) => {
  const button = el('button', { type: 'button', textContent: name });
  button.dataset.slug = slug;
  button.addEventListener('click', () => openCategory(slug));
  return button;
}));

if (!saved.seenHelp) {
  saved.seenHelp = true;
  $('help').showModal();
}
openCategory(saved.category);
