/**
 * Minimal i18n (English + Arabic). Elements opt in with:
 *   data-i18n="key"              -> textContent
 *   data-i18n-placeholder="key"  -> placeholder attribute
 * Arabic switches <html lang="ar-SA" dir="rtl">.
 */

import { prefs } from './storage.js';

const STRINGS = {
  en: {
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
    cat_sports: 'Sports'
  },
  ar: {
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
    cat_sports: 'الرياضة'
  }
};

let current = 'en';

export function getLang() {
  return current;
}

export function t(key, vars) {
  let s = STRINGS[current]?.[key] ?? STRINGS.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return s;
}

export function categoryLabel(category) {
  return t(`cat_${category}`);
}

/** Apply translations to the document (or a subtree). */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  });
}

/** Set language, persist it, update <html lang/dir> and re-translate static text. */
export function setLang(lang, { persist = true } = {}) {
  current = lang === 'ar' ? 'ar' : 'en';
  const html = document.documentElement;
  html.lang = current === 'ar' ? 'ar-SA' : 'en';
  html.dir = current === 'ar' ? 'rtl' : 'ltr';
  if (persist) prefs.set('lang', current);
  applyI18n();
  return current;
}

export function initLang(urlLang) {
  const saved = prefs.get('lang');
  const wanted = urlLang === 'ar' || urlLang === 'en' ? urlLang : saved;
  return setLang(wanted === 'ar' ? 'ar' : 'en', { persist: Boolean(urlLang) || Boolean(saved) });
}
