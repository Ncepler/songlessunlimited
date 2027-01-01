// GET /api/preview?id=<Deezer track id> -> { url }
// Preview links are signed and expire, so they are looked up at play time.
export default async function handler(req, res) {
  const send = (status, body, cache = 'no-store') => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', cache);
    res.end(JSON.stringify(body));
  };
  const id = new URL(req.url, 'http://localhost').searchParams.get('id') ?? '';
  if (!/^\d{1,15}$/.test(id)) return send(400, { error: 'bad id' });
  try {
    const upstream = await fetch(`https://api.deezer.com/track/${id}`, { signal: AbortSignal.timeout(8000) });
    const track = await upstream.json();
    if (track.preview) return send(200, { url: track.preview }, 'public, max-age=60');
    // 800 = no such track; anything else (e.g. rate limit) is worth retrying
    const gone = !track.error || track.error.code === 800;
    return send(gone ? 404 : 503, { error: 'no preview' });
  } catch {
    return send(502, { error: 'upstream failed' });
  }
}
