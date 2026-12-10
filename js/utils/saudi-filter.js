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

export const VALID_CATEGORIES = Object.freeze([
  'national',
  'vision-2030',
  'economy',
  'tech',
  'culture',
  'sports'
]);

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Compile terms into boundary-aware regexes that work for Latin and Arabic text. */
function compile(terms) {
  const compiled = [];
  for (const term of terms) {
    const n = normalizeText(term);
    if (!n) continue;

    // Match both straight and typographic apostrophes in RSS headlines (e.g. Ma’aden, Prophet’s Mosque).
    const pattern = escapeRegExp(n).replace(/'/g, "['\\u2019]");
    const isArabic = ARABIC_CHAR_RE.test(n);

    let re;
    if (isArabic) {
      // Handle common Arabic prefixes (و/ف + ب/ل/ك) and the ل + ال -> لل contraction (e.g. للسعودية، للرياض).
      const body =
        n.length > 3 && n.startsWith('\u0627\u0644')
          ? `(?:[\\u0648\\u0641]?[\\u0628\\u0643]?${pattern}|[\\u0648\\u0641]?\\u0644\\u0644${escapeRegExp(n.slice(2))})`
          : `[\\u0648\\u0641]?[\\u0628\\u0644\\u0643]?${pattern}`;
      re = new RegExp(`(^|[^a-z0-9\\u0600-\\u06FF])${body}(?=$|[^a-z0-9\\u0600-\\u06FF])`);
    } else {
      re = new RegExp(`(^|[^a-z0-9])${pattern}(?=$|[^a-z0-9])`);
    }

    compiled.push({ term, re });
  }
  return compiled;
}

export const STRONG_TERMS = Object.freeze([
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
  'hajj', 'umrah', 'haramain', 'two holy mosques', 'masjid al-haram', "prophet's mosque",
  // Arabic
  'السعودية', 'السعودي', 'السعوديون', 'المملكة العربية السعودية', 'خادم الحرمين', 'ولي العهد',
  'الرياض', 'جدة', 'مكة', 'المدينة المنورة', 'المدينة', 'الدمام', 'الخبر', 'الظهران', 'الجبيل',
  'ينبع', 'تبوك', 'أبها', 'الطائف', 'حائل', 'جازان', 'نجران', 'العلا', 'القصيم', 'عسير', 'المنطقة الشرقية',
  'نيوم', 'رؤية 2030', 'القدية', 'الدرعية', 'أرامكو', 'تداول', 'تاسي', 'سابك', 'معادن',
  'صندوق الاستثمارات العامة', 'وكالة الأنباء السعودية', 'واس', 'سبق', 'عكاظ', 'الاقتصادية',
  'الحج', 'العمرة', 'الحرمين', 'المسجد الحرام', 'المسجد النبوي', 'سوق الأسهم السعودي'
]);

export const WEAK_TERMS = Object.freeze([
  'gulf', 'gcc', 'opec', 'opec+', 'red sea', 'holy mosque', 'al hilal', 'al nassr', 'al ittihad', 'al ahli',
  'الخليج', 'أوبك', 'الهلال', 'النصر', 'الاتحاد', 'الأهلي'
]);

