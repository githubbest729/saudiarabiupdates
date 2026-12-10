/**
 * Minimal i18n (English + Arabic). Elements opt in with:
 *   data-i18n="key"              -> textContent
 *   data-i18n-placeholder="key"  -> placeholder attribute
 *   data-i18n-aria-label="key"   -> aria-label attribute
 *   data-i18n-title="key"        -> title attribute
 * Arabic switches <html lang="ar-SA" dir="rtl">.
 */

import { prefs } from './storage.js';

const STRINGS = Object.freeze({
  en: Object.freeze({
    offline: 'You are offline. Showing saved headlines.',
    tagline: 'Verified KSA news, twice daily',
    loading: 'Loading latest edition...',
    installTitle: 'Install Saudi Daily Brief',
    installBody: 'Get one-tap access and read saved headlines offline.',
    install: 'Install',
    installIOS: 'On iPhone/iPad: tap Share, then "Add to Home Screen".',
    searchPlaceholder: 'Search Saudi headlines...',
    pull: 'Pull to refresh',
    pullRelease: 'Release to refresh',
    refreshing: 'Refreshing...',
    emptyTitle: 'No stories match',
    emptyBody: 'Try another category or search term.',
    sourcesLabel: 'Sources:',
    disclaimer: 'Saudi Daily Brief links to original publishers and does not republish full articles. All rights remain with the respective outlets.',
    updateReady: 'A new version is available.',
    reload: 'Reload',
    save: 'Save',
    saved: 'Saved',
    share: 'Share',
    shareTitle: 'Share story',
    copyLink: 'Copy link',
    close: 'Close',
    readAt: 'Read at {source}',
    verified: 'Verified source',
    alsoBy: 'Also reported by {names}',
    results: '{n} stories',
    resultsOne: '1 story',
    updatedAt: 'Updated {when}',
    stale: 'Edition may be out of date',
    refreshed: 'Headlines updated',
    refreshFailed: 'Could not refresh. Showing the last saved edition.',
    offlineRefresh: 'No connection. Showing the saved edition.',
    savedEmpty: 'No saved articles yet. Tap the bookmark on any story.',
    copied: 'Link copied',
    sampleData: 'Sample data (run the daily fetch to replace)',
    loadError: 'Could not load the news. Check your connection and try again.',
    savedView: 'Showing saved articles',
    showSaved: 'Show saved articles',
    showFeed: 'Back to latest headlines',
    switchToArabic: 'Switch language to Arabic',
    switchToEnglish: 'Switch language to English',
    cat_all: 'All',
    cat_national: 'National',
    'cat_vision-2030': 'Vision 2030',
    cat_economy: 'Economy / Business',
    cat_tech: 'Tech',
    cat_culture: 'Culture',
    cat_sports: 'Sports',
    langAll: 'All',
    translate: 'Translate',
    translating: 'Translating...',
    showOriginal: 'Show original'
  }),
  ar: Object.freeze({
    offline: 'أنت غير متصل بالإنترنت. تُعرض العناوين المحفوظة.',
    tagline: 'أخبار سعودية موثوقة، مرتين يوميًا',
    loading: 'جارٍ تحميل آخر إصدار...',
    installTitle: 'ثبّت موجز السعودية اليومي',
    installBody: 'وصول بنقرة واحدة وقراءة العناوين المحفوظة دون اتصال.',
    install: 'تثبيت',
    installIOS: 'على آيفون/آيباد: اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية».',
    searchPlaceholder: 'ابحث في الأخبار السعودية...',
    pull: 'اسحب للتحديث',
    pullRelease: 'أفلت للتحديث',
    refreshing: 'جارٍ التحديث...',
    emptyTitle: 'لا توجد أخبار مطابقة',
    emptyBody: 'جرّب فئة أو كلمة بحث أخرى.',
    sourcesLabel: 'المصادر:',
    disclaimer: 'يرتبط موجز السعودية اليومي بالناشرين الأصليين ولا يعيد نشر المقالات كاملة. جميع الحقوق محفوظة للمؤسسات الإعلامية المعنية.',
    updateReady: 'يتوفر إصدار جديد.',
    reload: 'إعادة التحميل',
    save: 'حفظ',
    saved: 'محفوظ',
    share: 'مشاركة',
    shareTitle: 'مشاركة الخبر',
    copyLink: 'نسخ الرابط',
    close: 'إغلاق',
    readAt: 'اقرأ في {source}',
    verified: 'مصدر موثّق',
    alsoBy: 'ورد أيضًا في {names}',
    results: '{n} خبر',
    resultsOne: 'خبر واحد',
    updatedAt: 'آخر تحديث {when}',
    stale: 'قد تكون النسخة قديمة',
    refreshed: 'تم تحديث العناوين',
    refreshFailed: 'تعذّر التحديث. تُعرض آخر نسخة محفوظة.',
    offlineRefresh: 'لا يوجد اتصال. تُعرض النسخة المحفوظة.',
    savedEmpty: 'لا توجد مقالات محفوظة بعد. اضغط على العلامة في أي خبر.',
    copied: 'تم نسخ الرابط',
    sampleData: 'بيانات تجريبية (شغّل الجلب اليومي لاستبدالها)',
    loadError: 'تعذّر تحميل الأخبار. تحقق من الاتصال وحاول مجددًا.',
    savedView: 'عرض المقالات المحفوظة',
    showSaved: 'عرض المقالات المحفوظة',
    showFeed: 'العودة إلى آخر العناوين',
    switchToArabic: 'التبديل إلى العربية',
    switchToEnglish: 'التبديل إلى الإنجليزية',
    cat_all: 'الكل',
    cat_national: 'محلي',
    'cat_vision-2030': 'رؤية 2030',
    cat_economy: 'الاقتصاد والأعمال',
    cat_tech: 'التقنية',
    cat_culture: 'الثقافة',
    cat_sports: 'الرياضة',
    langAll: 'الكل',
    translate: 'ترجمة',
    translating: 'جارٍ الترجمة...',
    showOriginal: 'عرض الأصل'
  })
});

