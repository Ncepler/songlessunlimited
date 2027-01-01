// Text matching shared by the game and the song-list builder.
export const fold = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Drops "(Remastered 2011)", "- Radio Edit", "feat. X" and the like.
const bareTitle = (t) => t
  .replace(/\s*[([][^)\]]*(remaster|version|edit|mix|feat\.?|ft\.|from |live|mono|stereo|anniversary)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo|from ).*$/i, '')
  .replace(/\s+(feat\.?|ft\.)\s.*$/i, '');

export const artistKey = (a) => fold(a).replace(/^the /, '');
export const songKey = (title, artist) => `${fold(bareTitle(title)) || fold(title)}|${artistKey(artist)}`;
