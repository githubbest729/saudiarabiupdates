/**
 * Date helpers pinned to Saudi Arabia time (Asia/Riyadh, UTC+3, no daylight saving).
 */

export const KSA_TZ = 'Asia/Riyadh';
const KSA_OFFSET_MS = 3 * 60 * 60 * 1000;

const formatterCache = new Map();

function formatter(locale, options) {
  const key = locale + JSON.stringify(options);
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { ...options, timeZone: KSA_TZ });
    formatterCache.set(key, f);
  }
  return f;
}

/** Gregorian calendar for Arabic so dates match the rest of the UI. */
export function localeFor(lang = 'en') {
  return lang === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-US';
}

/** Parse ISO-8601 / RFC-822 / epoch input. Returns a Date or null. */
export function parseDate(input) {
  if (input == null || input === '') return null;
  const d = input instanceof Date ? new Date(input.getTime()) : new Date(typeof input === 'number' ? input : String(input).trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Format a moment in Riyadh time, e.g. "Dec 9, 2026, 8:19 PM AST". */
export function formatKSA(input, { lang = 'en', withZone = false, dateOnly = false } = {}) {
  const d = parseDate(input);
  if (!d) return '';
  const options = dateOnly ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' };
  let text = formatter(localeFor(lang), options).format(d);
  if (withZone) text += lang === 'ar' ? ' (بتوقيت الرياض)' : ' AST';
  return text;
}

/** Header clock text, e.g. "Wed, Dec 9, 8:19 PM AST". */
export function ksaClock(input = new Date(), lang = 'en') {
  const d = parseDate(input);
  if (!d) return '';
  const text = formatter(localeFor(lang), {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }).format(d);
  return lang === 'ar' ? `${text} (الرياض)` : `${text} AST`;
}

/** Relative time ("5 minutes ago") that falls back to a KSA date after a week. */
export function relativeTime(input, { now = Date.now(), lang = 'en' } = {}) {
  const d = parseDate(input);
  if (!d) return '';
  const seconds = Math.round((d.getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  const rtf = new Intl.RelativeTimeFormat(localeFor(lang), { numeric: 'auto' });
  if (abs < 45) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86400) return rtf.format(Math.round(seconds / 86400), 'day');
  return formatKSA(d, { lang, dateOnly: true });
}

/** ISO-8601 timestamp with the +03:00 offset, e.g. 2026-12-09T20:19:00+03:00. */
export function toKSAISO(input = new Date()) {
  const d = parseDate(input);
  if (!d) return '';
  return new Date(d.getTime() + KSA_OFFSET_MS).toISOString().slice(0, 19) + '+03:00';
}

/** YYYY-MM-DD in Riyadh time. */
export function ksaDateKey(input = new Date()) {
  return toKSAISO(input).slice(0, 10);
}

/** Hour of day (0-23) in Riyadh time. */
export function ksaHour(input = new Date()) {
  return Number(toKSAISO(input).slice(11, 13));
}

/** Edition label used in the daily file: 2026-12-09-AM or 2026-12-09-PM. */
export function editionLabel(input = new Date()) {
  return `${ksaDateKey(input)}-${ksaHour(input) < 12 ? 'AM' : 'PM'}`;
}
