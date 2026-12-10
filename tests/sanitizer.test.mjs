import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, decodeEntities, escapeHtml, safeUrl, canonicalUrl, normalizeText } from '../js/utils/sanitizer.js';

test('cleanText strips tags and scripts', () => {
  const dirty = '<p>Hello <b>Riyadh</b></p><script>alert(1)</script><style>p{}</style>';
  assert.equal(cleanText(dirty), 'Hello Riyadh');
});

test('cleanText removes tags that only appear after entity decoding', () => {
  assert.equal(cleanText('&lt;img src=x onerror=alert(1)&gt;Safe'), 'Safe');
  assert.equal(cleanText('&lt;script&gt;alert(1)&lt;/script&gt;Done'), 'Done');
  assert.ok(!/[<>]/.test(cleanText('a &lt; b &gt; c')));
});

test('cleanText decodes common entities and numeric references', () => {
  assert.equal(cleanText('Tom &amp; Jerry &#8211; &#x2014; &quot;ok&quot;'), 'Tom & Jerry – — "ok"');
  assert.equal(decodeEntities('&unknownentity;'), '&unknownentity;');
});

test('cleanText rejects invalid code points and strips control/bidi characters', () => {
  assert.equal(cleanText('a&#0;b'), 'a b');
  assert.equal(cleanText('a‮b‏c'), 'abc');
});

test('cleanText collapses whitespace and truncates on a word boundary', () => {
  assert.equal(cleanText('  a \n\t b   c  '), 'a b c');
  const out = cleanText('Saudi Arabia announces a new initiative for the digital economy', { maxLength: 30 });
  assert.ok(out.endsWith('…'));
  assert.ok(out.length <= 31);
  assert.ok(!out.includes('  '));
});

test('cleanText handles null and undefined', () => {
  assert.equal(cleanText(null), '');
  assert.equal(cleanText(undefined), '');
});

test('escapeHtml escapes the five special characters', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('safeUrl accepts only http(s) and strips credentials and tracking', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,<script>1</script>'), null);
  assert.equal(safeUrl('//evil'), null);
  assert.equal(safeUrl('ftp://example.com/file'), null);
  assert.equal(safeUrl('https://user:pw@www.arabnews.com/a?utm_source=x&id=7&fbclid=1'), 'https://www.arabnews.com/a?id=7');
  assert.equal(safeUrl('http://saudigazette.com.sa/x', { httpsOnly: true }), 'https://saudigazette.com.sa/x');
  assert.equal(safeUrl('/node/123', { base: 'https://www.arabnews.com/' }), 'https://www.arabnews.com/node/123');
  assert.equal(safeUrl(''), null);
  assert.equal(safeUrl(null), null);
  assert.equal(safeUrl('https://localhost/x'), null);
});

test('canonicalUrl ignores www, hash, trailing slash and tracking', () => {
  const a = canonicalUrl('https://www.arabnews.com/node/1/?utm_medium=rss#top');
  const b = canonicalUrl('https://arabnews.com/node/1');
  assert.equal(a, b);
  assert.notEqual(canonicalUrl('https://arabnews.com/node/2'), b);
  assert.equal(canonicalUrl('not a url'), null);
});

test('normalizeText folds Arabic variants and digits', () => {
  assert.equal(normalizeText('أحمد'), normalizeText('احمد'));
  // taa marbuta is folded to haa, Arabic-Indic digits become ASCII
  assert.equal(normalizeText('رؤية ٢٠٣٠'), 'رؤيه 2030');
  assert.equal(normalizeText('Vision  2030'), 'vision 2030');
  assert.equal(normalizeText('مُحَمَّد'), normalizeText('محمد'));
});