const CATEGORY_TERMS = {
  sports: [
    'football', 'soccer', 'pro league', 'al hilal', 'al nassr', 'al ittihad', 'al ahli', 'fifa', 'world cup', 'afc',
    'formula 1', 'formula one', 'grand prix', 'tennis', 'golf', 'boxing', 'olympic', 'olympics', 'athlete', 'athletes',
    'tournament', 'esports', 'e-sports', 'sports', 'marathon', 'basketball', 'cricket', 'padel', 'ufc', 'wrestling',
    'الدوري', 'كرة القدم', 'الهلال', 'النصر', 'الاتحاد', 'الأهلي', 'رياضة', 'الرياضية', 'كأس العالم', 'بطولة'
  ],
  'vision-2030': [
    'vision 2030', 'neom', 'the line', 'red sea global', 'qiddiya', 'diriyah', 'expo 2030', 'public investment fund', 'pif',
    'giga-project', 'giga project', 'giga projects', 'gigaproject', 'amaala', 'trojena', 'sindalah', 'oxagon',
    'king salman park', 'riyadh metro', 'roshn', 'new murabba', 'mukaab', 'saudization', 'localization',
    'رؤية 2030', 'نيوم', 'القدية', 'الدرعية', 'صندوق الاستثمارات العامة', 'روشن', 'مترو الرياض', 'توطين'
  ],
  tech: [
    'ai', 'artificial intelligence', 'technology', 'tech', 'digital', 'cyber', 'cybersecurity', 'startup', 'startups',
    'data center', 'data centre', 'sdaia', 'semiconductor', '5g', 'cloud', 'robot', 'robotics', 'software', 'fintech',
    'blockchain', 'drone', 'drones', 'satellite', 'space', 'quantum',
    'الذكاء الاصطناعي', 'التقنية', 'تقنية', 'رقمي', 'الرقمية', 'الأمن السيبراني', 'الفضاء', 'ابتكار', 'بيانات'
  ],
  economy: [
    'economy', 'economic', 'gdp', 'tadawul', 'tasi', 'stock', 'stocks', 'market', 'markets', 'investment', 'invest',
    'investors', 'inflation', 'budget', 'aramco', 'oil', 'crude', 'opec', 'bank', 'banking', 'trade', 'business',
    'riyal', 'ipo', 'revenue', 'profit', 'earnings', 'fiscal', 'sukuk', 'bond', 'exports', 'imports', 'central bank',
    'الاقتصاد', 'الاقتصادي', 'تداول', 'الأسهم', 'سوق', 'استثمار', 'الاستثمار', 'ميزانية', 'أرامكو', 'النفط', 'بنك', 'ريال', 'تجارة'
  ],
  culture: [
    'culture', 'cultural', 'heritage', 'art', 'arts', 'museum', 'festival', 'film', 'cinema', 'music', 'concert',
    'riyadh season', 'tourism', 'tourist', 'tourists', 'unesco', 'literature', 'book fair', 'exhibition', 'cuisine',
    'fashion', 'theatre', 'theater', 'biennale',
    'ثقافة', 'الثقافة', 'تراث', 'التراث', 'متحف', 'مهرجان', 'فن', 'الفنون', 'سياحة', 'السياحة', 'موسم الرياض', 'معرض'
  ]
};

const CATEGORY_PRIORITY = ['sports', 'vision-2030', 'tech', 'economy', 'culture'];

const STRONG = compile(STRONG_TERMS);
const WEAK = compile(WEAK_TERMS);
const CATEGORY_RE = Object.fromEntries(
  Object.entries(CATEGORY_TERMS).map(([k, v]) => [k, compile(v)])
);

function fieldsOf(article) {
  if (!article || typeof article !== 'object') {
    return { title: '', body: '' };
  }
  const tags = Array.isArray(article.tags) ? article.tags.join(' ') : '';
  const summary = typeof article.summary === 'string' ? article.summary : '';
  return {
    title: normalizeText(article.title),
    body: normalizeText(`${summary} ${tags}`)
  };
}

/**
 * Score an article for Saudi relevance.
 * @param {{title?:string, summary?:string, tags?:string[]}} article
 * @param {{trusted?:boolean}} [options] trusted = verified Saudi-only outlet
 * @returns {{relevant:boolean, score:number, matches:string[]}}
 */
