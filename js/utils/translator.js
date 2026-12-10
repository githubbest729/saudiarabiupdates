// js/utils/translator.js
const translatorCache = new Map();
const pendingTranslators = new Map();

function normalizeLangCode(lang, fallback = 'en') {
  if (typeof lang !== 'string') return fallback;
  const code = lang.trim().toLowerCase().split('-')[0];
  return code === 'ar' || code === 'en' ? code : fallback;
}

export function googleTranslateUrl(articleUrl, targetLang) {
  if (typeof articleUrl !== 'string' || !articleUrl.trim()) return null;
  try {
    const parsed = new URL(articleUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const tl = normalizeLangCode(targetLang, 'ar');
    return `https://translate.google.com/translate?sl=auto&tl=${tl}&u=${encodeURIComponent(parsed.href)}`;
  } catch {
    return null;
  }
}

async function getTranslator(src, dst) {
  const key = `${src}->${dst}`;
  if (translatorCache.has(key)) return translatorCache.get(key);
  if (pendingTranslators.has(key)) return pendingTranslators.get(key);

  const promise = (async () => {
    const Translator = self.Translator;
    if (!Translator || typeof Translator.create !== 'function') return null;

    if (typeof Translator.availability === 'function') {
      const availability = await Translator.availability({
        sourceLanguage: src,
        targetLanguage: dst
      });
      // Only use immediately ready local models so mobile/unprovisioned browsers fall back cleanly.
      if (availability !== 'available') return null;
    }

    const instance = await Translator.create({
      sourceLanguage: src,
      targetLanguage: dst
    });
    translatorCache.set(key, instance);
    return instance;
  })();

  pendingTranslators.set(key, promise);
  try {
    return await promise;
  } catch {
    translatorCache.delete(key);
    return null;
  } finally {
    pendingTranslators.delete(key);
  }
}

export async function translateInBrowser(text, { sourceLang, targetLang } = {}) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const src = normalizeLangCode(sourceLang, 'en');
  const dst = normalizeLangCode(targetLang, 'ar');
  if (src === dst) return trimmed;

  const instance = await getTranslator(src, dst);
  if (!instance || typeof instance.translate !== 'function') return null;

  try {
    const output = await instance.translate(trimmed);
    return typeof output === 'string' && output.trim() ? output.trim() : null;
  } catch {
    translatorCache.delete(`${src}->${dst}`);
    return null;
  }
}
