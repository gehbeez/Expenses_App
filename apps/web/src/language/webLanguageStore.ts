import { parseLanguage, type Language, type LanguagePreferenceStore } from '@expense-planner/ui';

// Web language preference (ADR-013). localStorage holds only this display setting, never
// financial data; it moves into SettingsRepository with EP-008/EP-024. Storage can be
// blocked (private windows, site settings), so every access is guarded.
export const LANGUAGE_STORAGE_KEY = 'ep.language';

export const webLanguageStore: LanguagePreferenceStore = {
  load() {
    try {
      return Promise.resolve(parseLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)));
    } catch {
      return Promise.resolve(null);
    }
  },
  save(language: Language) {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Not persisted; the choice still applies to this page.
    }
    return Promise.resolve();
  },
};

/**
 * Runs before first paint (ADR-013) so a saved Arabic choice opens right-to-left without a
 * flash of the LTR layout. Kept tiny and dependency-free because it is inlined in <head>.
 */
export const PRELOAD_DIRECTION_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(
  LANGUAGE_STORAGE_KEY,
)})==='ar'){var h=document.documentElement;h.lang='ar';h.dir='rtl';}}catch(e){}`;
