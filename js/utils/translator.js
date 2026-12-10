// js/utils/translator.js
const translatorCache = new Map();

export function googleTranslateUrl(articleUrl, targetLang) {
  const tl = targetLang === 'ar' ? 'ar' : 'en';
  return `https://translate.google.com/translate?sl=auto&tl=${tl}&u=${encodeURIComponent(articleUrl)}`;
}

export async function translateInBrowser(text, { sourceLang, targetLang }) {
  if (!text || typeof self.Translator?.create !== 'function') return null;

  const src = sourceLang === 'ar' ? 'ar' : 'en';
  const dst = targetLang === 'ar' ? 'ar' : 'en';
  if (src === dst) return text;

  const key = `${src}->${dst}`;
  try {
    let instance = translatorCache.get(key);
    if (!instance) {
      const availability = await self.Translator.availability({
        sourceLanguage: src,
        targetLanguage: dst
      });
      if (availability === 'unavailable') return null;

      instance = await self.Translator.create({
        sourceLanguage: src,
        targetLanguage: dst
      });
      translatorCache.set(key, instance);
    }
    return await instance.translate(text);
  } catch {
    translatorCache.delete(key);
    return null;
  }
}
