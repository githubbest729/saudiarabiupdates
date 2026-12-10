/**
 * Saudi Arabia relevance filter, categoriser and de-duplicator.
 *
 * Shared by the browser (inside the Web Worker), the daily Node fetch script and
 * the serverless proxy, so all three apply identical rules.
 *
 * Relevance model
 *   - Each distinct "strong" Saudi term (country, cities, giga-projects, institutions,
 *     Aramco/Tadawul, Hajj/Umrah...) scores 3 if found in the title, 2 if only in the
 *     summary/tags.
 *   - Trusted Saudi-only outlets add +1.
 *   - An article is relevant when it has at least one strong term AND score >= 3.
 *   Net effect: a Saudi term in the headline always passes; a single passing mention in
 *   the body passes only when the outlet itself is a trusted Saudi source.
 */

import { normalizeText, canonicalUrl } from './sanitizer.js';

export const VALID_CATEGORIES = ['national', 'vision-2030', 'economy', 'tech', 'culture', 'sports'];

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Compile terms into boundary-aware regexes that work for Latin and Arabic text. */
function compile(terms) {
  return terms.map((term) => {
    const n = normalizeText(term);
    const arabic = /[؀-ۿ]/.test(n);
    const re = arabic
      ? new RegExp(`(^|[^\\u0600-\\u06FF])[\\u0648\\u0628\\u0644\\u0643\\u0641]?${escapeRegExp(n)}(?=$|[^\\u0600-\\u06FF])`)
      : new RegExp(`(^|[^a-z0-9])${escapeRegExp(n)}(?=$|[^a-z0-9])`);
    return { term, re };
  });
}

export const STRONG_TERMS = [
  // Country & people
  'saudi', 'saudis', 'ksa', 'king salman', 'crown prince mohammed bin salman', 'custodian of the two holy mosques',
  // Cities & regions
  'riyadh', 'jeddah', 'jiddah', 'makkah', 'mecca', 'madinah', 'medina', 'dammam', 'khobar', 'dhahran', 'jubail',
  'yanbu', 'tabuk', 'abha', 'taif', 'hail', 'jazan', 'najran', 'al-ula', 'alula', 'al ula', 'qassim', 'asir', 'eastern province',
  // Vision 2030 & giga-projects
  'vision 2030', 'neom', 'oxagon', 'trojena', 'sindalah', 'amaala', 'red sea global', 'qiddiya', 'diriyah',
  'roshn', 'expo 2030', 'king salman park', 'new murabba', 'public investment fund', 'pif',
  // Institutions & companies
  'aramco', 'tadawul', 'tasi', 'sabic', "ma'aden", 'mawani', 'sdaia', 'kafd', 'riyadh air', 'saudia',
  // Religion & pilgrimage
  'hajj', 'umrah', 'haramain', 'two holy mosques', 'masjid al-haram', 'prophet\'s mosque',
  // Arabic
  'السعودية', 'السعودي', 'المملكة العربية السعودية',
  'الرياض', 'جدة', 'مكة', 'المدينة المنورة', 'الدمام',
  'نيوم', 'رؤية 2030', 'أرامكو', 'صندوق الاستثمارات العامة',
  'وكالة الأنباء السعودية', 'الحج', 'العمرة', 'سوق الأسهم السعودي'
];

export const WEAK_TERMS = [
  'gulf', 'gcc', 'opec', 'opec+', 'red sea', 'holy mosque', 'al hilal', 'al nassr', 'al ittihad', 'al ahli',
  'الخليج', 'أوبك', 'الهلال', 'النصر'
];

const CATEGORY_TERMS = {
  sports: [
    'football', 'soccer', 'pro league', 'al hilal', 'al nassr', 'al ittihad', 'al ahli', 'fifa', 'world cup', 'afc',
    'formula 1', 'formula one', 'grand prix', 'tennis', 'golf', 'boxing', 'olympic', 'olympics', 'athlete', 'athletes',
    'tournament', 'esports', 'e-sports', 'sports', 'marathon', 'basketball', 'cricket', 'padel', 'ufc', 'wrestling',
    'الدوري', 'كرة القدم', 'الهلال', 'النصر', 'رياضة', 'كأس العالم'
  ],
  'vision-2030': [
    'vision 2030', 'neom', 'the line', 'red sea global', 'qiddiya', 'diriyah', 'expo 2030', 'public investment fund', 'pif',
    'giga-project', 'giga project', 'giga projects', 'gigaproject', 'amaala', 'trojena', 'sindalah', 'oxagon',
    'king salman park', 'riyadh metro', 'roshn', 'new murabba', 'mukaab', 'saudization', 'localization',
    'رؤية 2030', 'نيوم', 'القدية', 'الدرعية', 'صندوق الاستثمارات العامة', 'روشن'
  ],
  tech: [
    'ai', 'artificial intelligence', 'technology', 'tech', 'digital', 'cyber', 'cybersecurity', 'startup', 'startups',
    'data center', 'data centre', 'sdaia', 'semiconductor', '5g', 'cloud', 'robot', 'robotics', 'software', 'fintech',
    'blockchain', 'drone', 'drones', 'satellite', 'space', 'quantum',
    'الذكاء الاصطناعي', 'التقنية', 'تقنية', 'رقمي', 'الأمن السيبراني', 'الفضاء'
  ],
  economy: [
    'economy', 'economic', 'gdp', 'tadawul', 'tasi', 'stock', 'stocks', 'market', 'markets', 'investment', 'invest',
    'investors', 'inflation', 'budget', 'aramco', 'oil', 'crude', 'opec', 'bank', 'banking', 'trade', 'business',
    'riyal', 'ipo', 'revenue', 'profit', 'earnings', 'fiscal', 'sukuk', 'bond', 'exports', 'imports', 'central bank',
    'الاقتصاد', 'تداول', 'الأسهم', 'سوق', 'استثمار', 'ميزانية', 'أرامكو', 'النفط', 'بنك', 'ريال', 'تجارة'
  ],
  culture: [
    'culture', 'cultural', 'heritage', 'art', 'arts', 'museum', 'festival', 'film', 'cinema', 'music', 'concert',
    'riyadh season', 'tourism', 'tourist', 'tourists', 'unesco', 'literature', 'book fair', 'exhibition', 'cuisine',
    'fashion', 'theatre', 'theater', 'biennale',
    'ثقافة', 'تراث', 'متحف', 'مهرجان', 'فن', 'سياحة', 'موسم الرياض', 'معرض'
  ]
};

