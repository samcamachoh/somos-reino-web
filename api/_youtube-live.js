// Shared YouTube live/upcoming parsing for /api/live and /api/upcoming.
//
// Watch pages still describe a broadcast in ytInitialData even when YouTube
// withholds ytInitialPlayerResponse behind a bot check. liveBroadcastDetails
// is no longer a reliable signal on those pages, and the canonical link can
// be the string "undefined", so video IDs come from the player or from
// currentVideoEndpoint when those older fields are missing.
const PLAYLIST_ID = 'PLsHpz1KAchvrgZdyP_RYCzfQDhkvn5Bd7';
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?playlist_id=${PLAYLIST_ID}`;
const FETCH_MS = 8000;
const PAGE_HEADERS = {
  'Accept-Language': 'en-US,en;q=0.9',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

function extractAll(xml, tag) {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

function extractChannelId(xml) {
  const tagMatch = xml.match(/<yt:channelId>(.*?)<\/yt:channelId>/);
  if (tagMatch) return tagMatch[1];
  const uriMatch = xml.match(/youtube\.com\/channel\/(UC[\w-]+)/);
  return uriMatch ? uriMatch[1] : null;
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

function extractJsonAfter(html, marker) {
  const markerAt = html.indexOf(marker);
  if (markerAt < 0) return null;
  const start = html.indexOf('{', markerAt + marker.length);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); }
        catch (e) { return null; }
      }
    }
  }
  return null;
}

function readAssignedJson(html, name) {
  return extractJsonAfter(html, `var ${name} = `)
    || extractJsonAfter(html, `${name} = `);
}

function findFirst(node, key) {
  if (!node || typeof node !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFirst(item, key);
      if (found != null) return found;
    }
    return null;
  }
  for (const value of Object.values(node)) {
    const found = findFirst(value, key);
    if (found != null) return found;
  }
  return null;
}

function textFrom(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value.simpleText) return value.simpleText;
  if (Array.isArray(value.runs)) return value.runs.map(run => run.text || '').join('');
  return '';
}

function canonicalVideoId(html) {
  const match = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
  return match ? match[1] : null;
}

function pageTitle(html) {
  const match = html.match(/<title>([^<]*)<\/title>/);
  if (!match) return '';
  return decodeEntities(match[1]).replace(/\s*-\s*YouTube$/, '').trim();
}

function scheduledIso(value) {
  if (!value) return null;
  if (/^\d+$/.test(String(value))) {
    const ms = Number(value) * (String(value).length <= 10 ? 1000 : 1);
    const date = new Date(ms);
    return isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(value);
  return isNaN(date.getTime()) ? null : date.toISOString();
}

function readBroadcast(html) {
  const player = readAssignedJson(html, 'ytInitialPlayerResponse');
  const data = readAssignedJson(html, 'ytInitialData');
  const details = player && player.videoDetails;
  const micro = player && player.microformat && player.microformat.playerMicroformatRenderer;
  const broadcast = micro && micro.liveBroadcastDetails;
  const view = data && findFirst(data, 'videoViewCountRenderer');
  const upcoming = data && findFirst(data, 'upcomingEventData');
  const primary = data && findFirst(data, 'videoPrimaryInfoRenderer');
  const watch = data && data.currentVideoEndpoint && data.currentVideoEndpoint.watchEndpoint;

  const videoId = (details && details.videoId)
    || (watch && watch.videoId)
    || canonicalVideoId(html)
    || null;

  const playerLive = Boolean(details && details.isLive === true && !(broadcast && broadcast.isLiveNow === false));
  const detailsLive = Boolean(broadcast && broadcast.isLiveNow === true);
  const pageLive = Boolean(view && view.isLive === true);
  const isLive = Boolean(videoId && (playerLive || detailsLive || pageLive));

  const scheduledStartTime = scheduledIso(
    (broadcast && (broadcast.startTimestamp || broadcast.scheduledStartTime))
    || (upcoming && upcoming.startTime)
  );
  const upcomingInFuture = scheduledStartTime && new Date(scheduledStartTime).getTime() > Date.now();
  const isUpcoming = Boolean(!isLive && videoId && (
    (details && details.isUpcoming === true)
    || upcomingInFuture
  ));

  const title = (details && details.title)
    || textFrom(primary && primary.title)
    || pageTitle(html)
    || '';

  return {
    videoId,
    title,
    isLive,
    isUpcoming,
    scheduledStartTime: isUpcoming ? scheduledStartTime : null,
    source: playerLive || detailsLive ? 'player' : pageLive ? 'page' : isUpcoming ? 'upcoming' : 'none',
  };
}

async function fetchPage(url) {
  const res = await fetch(url, {
    headers: PAGE_HEADERS,
    signal: AbortSignal.timeout(FETCH_MS),
  });
  const html = res.ok ? await res.text() : '';
  return { status: res.status, ok: res.ok, html };
}

async function fetchFeed(url = FEED_URL) {
  const feedRes = await fetch(url, { signal: AbortSignal.timeout(FETCH_MS) });
  if (!feedRes.ok) throw new Error(`YouTube feed returned ${feedRes.status}`);
  return feedRes.text();
}

function videoIdsFromFeed(xml, limit = 5) {
  return extractAll(xml, 'entry')
    .slice(0, limit)
    .map(entry => (entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/) || [])[1])
    .filter(Boolean);
}

async function recentVideoIds(channelId, playlistXml) {
  if (channelId) {
    try {
      const channelXml = await fetchFeed(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
      const ids = videoIdsFromFeed(channelXml);
      if (ids.length) return ids;
    } catch (e) { /* playlist fallback below */ }
  }
  return videoIdsFromFeed(playlistXml);
}

module.exports = {
  PLAYLIST_ID,
  FEED_URL,
  extractChannelId,
  decodeEntities,
  readBroadcast,
  fetchPage,
  fetchFeed,
  recentVideoIds,
};
