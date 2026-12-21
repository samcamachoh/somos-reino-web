// Serverless function: returns the latest sermon videos (3 by default, up to 15 with ?limit=) from the church's
// YouTube playlist, read from YouTube's public RSS feed (no API key needed).
// Entries are sorted newest-first by published date here (the feed order follows the playlist).
const PLAYLIST_ID = 'PLsHpz1KAchvrgZdyP_RYCzfQDhkvn5Bd7';
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?playlist_id=${PLAYLIST_ID}`;
const FETCH_MS = 8000;

function extractAll(xml, tag) {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

function decodeEntities(str) {
  try {
    return str
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  } catch (e) {
    return str;
  }
}

function parseEntry(entry) {
  const videoId = (entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/) || [])[1];
  if (!videoId) return null;

  const title = (entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
  const published = (entry.match(/<published>(.*?)<\/published>/) || [])[1];
  const thumbnail = (entry.match(/<media:thumbnail url="(.*?)"/) || [])[1];
  const publishedDate = published ? new Date(published) : null;

  return {
    videoId,
    publishedAt: publishedDate && !isNaN(publishedDate) ? publishedDate.getTime() : 0,
    title: title ? decodeEntities(title) : 'Sermón',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    thumbnail: thumbnail || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    published: publishedDate && !isNaN(publishedDate) ? publishedDate.toISOString() : '',
    date: publishedDate && !isNaN(publishedDate)
      ? publishedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })
      : '',
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const feedRes = await fetch(FEED_URL, { signal: AbortSignal.timeout(FETCH_MS) });
    if (!feedRes.ok) throw new Error(`YouTube feed returned ${feedRes.status}`);
    const xml = await feedRes.text();

    // Home page asks for 6; sermons page asks for more (the feed holds the latest 15).
    const raw = parseInt((req.query || {}).limit, 10);
    const limit = Math.min(Math.max(Number.isFinite(raw) && raw > 0 ? raw : 3, 1), 15);

    // Playlist feeds follow the playlist's own order, not upload date, so sort
    // by published date (newest first) before taking the top N.
    const videos = extractAll(xml, 'entry')
      .map(parseEntry)
      .filter(Boolean)
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, limit)
      .map(({ publishedAt, ...video }) => video);

    return res.status(200).json({ videos });
  } catch (err) {
    return res.status(500).json({ videos: [], error: 'Upstream unavailable' });
  }
};