const CATEGORY_PRIORITY = ['sports', 'vision-2030', 'tech', 'economy', 'culture'];

const STRONG = compile(STRONG_TERMS);
const WEAK = compile(WEAK_TERMS);
const CATEGORY_RE = Object.fromEntries(Object.entries(CATEGORY_TERMS).map(([k, v]) => [k, compile(v)]));

function fieldsOf(article) {
  return {
    title: normalizeText(article?.title),
    body: normalizeText(`${article?.summary || ''} ${(article?.tags || []).join(' ')}`)
  };
}

/**
 * Score an article for Saudi relevance.
 * @param {{title?:string, summary?:string, tags?:string[]}} article
 * @param {{trusted?:boolean}} [options] trusted = verified Saudi-only outlet
 * @returns {{relevant:boolean, score:number, matches:string[]}}
 */
export function scoreArticle(article, { trusted = false } = {}) {
  const { title, body } = fieldsOf(article);
  const matches = [];
  let score = 0;
  for (const { term, re } of STRONG) {
    if (re.test(title)) {
      score += 3;
      matches.push(term);
    } else if (re.test(body)) {
      score += 2;
      matches.push(term);
    }
  }
  const strongCount = matches.length;
  let weak = 0;
  const all = `${title} ${body}`;
  for (const { term, re } of WEAK) {
    if (re.test(all)) {
      weak += 1;
      matches.push(term);
    }
  }
  score += Math.min(weak, 2);
  if (trusted) score += 1;
  return { relevant: strongCount > 0 && score >= 3, score, matches };
}

export function isSaudiRelevant(article, options) {
  return scoreArticle(article, options).relevant;
}

/** Assign one of VALID_CATEGORIES; defaults to "national". */
export function categorize(article) {
  const { title, body } = fieldsOf(article);
  let best = 'national';
  let bestScore = 0;
  for (const cat of CATEGORY_PRIORITY) {
    let s = 0;
    for (const { re } of CATEGORY_RE[cat]) {
      if (re.test(title)) s += 2;
      else if (re.test(body)) s += 1;
    }
    if (s > bestScore) {
      best = cat;
      bestScore = s;
    }
  }
  return best;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'its', 'are', 'was', 'were', 'has', 'have', 'had',
  'after', 'over', 'new', 'says', 'said', 'will', 'into', 'than', 'amid', 'about', 'their', 'his', 'her'
]);

export function titleTokens(title) {
  return normalizeText(title)
    .split(/[^a-z0-9؀-ۿ]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function rank(a, b) {
  const pa = a.source?.priority ?? 99;
  const pb = b.source?.priority ?? 99;
  if (pa !== pb) return pa - pb;
  const la = (a.summary || '').length;
  const lb = (b.summary || '').length;
  if (la !== lb) return lb - la;
  return (a.ts ?? 0) - (b.ts ?? 0);
}

/**
 * Remove duplicate stories across outlets.
 * Duplicates = same canonical URL, or near-identical headlines (Jaccard >= threshold,
 * both with >= 4 meaningful words) published within `windowHours` of each other.
 * The best-ranked copy is kept and the other outlets are recorded in `alsoBy`.
 * Input objects are not mutated. Result is sorted newest first.
 */
export function dedupeArticles(list, { threshold = 0.6, windowHours = 72 } = {}) {
  const windowMs = windowHours * 3600 * 1000;
  const sorted = [...list].sort(rank);
  const kept = [];
  const byUrl = new Map();

  for (const article of sorted) {
    const urlKey = canonicalUrl(article.url);
    let match = urlKey ? byUrl.get(urlKey) : undefined;
    const tokens = new Set(titleTokens(article.title));

    if (!match && tokens.size >= 4) {
      match = kept.find((k) =>
        k.tokens.size >= 4 &&
        Math.abs((k.article.ts ?? 0) - (article.ts ?? 0)) <= windowMs &&
        jaccard(k.tokens, tokens) >= threshold
      );
    }

    if (match) {
      const name = article.source?.name;
      if (name && name !== match.article.source?.name && !match.article.alsoBy.includes(name)) {
        match.article.alsoBy.push(name);
      }
      continue;
    }

    const entry = { article: { ...article, alsoBy: [...(article.alsoBy || [])] }, tokens };
    kept.push(entry);
    if (urlKey) byUrl.set(urlKey, entry);
  }

  return kept.map((k) => k.article).sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
}
