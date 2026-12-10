import test from 'node:test';
import assert from 'node:assert/strict';
import { isSaudiRelevant, scoreArticle, categorize, dedupeArticles, VALID_CATEGORIES } from '../js/utils/saudi-filter.js';

const art = (title, summary = '', extra = {}) => ({ title, summary, tags: [], ...extra });

test('accepts headlines that name Saudi places, projects and institutions', () => {
  for (const title of [
    'Riyadh Metro opens new line to commuters',
    'Jeddah port expansion to double capacity',
    'NEOM unveils phase two of its coastal development',
    'Vision 2030 programme hits new milestone',
    'Aramco reports quarterly profit',
    'Tadawul index closes higher',
    'Hajj ministry announces permit rules',
    'Saudi cabinet approves new regulations'
  ]) {
    assert.equal(isSaudiRelevant(art(title)), true, title);
  }
});

test('accepts Arabic headlines', () => {
  assert.equal(isSaudiRelevant(art('مجلس الوزراء السعودي يقر نظاما جديدا')), true);
  assert.equal(isSaudiRelevant(art('إطلاق مشروع جديد في الرياض')), true);
  assert.equal(isSaudiRelevant(art('نيوم تعلن عن مرحلة جديدة')), true);
});

test('rejects stories with no Saudi connection', () => {
  for (const title of [
    'Wall Street ends mixed as tech earnings loom',
    'Paris fashion week opens with new collections',
    'European Union leaders meet in Brussels',
    'Local council approves new bus lanes in London'
  ]) {
    assert.equal(isSaudiRelevant(art(title)), false, title);
  }
});

test('does not match terms inside other words', () => {
  assert.equal(isSaudiRelevant(art('Taiwan chip supply chains under pressure')), false, 'tasi/ksa substrings');
  assert.equal(isSaudiRelevant(art('Pifagoras of Samos discussed in new lecture')), false, 'pif substring');
  assert.equal(isSaudiRelevant(art('Haile Selassie remembered')), false, 'hail substring');
  assert.equal(isSaudiRelevant(art('Abhay Deol joins new film')), false, 'abha substring');
});

test('a body-only mention needs a trusted Saudi-only outlet', () => {
  const a = art('Regional leaders meet to discuss energy markets', 'The delegation included officials from Riyadh.');
  assert.equal(isSaudiRelevant(a, { trusted: false }), false);
  assert.equal(isSaudiRelevant(a, { trusted: true }), true);
});

test('weak terms alone never qualify', () => {
  assert.equal(isSaudiRelevant(art('GCC and OPEC+ ministers discuss Red Sea shipping')), false);
  assert.equal(isSaudiRelevant(art('Gulf markets rise on oil price gains'), { trusted: true }), false);
});

test('scoreArticle reports matches and weights title hits above body hits', () => {
  const inTitle = scoreArticle(art('Aramco expands refining', ''));
  const inBody = scoreArticle(art('Company expands refining', 'Aramco said'));
  assert.ok(inTitle.score > inBody.score);
  assert.ok(inTitle.matches.includes('aramco'));
});

test('categorize assigns expected categories', () => {
  assert.equal(categorize(art('Al Hilal win Saudi Pro League football match')), 'sports');
  assert.equal(categorize(art('NEOM and Red Sea Global advance giga-projects')), 'vision-2030');
  assert.equal(categorize(art('Saudi startup raises funds for AI data center')), 'tech');
  assert.equal(categorize(art('Tadawul stocks rise as Aramco oil revenue grows')), 'economy');
  assert.equal(categorize(art('Riyadh Season festival opens museum exhibition')), 'culture');
  assert.equal(categorize(art('Cabinet approves new housing regulation')), 'national');
  for (const c of ['sports', 'vision-2030', 'tech', 'economy', 'culture']) assert.ok(VALID_CATEGORIES.includes(c));
});

test('dedupeArticles merges identical URLs and near-identical headlines across outlets', () => {
  const now = Date.now();
  const list = [
    { id: '1', title: 'Saudi Arabia launches new national tourism strategy for 2030', url: 'https://www.arabnews.com/node/1?utm_source=rss', ts: now, summary: 'short', source: { name: 'Arab News', priority: 1 } },
    { id: '2', title: 'Saudi Arabia launches new national tourism strategy for 2030', url: 'https://english.aawsat.com/x', ts: now - 3600e3, summary: 'a longer summary', source: { name: 'Asharq Al-Awsat', priority: 3 } },
    { id: '3', title: 'Saudi Arabia launches national tourism strategy 2030', url: 'https://saudigazette.com.sa/y', ts: now - 7200e3, summary: '', source: { name: 'Saudi Gazette', priority: 2 } },
    { id: '4', title: 'Totally different story about Jeddah port capacity growth', url: 'https://www.arabnews.com/node/9', ts: now - 10, summary: '', source: { name: 'Arab News', priority: 1 } },
    { id: '5', title: 'Saudi Arabia launches new national tourism strategy for 2030', url: 'https://arabnews.com/node/1', ts: now, summary: '', source: { name: 'Arab News', priority: 1 } }
  ];
  const out = dedupeArticles(list);
  assert.equal(out.length, 2);
  const tourism = out.find((a) => a.title.includes('tourism'));
  assert.equal(tourism.source.name, 'Arab News', 'highest-priority outlet wins');
  assert.deepEqual([...tourism.alsoBy].sort(), ['Asharq Al-Awsat', 'Saudi Gazette']);
  assert.equal(list.length, 5, 'input is not mutated');
  assert.ok(!('alsoBy' in list[0]));
});

test('dedupeArticles does not merge similar headlines far apart in time', () => {
  const now = Date.now();
  const mk = (id, ts) => ({ id, title: 'Saudi Pro League weekend fixtures and results round up', url: `https://x.com/${id}`, ts, source: { name: 'A', priority: 1 } });
  assert.equal(dedupeArticles([mk('a', now), mk('b', now - 30 * 86400e3)]).length, 2);
});

test('dedupeArticles output is newest first', () => {
  const now = Date.now();
  const out = dedupeArticles([
    { id: 'old', title: 'Alpha bravo charlie delta echo foxtrot', url: 'https://a.com/1', ts: now - 5000, source: { name: 'A', priority: 1 } },
    { id: 'new', title: 'Golf hotel india juliet kilo lima mike', url: 'https://a.com/2', ts: now, source: { name: 'A', priority: 1 } }
  ]);
  assert.deepEqual(out.map((a) => a.id), ['new', 'old']);
});
