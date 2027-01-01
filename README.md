# songlessunlimited

**Needle Drop**: an unlimited guess-the-song game. Hear 0.1 seconds, guess or skip, and each miss unlocks more (0.5, 2, 8, 15 seconds).

- Six categories (including Musicals) of 300 songs each (`public/songs/`): track id, title and artist only.
- Audio is Deezer's 30-second preview, looked up at play time by `api/preview.js`. No music is stored here.
- A category does not repeat a song until all 300 have come up. Progress and stats stay in the browser.

## Run

```
npm run dev     # http://localhost:3000
npm test
npm run songs   # rebuild the song lists (about 20 minutes)
```

## Deploy

Import into Vercel with framework "Other": `public/` is served as static files and `api/` as functions. No environment variables.

## Limits

- Previews are excerpts picked by Deezer, so a clip may not be the song's opening.
- Popularity is estimated from how many Deezer playlists include a song. Lists can hold a few odd entries.
- Check Deezer's API terms before using this commercially.
