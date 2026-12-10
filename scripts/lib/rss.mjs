/**
 * Dependency-free RSS 2.0 / RSS 1.0 (RDF) / Atom parser.
 * Tolerant by design: real-world feeds contain CDATA, stray entities and invalid XML.
 * It extracts plain strings only; callers must sanitise them (cleanText / safeUrl).
 */

function unwrap(value) {
  if (value == null) return '';
  const cdata = value.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return (cdata ? cdata[1] : value).trim();
}

function tag(block, name) {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i');
  const m = block.match(re);
  return m ? unwrap(m[1]) : '';
}

function attr(openTag, name) {
  const m = openTag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[2] ?? m[3] ?? '') : '';
}

function allTags(block, name) {
  const re = new RegExp(`<${name}\\b[^>]*?(?:/>|>)`, 'gi');
  return block.match(re) || [];
}

function firstImageInHtml(html) {
  const m = String(html || '').match(/<img\b[^>]*?\bsrc\s*=\s*("([^"]+)"|'([^']+)')/i);
  return m ? (m[2] ?? m[3]) : '';
}

function pickImage(block, rawHtml) {
  for (const t of allTags(block, 'media:content')) {
    const type = attr(t, 'type');
    const medium = attr(t, 'medium');
    if (medium === 'image' || type.startsWith('image/') || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(attr(t, 'url'))) {
      const url = attr(t, 'url');
      if (url) return url;
    }
  }
  for (const t of allTags(block, 'media:thumbnail')) {
    const url = attr(t, 'url');
    if (url) return url;
  }
  for (const t of allTags(block, 'enclosure')) {
    if (attr(t, 'type').startsWith('image/') && attr(t, 'url')) return attr(t, 'url');
  }
  return firstImageInHtml(rawHtml);
}

function atomLink(block) {
  const links = allTags(block, 'link');
  const alt = links.find((l) => !/rel\s*=/.test(l) || /rel\s*=\s*["']alternate["']/i.test(l));
  return alt ? attr(alt, 'href') : '';
}

/**
 * @param {string} xml
 * @returns {{feedTitle:string, items:Array<{title:string, link:string, summary:string, published:string, image:string, categories:string[], guid:string}>}}
 */
export function parseFeed(xml) {
  const text = String(xml || '').replace(/^﻿/, '');
  const isAtom = /<feed\b[^>]*>/i.test(text) && !/<rss\b/i.test(text);
  const itemRe = isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi;
  const head = text.slice(0, text.search(isAtom ? /<entry\b/i : /<item\b/i) >>> 0 || 4000);
  const feedTitle = tag(head, 'title');
  const items = [];

  for (const block of text.match(itemRe) || []) {
    const rawHtml = tag(block, 'content:encoded') || tag(block, 'content') || tag(block, 'description') || tag(block, 'summary');
    const link = isAtom ? atomLink(block) : tag(block, 'link') || tag(block, 'guid');
    const categories = (block.match(/<(?:category|dc:subject)\b[^>]*>[\s\S]*?<\/(?:category|dc:subject)>/gi) || [])
      .map((c) => unwrap(c.replace(/<[^>]+>/g, (t) => (/^<\/?(category|dc:subject)\b/i.test(t) ? '' : t))))
      .filter(Boolean);
    const atomCats = isAtom ? allTags(block, 'category').map((c) => attr(c, 'term')).filter(Boolean) : [];

    items.push({
      title: tag(block, 'title'),
      link: link.trim(),
      summary: tag(block, 'description') || tag(block, 'summary') || rawHtml,
      published: tag(block, 'pubDate') || tag(block, 'published') || tag(block, 'updated') || tag(block, 'dc:date'),
      image: pickImage(block, rawHtml),
      categories: [...categories, ...atomCats],
      guid: tag(block, 'guid') || tag(block, 'id')
    });
  }
  return { feedTitle, items };
}
