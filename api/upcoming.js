// Serverless function: best-effort detection of an upcoming (scheduled but
// not yet started) live stream.
//
// The channel's /live URL also serves the waiting-room watch page for a
// scheduled stream. Status is read from the player response when present,
// and from the watch page when a bot check withholds the player. If that
// page cannot be read, the newest channel uploads are checked directly.
const {
  extractChannelId,
  decodeEntities,
  readBroadcast,
  fetchPage,
  fetchFeed,
  recentVideoIds,
} = require('./_youtube-live');

function upcomingPayload(broadcast, fallbackVideoId) {
  if (!broadcast || !broadcast.isUpcoming) return null;
  const videoId = broadcast.videoId || fallbackVideoId;
  if (!videoId || !broadcast.scheduledStartTime) return null;
  const start = new Date(broadcast.scheduledStartTime);
  if (isNaN(start.getTime()) || start.getTime() < Date.now()) return null;
  return {
    videoId,
    title: broadcast.title ? decodeEntities(broadcast.title) : 'Próxima transmisión en vivo',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    scheduledStartTime: start.toISOString(),
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  // Keep TTL in line with /api/live so a go-live doesn't leave a stale
  // "upcoming" badge for up to 10 minutes.
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const xml = await fetchFeed();
    const channelId = extractChannelId(xml);

    if (channelId) {
      const page = await fetchPage(`https://www.youtube.com/channel/${channelId}/live`);
      const upcoming = page.ok ? upcomingPayload(readBroadcast(page.html), null) : null;
      if (upcoming) return res.status(200).json({ upcoming });
    }

    const videoIds = await recentVideoIds(channelId, xml);
    for (const videoId of videoIds) {
      const page = await fetchPage(`https://www.youtube.com/watch?v=${videoId}`);
      const upcoming = page.ok ? upcomingPayload(readBroadcast(page.html), videoId) : null;
      if (upcoming) return res.status(200).json({ upcoming });
    }

    return res.status(200).json({ upcoming: null });
  } catch (err) {
    return res.status(200).json({ upcoming: null, error: 'Upstream unavailable' });
  }
};
