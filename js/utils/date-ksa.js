/**
 * Date helpers pinned to Saudi Arabia time (Asia/Riyadh, UTC+3, no daylight saving).
 */

export const KSA_TZ = 'Asia/Riyadh';
const KSA_OFFSET_MS = 3 * 60 * 60 * 1000;

const formatterCache = new Map();
const rtfCache = new Map();

function isArabic(lang) {
  return typeof lang === 'string' && lang.trim().toLowerCase().startsWith('ar');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatter(locale, options) {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { ...options, timeZone: KSA_TZ });
    formatterCache.set(key, f);
  }
  return f;
}

function getRelativeFormatter(locale) {
  if (typeof Intl === 'undefined' || typeof Intl.RelativeTimeFormat !== 'function') {
    return null;
  }
  let rtf = rtfCache.get(locale);
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    rtfCache.set(locale, rtf);
  }
  return rtf;
}

function formatRelative(value, unit, lang) {
  const safeValue = value === 0 ? 0 : value; // normalize -0
  const rtf = getRelativeFormatter(localeFor(lang));
  if (rtf) {
    try {
      return rtf.format(safeValue, unit);
    } catch {
      /* fall through to plain fallback */
    }
  }

  const ar = isArabic(lang);
  if (safeValue === 0) return ar ? 'الآن' : 'now';
  const count = Math.abs(safeValue);
  if (ar) {
    const units = { second: 'ث', minute: 'د', hour: 'س', day: 'ي' };
    return safeValue < 0 ? `منذ ${count} ${units[unit]}` : `خلال ${count} ${units[unit]}`;
  }
  const label = count === 1 ? unit : `${unit}s`;
  return safeValue < 0 ? `${count} ${label} ago` : `in ${count} ${label}`;
}

/** Gregorian calendar for Arabic so dates match the rest of the UI. */
export function localeFor(lang = 'en') {
  return isArabic(lang) ? 'ar-SA-u-ca-gregory' : 'en-US';
}

/** Parse ISO-8601 / RFC-822 / epoch input. Returns a Date or null. */
export function parseDate(input) {
  if (input == null || input === '') return null;

  let d;
  if (input instanceof Date) {
    const ms = input.getTime();
    if (!Number.isFinite(ms)) return null;
    d = new Date(ms);
  } else if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    d = new Date(input);
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;
    d = new Date(trimmed);
  } else {
    return null;
  }

  return Number.isNaN(d.getTime()) ? null : d;
}

/** Format a moment in Riyadh time, e.g. "Dec 9, 2026, 8:19 PM AST". */
export function formatKSA(input, { lang = 'en', withZone = false, dateOnly = false } = {}) {
  const d = parseDate(input);
  if (!d) return '';

  const options = dateOnly ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' };
  let text = '';
  try {
    text = formatter(localeFor(lang), options).format(d);
  } catch {
    const iso = toKSAISO(d);
    if (!iso) return '';
    text = dateOnly ? iso.slice(0, 10) : iso.slice(0, 16).replace('T', ' ');
  }

  if (withZone) text += isArabic(lang) ? ' (بتوقيت الرياض)' : ' AST';
  return text;
}

/** Header clock text, e.g. "Wed, Dec 9, 8:19 PM AST". */
export function ksaClock(input = new Date(), lang = 'en') {
  const d = parseDate(input);
  if (!d) return '';

  let text = '';
  try {
    text = formatter(localeFor(lang), {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(d);
  } catch {
    const iso = toKSAISO(d);
    if (!iso) return '';
    text = iso.slice(0, 16).replace('T', ' ');
  }

  return isArabic(lang) ? `${text} (الرياض)` : `${text} AST`;
}

/** Relative time ("5 minutes ago") that falls back to a KSA date after a week. */
export function relativeTime(input, { now = Date.now(), lang = 'en' } = {}) {
  const d = parseDate(input);
  if (!d) return '';

  const nowMs = parseDate(now)?.getTime() ?? Date.now();
  const seconds = Math.round((d.getTime() - nowMs) / 1000);
  if (!Number.isFinite(seconds)) return formatKSA(d, { lang, dateOnly: true });

  if (Math.abs(seconds) < 45) return formatRelative(0, 'second', lang);

  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return formatRelative(minutes, 'minute', lang);

  const hours = Math.round(seconds / 3600);
  if (Math.abs(hours) < 24) return formatRelative(hours, 'hour', lang);

  const days = Math.round(seconds / 86400);
  if (Math.abs(days) < 7) return formatRelative(days, 'day', lang);

  return formatKSA(d, { lang, dateOnly: true });
}

/** ISO-8601 timestamp with the +03:00 offset, e.g. 2026-12-09T20:19:00+03:00. */
export function toKSAISO(input = new Date()) {
  const d = parseDate(input);
  if (!d) return '';

  const shifted = new Date(d.getTime() + KSA_OFFSET_MS);
  if (Number.isNaN(shifted.getTime())) return '';

  const year = shifted.getUTCFullYear();
  if (year < 0 || year > 9999) return '';

  return (
    `${String(year).padStart(4, '0')}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}` +
    `T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}+03:00`
  );
}

/** YYYY-MM-DD in Riyadh time. */
export function ksaDateKey(input = new Date()) {
  const iso = toKSAISO(input);
  return iso ? iso.slice(0, 10) : '';
}

/** Hour of day (0-23) in Riyadh time, or NaN if invalid. */
export function ksaHour(input = new Date()) {
  const iso = toKSAISO(input);
  return iso ? Number(iso.slice(11, 13)) : NaN;
}

/** Edition label used in the daily file: 2026-12-09-AM or 2026-12-09-PM. */
export function editionLabel(input = new Date()) {
  const dateKey = ksaDateKey(input);
  const hour = ksaHour(input);
  if (!dateKey || !Number.isFinite(hour)) return '';
  return `${dateKey}-${hour < 12 ? 'AM' : 'PM'}`;
}