let current = 'en';

function hasOwn(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function parseLang(value) {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'ar' || lower.startsWith('ar-')) return 'ar';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  return null;
}

function readSavedLang() {
  try {
    return parseLang(prefs.get('lang'));
  } catch {
    return null;
  }
}

function saveLang(lang) {
  try {
    prefs.set('lang', lang);
  } catch {
    /* ignore storage failures in restricted browsing modes */
  }
}

export function getLang() {
  return current;
}

export function t(key, vars) {
  if (typeof key !== 'string' || !key) return '';
  const dict = STRINGS[current] || STRINGS.en;
  let text = hasOwn(dict, key)
    ? dict[key]
    : (hasOwn(STRINGS.en, key) ? STRINGS.en[key] : key);

  if (vars && typeof vars === 'object') {
    text = text.replace(/\{(\w+)\}/g, (match, name) => {
      if (!hasOwn(vars, name) || vars[name] == null) return match;
      return String(vars[name]);
    });
  }
  return text;
}

export function categoryLabel(category) {
  if (typeof category !== 'string') return '';
  const trimmed = category.trim();
  if (!trimmed) return '';
  const key = `cat_${trimmed}`;
  const dict = STRINGS[current] || STRINGS.en;
  if (hasOwn(dict, key) || hasOwn(STRINGS.en, key)) {
    return t(key);
  }
  return trimmed;
}

/** Apply translations to the document (or a subtree). */
export function applyI18n(root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof root.querySelectorAll !== 'function') return;

  const applyText = (el) => {
    const key = el.dataset?.i18n;
    if (key) el.textContent = t(key);
  };
  const applyPlaceholder = (el) => {
    const key = el.dataset?.i18nPlaceholder;
    if (key) el.setAttribute('placeholder', t(key));
  };
  const applyAriaLabel = (el) => {
    const key = el.dataset?.i18nAriaLabel;
    if (key) el.setAttribute('aria-label', t(key));
  };
  const applyTitle = (el) => {
    const key = el.dataset?.i18nTitle;
    if (key) el.setAttribute('title', t(key));
  };

  if (typeof Element !== 'undefined' && root instanceof Element) {
    applyText(root);
    applyPlaceholder(root);
    applyAriaLabel(root);
    applyTitle(root);
  }

  root.querySelectorAll('[data-i18n]').forEach(applyText);
  root.querySelectorAll('[data-i18n-placeholder]').forEach(applyPlaceholder);
  root.querySelectorAll('[data-i18n-aria-label]').forEach(applyAriaLabel);
  root.querySelectorAll('[data-i18n-title]').forEach(applyTitle);
}

/** Set language, persist it, update <html lang/dir> and re-translate static text. */
export function setLang(lang, { persist = true } = {}) {
  current = parseLang(lang) || 'en';
  if (typeof document !== 'undefined' && document.documentElement) {
    const html = document.documentElement;
    html.lang = current === 'ar' ? 'ar-SA' : 'en';
    html.dir = current === 'ar' ? 'rtl' : 'ltr';
  }
  if (persist) saveLang(current);
  applyI18n();
  return current;
}

export function initLang(urlLang) {
  const fromUrl = parseLang(urlLang);
  const saved = readSavedLang();
  const wanted = fromUrl || saved || 'en';
  return setLang(wanted, { persist: Boolean(fromUrl) });
}
