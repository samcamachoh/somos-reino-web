// Serverless function: best-effort detection of whether the channel is
// currently live.
//
// The channel's /live URL serves the current broadcast's watch page when one
// is active. Live status is read from the player response when YouTube
// includes it, and from the watch page itself when a bot check withholds the
// player. If the channel page cannot be read, the newest channel uploads are
// checked directly so a broadcast still counts before it is added to the
// sermon playlist.
const {
  extractChannelId,
  readBroadcast,
  fetchPage,
  fetchFeed,
  recentVideoIds,
} = require('./_youtube-live');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const debug = req.query && (req.query.debug === '1' || req.query.debug === 'true');
  const trace = { channelId: null, channelCheck: null, fallbackChecks: [] };

  try {
    const xml = await fetchFeed();
    const channelId = extractChannelId(xml);
    trace.channelId = channelId;

    if (channelId) {
      const page = await fetchPage(`https://www.youtube.com/channel/${channelId}/live`);
      const broadcast = page.ok ? readBroadcast(page.html) : { isLive: false, videoId: null, source: 'none' };
      trace.channelCheck = {
        status: page.status,
        htmlLength: page.html.length,
        videoId: broadcast.videoId,
        source: broadcast.source,
        parsedIsLiveNow: Boolean(broadcast.isLive),
      };

      if (broadcast.isLive && broadcast.videoId) {
        const payload = { live: true, url: `https://www.youtube.com/watch?v=${broadcast.videoId}` };
        return res.status(200).json(debug ? { ...payload, debug: trace } : payload);
      }
    }

    const videoIds = await recentVideoIds(channelId, xml);
    for (const videoId of videoIds) {
      const page = await fetchPage(`https://www.youtube.com/watch?v=${videoId}`);
      const broadcast = page.ok ? readBroadcast(page.html) : { isLive: false, videoId: null, source: 'none' };
      trace.fallbackChecks.push({
        videoId,
        status: page.status,
        source: broadcast.source,
        parsedIsLiveNow: Boolean(broadcast.isLive),
      });

      if (broadcast.isLive) {
        const payload = { live: true, url: `https://www.youtube.com/watch?v=${broadcast.videoId || videoId}` };
        return res.status(200).json(debug ? { ...payload, debug: trace } : payload);
      }
    }

    const payload = { live: false };
    return res.status(200).json(debug ? { ...payload, debug: trace } : payload);
  } catch (err) {
    const payload = { live: false, error: 'Upstream unavailable' };
    return res.status(200).json(debug ? { ...payload, debug: trace, detail: err.message } : payload);
  }
};
