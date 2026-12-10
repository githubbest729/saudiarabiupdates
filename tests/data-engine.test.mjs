import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { processPayload, parsePayload, createEngine } from '../js/utils/data-engine.js';
import { toKSAISO, ksaDateKey, editionLabel, formatKSA, relativeTime } from '../js/utils/date-ksa.js';

const NOW = Date.parse('2026-12-09T12:00:00Z');

const payload = {
  generatedAt: '2026-12-09T03:00:00Z',
  sources: [{ id: 'gazette', name: 'Saudi Gazette', verified: true, saudiOnly: true, priority: 2 }],
  articles: [
    { title: 'Riyadh <b>announces</b> new metro line', url: 'https://saudigazette.com.sa/a1', source: { id: 'gazette' }, publishedAt: '2026-12-09T01:00:00Z', summary: '<script>x()</script>Details here' },
    { title: 'Stocks rise in New York', url: 'https://example.com/ny', source: { name: 'Other', verified: false }, publishedAt: '2026-12-09T01:00:00Z' },
    { title: 'Bad link story about Jeddah', url: 'javascript:alert(1)', source: { id: 'gazette' } },
    { title: '', url: 'https://saudigazette.com.sa/empty', source: { id: 'gazette' } },
    { title: 'Riyadh announces new metro line', url: 'https://saudigazette.com.sa/a1-copy', source: { id: 'gazette' }, publishedAt: '2026-12-09T01:05:00Z' },
    { title: 'Future dated Saudi story', url: 'https://saudigazette.com.sa/f', source: { id: 'gazette' }, publishedAt: '2030-01-01T00:00:00Z' }
  ]
};

test('parsePayload validates shape', () => {
  assert.throws(() => parsePayload('{}'), /articles/);
  assert.throws(() => parsePayload('not json'));
  assert.equal(parsePayload(JSON.stringify({ articles: [] })).articles.length, 0);
});

test('processPayload filters, sanitises, dedupes and counts drops', () => {
  const { articles, dropped, meta } = processPayload(payload, { now: NOW });
  assert.deepEqual(dropped, { invalid: 2, irrelevant: 1, duplicates: 1 });
  assert.equal(articles.length, 2);
  const metro = articles.find((a) => a.title.includes('metro'));
  assert.equal(metro.title, 'Riyadh announces new metro line');
  assert.equal(metro.summary, 'Details here');
  assert.equal(metro.source.verified, true);
  assert.ok(metro.id.startsWith('a'));
  assert.ok(metro.ts <= NOW + 3600e3);
  assert.equal(meta.timezone, 'Asia/Riyadh');
  assert.ok(articles.every((a) => a.ts <= NOW + 3600e3), 'future timestamps are clamped');
});

test('non-strict mode keeps off-topic stories', () => {
  const { articles } = processPayload(payload, { now: NOW, strict: false });
  assert.ok(articles.some((a) => a.title.includes('New York')));
});

test('the shipped seed file passes its own filter and validation', async () => {
  const raw = await readFile(new URL('../data/daily-news.json', import.meta.url), 'utf8');
  const result = processPayload(JSON.parse(raw), { now: Date.parse('2026-12-09T05:00:00Z') });
  const seed = JSON.parse(raw);
  assert.equal(seed.sample, true);
  assert.equal(result.articles.length, seed.articles.length, JSON.stringify(result.dropped));
  assert.ok(new Set(result.articles.map((a) => a.category)).size >= 5);
});

test('engine search supports category filter and multi-word queries', () => {
  const engine = createEngine();
  const text = JSON.stringify({
    sources: [{ id: 's', name: 'Saudi Gazette', verified: true, saudiOnly: true }],
    articles: [
      { title: 'Riyadh metro expands', url: 'https://x.sa/1', source: { id: 's' }, category: 'national', publishedAt: '2026-12-09T01:00:00Z' },
      { title: 'Tadawul closes higher on Aramco gains', url: 'https://x.sa/2', source: { id: 's' }, category: 'economy', publishedAt: '2026-12-09T02:00:00Z' },
      { title: 'Jeddah hosts film festival', url: 'https://x.sa/3', source: { id: 's' }, category: 'culture', publishedAt: '2026-12-09T03:00:00Z' }
    ]
  });
  const { articles } = engine.loadText(text, { now: NOW });
  assert.equal(articles.length, 3);
  const byTitle = (id) => articles.find((a) => a.id === id).title;
  assert.deepEqual(engine.search({}).map(byTitle), ['Jeddah hosts film festival', 'Tadawul closes higher on Aramco gains', 'Riyadh metro expands']);
  assert.deepEqual(engine.search({ category: 'economy' }).map(byTitle), ['Tadawul closes higher on Aramco gains']);
  assert.deepEqual(engine.search({ query: 'aramco tadawul' }).map(byTitle), ['Tadawul closes higher on Aramco gains']);
  assert.deepEqual(engine.search({ query: 'nothing here' }), []);
  engine.setArticles('saved', articles.slice(0, 1));
  assert.equal(engine.search({ set: 'saved' }).length, 1);
});

test('date helpers use Asia/Riyadh (UTC+3)', () => {
  assert.equal(toKSAISO('2026-12-09T21:30:00Z'), '2026-12-10T00:30:00+03:00');
  assert.equal(ksaDateKey('2026-12-09T21:30:00Z'), '2026-12-10');
  assert.equal(editionLabel('2026-12-09T03:00:00Z'), '2026-12-09-AM');
  assert.equal(editionLabel('2026-12-09T15:00:00Z'), '2026-12-09-PM');
  assert.match(formatKSA('2026-12-09T15:00:00Z', { withZone: true }), /6:00\s?PM AST$/);
  assert.equal(formatKSA('garbage'), '');
  assert.match(relativeTime('2026-12-09T11:00:00Z', { now: NOW }), /1 hour ago/);
});