export function scoreArticle(article, options) {
  const trusted = Boolean(options && typeof options === 'object' && options.trusted);
  const { title, body } = fieldsOf(article);
  const matches = [];
  let score = 0;

  for (const { term, re } of STRONG) {
    if (title && re.test(title)) {
      score += 3;
      matches.push(term);
    } else if (body && re.test(body)) {
      score += 2;
      matches.push(term);
    }
  }

  const strongCount = matches.length;
  let weak = 0;
  const all = title && body ? `${title} ${body}` : (title || body);
  if (all) {
    for (const { term, re } of WEAK) {
      if (re.test(all)) {
        weak += 1;
        matches.push(term);
      }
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
      if (title && re.test(title)) s += 2;
      else if (body && re.test(body)) s += 1;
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
  const normalized = normalizeText(title);
  if (!normalized) return [];
  return normalized
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

export function jaccard(a, b) {
  const setA = a instanceof Set ? a : new Set(Array.isArray(a) ? a : []);
  const setB = b instanceof Set ? b : new Set(Array.isArray(b) ? b : []);
  if (!setA.size || !setB.size) return 0;

  const [small, large] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  let inter = 0;
  for (const x of small) {
    if (large.has(x)) inter += 1;
  }
  return inter / (setA.size + setB.size - inter);
}

function priorityOf(article) {
  const p = article?.source?.priority;
  return typeof p === 'number' && Number.isFinite(p) ? p : 99;
}

function tsOf(article) {
  if (typeof article?.ts === 'number' && Number.isFinite(article.ts)) return article.ts;
  if (typeof article?.publishedAt === 'string') {
    const parsed = Date.parse(article.publishedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function summaryLengthOf(article) {
  return typeof article?.summary === 'string' ? article.summary.length : 0;
}

function rank(a, b) {
  const pa = priorityOf(a);
  const pb = priorityOf(b);
  if (pa !== pb) return pa - pb;
  const la = summaryLengthOf(a);
  const lb = summaryLengthOf(b);
  if (la !== lb) return lb - la;
  return tsOf(b) - tsOf(a);
}

function addAlsoBy(target, candidate) {
  if (typeof candidate !== 'string') return;
  const name = candidate.trim();
  if (!name) return;

  const key = normalizeText(name) || name.toLowerCase();
  const primaryName = typeof target.source?.name === 'string' ? target.source.name.trim() : '';
  const primaryKey = primaryName ? normalizeText(primaryName) || primaryName.toLowerCase() : '';
  if (key === primaryKey) return;

  const exists = target.alsoBy.some((existing) => (normalizeText(existing) || existing.toLowerCase()) === key);
  if (!exists) target.alsoBy.push(name);
}

/**
 * Remove duplicate stories across outlets.
 * Duplicates = same canonical URL, or near-identical headlines (Jaccard >= threshold,
 * both with >= 4 meaningful words) published within `windowHours` of each other.
 * The best-ranked copy is kept and the other outlets are recorded in `alsoBy`.
 * Input objects are not mutated. Result is sorted newest first.
 */
export function dedupeArticles(list, options) {
  if (!Array.isArray(list) || !list.length) return [];

  const rawThreshold = options && typeof options === 'object' ? options.threshold : 0.6;
  const rawWindowHours = options && typeof options === 'object' ? options.windowHours : 72;
  const threshold = Number.isFinite(rawThreshold) ? Math.min(1, Math.max(0, rawThreshold)) : 0.6;
  const windowHours = Number.isFinite(rawWindowHours) && rawWindowHours >= 0 ? rawWindowHours : 72;
  const windowMs = windowHours * 3_600_000;

  const valid = list.filter((item) => item && typeof item === 'object');
  const sorted = [...valid].sort(rank);
  const kept = [];
  const byUrl = new Map();

  for (const article of sorted) {
    const urlKey = canonicalUrl(article.url);
    let match = urlKey ? byUrl.get(urlKey) : undefined;
    const tokens = new Set(titleTokens(article.title));
    const ts = tsOf(article);

    if (!match && tokens.size >= 4) {
      match = kept.find(
        (k) =>
          k.tokens.size >= 4 &&
          Math.abs(k.ts - ts) <= windowMs &&
          jaccard(k.tokens, tokens) >= threshold
      );
    }

    if (match) {
      addAlsoBy(match.article, article.source?.name);
      if (Array.isArray(article.alsoBy)) {
        for (const extra of article.alsoBy) addAlsoBy(match.article, extra);
      }
      if (urlKey && !byUrl.has(urlKey)) byUrl.set(urlKey, match);
      continue;
    }

    const cloned = { ...article, alsoBy: [] };
    if (Array.isArray(article.alsoBy)) {
      for (const extra of article.alsoBy) addAlsoBy(cloned, extra);
    }

    const entry = { article: cloned, tokens, ts };
    kept.push(entry);
    if (urlKey) byUrl.set(urlKey, entry);
  }

  return kept.map((k) => k.article).sort((a, b) => tsOf(b) - tsOf(a));
}
