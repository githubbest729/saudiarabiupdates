import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed } from '../scripts/lib/rss.mjs';
import { aggregate } from '../scripts/lib/aggregate.mjs';
import { handleProxy } from '../scripts/lib/proxy-core.mjs';

const NOW = Date.parse('2026-12-09T12:00:00Z');

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Test Feed</title>
<item>
  <title><![CDATA[Riyadh Metro &amp; Vision 2030 update]]></title>
  <link>https://www.arabnews.com/node/1?utm_source=rss</link>
  <description><![CDATA[<p>The <b>Riyadh</b> metro...</p><img src="/img/a.jpg">]]></description>
  <pubDate>Wed, 09 Dec 2026 08:00:00 +0300</pubDate>
  <category>Business</category><category><![CDATA[Transport]]></category>
  <media:content url="https://cdn.example.com/photo.jpg" medium="image"/>
  <guid>g1</guid>
</item>
<item>
  <title>Stocks in Tokyo slide</title>
  <link>https://www.arabnews.com/node/2</link>
  <description>Asian shares fall on rate worries</description>
  <pubDate>Wed, 09 Dec 2026 07:00:00 +0300</pubDate>
</item>
<item>
  <title>Old Saudi story</title>
  <link>https://www.arabnews.com/node/3</link>
  <pubDate>Mon, 01 Jan 2024 07:00:00 +0300</pubDate>
</item>
<item>
  <title>Jeddah port wins award</title>
  <link>javascript:alert(1)</link>
</item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom Feed</title>
<entry><title>Dammam expo opens</title><link rel="alternate" href="https://example.sa/e1"/><updated>2026-12-09T05:00:00Z</updated><summary>Summary text</summary><category term="Events"/></entry>
</feed>`;

test('parseFeed handles RSS with CDATA, categories and images', () => {
  const { feedTitle, items } = parseFeed(RSS);
  assert.equal(feedTitle, 'Test Feed');
  assert.equal(items.length, 4);
  assert.equal(items[0].title, 'Riyadh Metro &amp; Vision 2030 update');
  assert.equal(items[0].image, 'https://cdn.example.com/photo.jpg');
  assert.deepEqual(items[0].categories, ['Business', 'Transport']);
  assert.equal(items[1].image, '');
});

test('parseFeed handles Atom', () => {
  const { feedTitle, items } = parseFeed(ATOM);
  assert.equal(feedTitle, 'Atom Feed');
  assert.equal(items[0].link, 'https://example.sa/e1');
  assert.equal(items[0].published, '2026-12-09T05:00:00Z');
  assert.deepEqual(items[0].categories, ['Events']);
});

test('parseFeed tolerates garbage', () => {
  assert.deepEqual(parseFeed('<html>not a feed</html>').items, []);
  assert.deepEqual(parseFeed('').items, []);
});

const sources = [
  { id: 'an', name: 'Arab News', homepage: 'https://www.arabnews.com/', feedUrl: 'https://feeds.test/an.xml', lang: 'en', verified: true, saudiOnly: true, priority: 1, enabled: true },
  { id: 'sg', name: 'Saudi Gazette', homepage: 'https://saudigazette.com.sa/', feedUrl: 'https://feeds.test/sg.xml', lang: 'en', verified: true, saudiOnly: true, priority: 2, enabled: true },
  { id: 'off', name: 'Disabled', homepage: 'https://off.example/', feedUrl: 'https://feeds.test/off.xml', enabled: false },
  { id: 'none', name: 'No URL', homepage: 'https://none.example/', feedUrl: '', enabled: true }
];

function fakeFetch(map) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    const body = map[url];
    if (body instanceof Error) throw body;
    if (body == null) return new Response('nope', { status: 404 });
    return new Response(body, { status: 200, headers: { 'content-type': 'application/xml; charset=utf-8' } });
  };
  impl.calls = calls;
  return impl;
}

test('aggregate filters, sanitises and reports per-source status', async () => {
  const fetchImpl = fakeFetch({ 'https://feeds.test/an.xml': RSS, 'https://feeds.test/sg.xml': ATOM });
  const payload = await aggregate(sources, { fetchImpl, now: NOW, retries: 0 });
  assert.deepEqual(fetchImpl.calls.sort(), ['https://feeds.test/an.xml', 'https://feeds.test/sg.xml']);
  assert.equal(payload.stats.sourcesTried, 2);
  assert.equal(payload.stats.sourcesOk, 2);
  const titles = payload.articles.map((a) => a.title);
  assert.ok(titles.includes('Riyadh Metro & Vision 2030 update'), 'entities decoded once');
  assert.ok(titles.includes('Dammam expo opens'));
  assert.ok(!titles.some((t) => t.includes('Tokyo')), 'off-topic story dropped');
  assert.ok(!titles.some((t) => t.includes('Old Saudi')), 'stale story dropped');
  assert.ok(!titles.some((t) => t.includes('Jeddah port')), 'javascript: link dropped');
  const metro = payload.articles.find((a) => a.title.includes('Metro'));
  assert.equal(metro.url, 'https://www.arabnews.com/node/1');
  assert.equal(metro.summary, 'The Riyadh metro...');
  assert.equal(metro.image, 'https://cdn.example.com/photo.jpg');
  assert.equal(metro.source.verified, true);
  assert.ok(['vision-2030', 'national', 'economy'].includes(metro.category));
  assert.equal(payload.timezone, 'Asia/Riyadh');
  assert.match(payload.generatedAtKSA, /\+03:00$/);
  assert.equal(payload.edition, '2026-12-09-PM');
  assert.ok(payload.articles.every((a) => !('ts' in a) && !('tokens' in a)));
});

test('aggregate survives a failing feed and carries over recent previous stories', async () => {
  const previous = [
    { id: 'prev1', title: 'Earlier Saudi story from last edition', url: 'https://saudigazette.com.sa/prev', source: { id: 'sg', name: 'Saudi Gazette', verified: true, saudiOnly: true, priority: 2 }, category: 'national', publishedAt: '2026-12-08T10:00:00.000Z', summary: '', tags: [], lang: 'en', image: null }
  ];
  const fetchImpl = fakeFetch({ 'https://feeds.test/an.xml': RSS, 'https://feeds.test/sg.xml': new Error('boom') });
  const payload = await aggregate(sources, { fetchImpl, now: NOW, retries: 0, previous });
  assert.equal(payload.stats.sourcesOk, 1);
  assert.equal(payload.stats.sources.sg.status, 'error');
  assert.match(payload.stats.sources.sg.error, /boom/);
  assert.equal(payload.stats.carriedOver, 1);
  assert.ok(payload.articles.some((a) => a.id === 'prev1'));
});

test('aggregate reports total failure', async () => {
  const payload = await aggregate(sources, { fetchImpl: fakeFetch({}), now: NOW, retries: 0 });
  assert.equal(payload.stats.sourcesOk, 0);
  assert.equal(payload.articles.length, 0);
});

test('proxy handler: CORS preflight, method guard and error mapping', async () => {
  const preflight = await handleProxy({ method: 'OPTIONS', origin: 'https://a.example', allowedOrigin: 'https://a.example' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['Access-Control-Allow-Origin'], 'https://a.example');
  const post = await handleProxy({ method: 'POST' });
  assert.equal(post.status, 405);
  const failing = await handleProxy({ method: 'GET', fetchImpl: fakeFetch({}) });
  assert.equal(failing.status, 502);
  assert.equal(failing.headers['Cache-Control'], 'no-store');
});
