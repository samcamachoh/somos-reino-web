const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readBroadcast } = require('../api/_youtube-live');
const liveHandler = require('../api/live');
const upcomingHandler = require('../api/upcoming');

function page({ player, data, canonical = 'undefined', title = ' - YouTube' }) {
  return `<html><head>
    <link rel="canonical" href="${canonical}">
    <title>${title}</title>
    <script>
      var ytInitialPlayerResponse = ${JSON.stringify(player)};
      var ytInitialData = ${JSON.stringify(data)};
    </script>
  </head></html>`;
}

const withheldPlayer = {
  playabilityStatus: { status: 'LOGIN_REQUIRED', reason: "Sign in to confirm you're not a bot" },
};

function watchData({ videoId, title, isLive, views, startTime }) {
  const viewCount = isLive
    ? { videoViewCountRenderer: { isLive: true, originalViewCount: String(views || 1), viewCount: { runs: [{ text: `${views || 1} watching now` }] } } }
    : { videoViewCountRenderer: { originalViewCount: String(views || 12), viewCount: { simpleText: `${views || 12} views` } } };
  const contents = [{
    videoPrimaryInfoRenderer: {
      title: { runs: [{ text: title }] },
      viewCount,
    },
  }];
  if (startTime) contents.push({ upcomingEventData: { startTime: String(startTime) } });
  return {
    currentVideoEndpoint: { watchEndpoint: { videoId } },
    contents: { twoColumnWatchNextResults: { results: { results: { contents } } } },
  };
}

test('reads a live broadcast from the watch page when the player is withheld', () => {
  const html = page({
    player: withheldPlayer,
    data: watchData({ videoId: 'jFRV9tluVU4', title: 'Join us for Church!', isLive: true, views: 1 }),
  });
  const broadcast = readBroadcast(html);
  assert.equal(broadcast.isLive, true);
  assert.equal(broadcast.videoId, 'jFRV9tluVU4');
  assert.equal(broadcast.title, 'Join us for Church!');
  assert.equal(broadcast.source, 'page');
});

test('does not treat a finished sermon as live', () => {
  const html = page({
    player: withheldPlayer,
    data: watchData({ videoId: 'ISM4xZw0xus', title: 'Ensanchamiento', isLive: false, views: 42 }),
  });
  const broadcast = readBroadcast(html);
  assert.equal(broadcast.isLive, false);
  assert.equal(broadcast.isUpcoming, false);
  assert.equal(broadcast.videoId, 'ISM4xZw0xus');
});

test('reads a live broadcast from the player response when YouTube includes it', () => {
  const html = page({
    player: {
      videoDetails: { videoId: 'abcdefghijk', title: 'Sunday Celebration', isLive: true },
      microformat: { playerMicroformatRenderer: { liveBroadcastDetails: { isLiveNow: true } } },
    },
    data: watchData({ videoId: 'abcdefghijk', title: 'Sunday Celebration', isLive: true }),
    canonical: 'https://www.youtube.com/watch?v=abcdefghijk',
  });
  const broadcast = readBroadcast(html);
  assert.equal(broadcast.isLive, true);
  assert.equal(broadcast.videoId, 'abcdefghijk');
  assert.equal(broadcast.source, 'player');
});

test('reads a scheduled stream from upcomingEventData', () => {
  const start = Math.floor(Date.now() / 1000) + 3600;
  const html = page({
    player: withheldPlayer,
    data: watchData({ videoId: 'abcdefghijk', title: 'Culto', isLive: false, startTime: start }),
  });
  const broadcast = readBroadcast(html);
  assert.equal(broadcast.isLive, false);
  assert.equal(broadcast.isUpcoming, true);
  assert.equal(broadcast.videoId, 'abcdefghijk');
  assert.ok(broadcast.scheduledStartTime);
});

function mockRes() {
  const out = { headers: {}, statusCode: 200, body: null };
  return {
    out,
    setHeader(k, v) { out.headers[k] = v; },
    status(code) { out.statusCode = code; return this; },
    json(body) { out.body = body; return this; },
  };
}

test('/api/live reports the current channel broadcast from the live page', async () => {
  const realFetch = global.fetch;
  const liveHtml = page({
    player: withheldPlayer,
    data: watchData({ videoId: 'jFRV9tluVU4', title: 'Join us for Church!', isLive: true, views: 1 }),
  });
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('feeds/videos.xml?playlist_id=')) {
      return { ok: true, text: async () => '<feed><yt:channelId>UCo83C9IuFzwW1f49NAjmV-w</yt:channelId></feed>' };
    }
    if (u.includes('/channel/UCo83C9IuFzwW1f49NAjmV-w/live')) {
      return { ok: true, status: 200, text: async () => liveHtml };
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  try {
    const res = mockRes();
    await liveHandler({ method: 'GET', query: {} }, res);
    assert.equal(res.out.statusCode, 200);
    assert.deepEqual(res.out.body, { live: true, url: 'https://www.youtube.com/watch?v=jFRV9tluVU4' });
  } finally {
    global.fetch = realFetch;
  }
});

test('/api/upcoming returns a scheduled stream from the live page', async () => {
  const realFetch = global.fetch;
  const start = Math.floor(Date.now() / 1000) + 7200;
  const upcomingHtml = page({
    player: withheldPlayer,
    data: watchData({ videoId: 'abcdefghijk', title: 'Culto', isLive: false, startTime: start }),
  });
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('feeds/videos.xml?playlist_id=')) {
      return { ok: true, text: async () => '<feed><yt:channelId>UCo83C9IuFzwW1f49NAjmV-w</yt:channelId></feed>' };
    }
    if (u.includes('/channel/UCo83C9IuFzwW1f49NAjmV-w/live')) {
      return { ok: true, status: 200, text: async () => upcomingHtml };
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  try {
    const res = mockRes();
    await upcomingHandler({ method: 'GET', query: {} }, res);
    assert.equal(res.out.body.upcoming.videoId, 'abcdefghijk');
    assert.equal(res.out.body.upcoming.url, 'https://www.youtube.com/watch?v=abcdefghijk');
    assert.equal(res.out.body.upcoming.title, 'Culto');
  } finally {
    global.fetch = realFetch;
  }
});
