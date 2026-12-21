const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const pages = fs.readdirSync(root).filter(f => f.endsWith('.html'));
const HOST = 'https://www.somosreino.org';
// Events that ended before the structured data was added don't need an entry.
const SCHEMA_SINCE = '2026-12-23';

function graph(html) {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1])['@graph'] : [];
}

test('site URLs use the www host (the bare domain redirects to it)', () => {
  for (const f of [...pages, 'sitemap.xml', 'robots.txt', 'llms.txt']) {
    assert.doesNotMatch(read(f), /https:\/\/somosreino\.org/, f);
  }
});

test('every sitemap URL is an indexable page whose canonical matches', () => {
  const locs = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
  assert.ok(locs.length);
  for (const loc of locs) {
    if (/\/en(\/|$)/.test(loc)) continue; // built pages: see en.test.cjs
    const html = read((loc.slice(HOST.length + 1) || 'index') + '.html');
    assert.ok(html.includes(`<link rel="canonical" href="${loc}" />`), loc);
    assert.doesNotMatch(html, /name="robots" content="noindex/, loc);
  }
});

test('structured data parses on every page', () => {
  for (const f of pages) graph(read(f));
});

test('Event structured data matches the dated events on the page', () => {
  const html = read('events.html');
  const events = graph(html).filter(n => n['@type'] === 'Event');
  const rows = [...html.matchAll(/data-date="([\d-]+)" data-start="([\d:]+)"(?: data-end-time="([\d:]+)")?[\s\S]*?class="event-title"[^>]*>([^<]+)</g)]
    .map(([, date, start, end, title]) => ({ date, key: `${title.trim()} ${date}T${start} ${end || ''}` }));
  const keys = events.map(e => `${e.name} ${e.startDate.slice(0, 16)} ${(e.endDate || '').slice(11, 16)}`);
  for (const row of rows.filter(r => r.date >= SCHEMA_SINCE)) assert.ok(keys.includes(row.key), 'missing Event: ' + row.key);
  for (const key of keys) assert.ok(rows.some(r => r.key === key), 'Event without a row: ' + key);
  for (const e of events) {
    // The offset must be the real church-time offset on that date
    const [hour, minute] = new Date(e.startDate).toLocaleTimeString('en-GB', { timeZone: 'America/New_York' }).split(':');
    assert.equal(`${hour}:${minute}`, e.startDate.slice(11, 16), e.name);
    assert.ok(fs.existsSync(path.join(root, e.image.slice(HOST.length + 1))), e.image);
  }
});

test('welcome subdomain is a redirect, since a rewrite of / loses to index.html', () => {
  const { redirects, rewrites } = JSON.parse(read('vercel.json'));
  assert.equal(redirects.find(r => r.source === '/').destination, HOST + '/welcome');
  assert.ok(!rewrites.some(r => r.source === '/'));
});
