import { dateEnUS, dateJaJP, dateZhCN, enUS, jaJP, zhCN } from 'naive-ui';
import { computed, ref } from 'vue';
import { enUSMessages } from './en-US';
import { jaJPMessages } from './ja-JP';
import type { I18nMessages, UiLocale } from './types';
import { zhCNMessages } from './zh-CN';

export * from './types';

export const UI_LOCALES: readonly UiLocale[] = ['zh-CN', 'en-US', 'ja-JP'];

export const MESSAGES_BY_LOCALE: Readonly<Record<UiLocale, I18nMessages>> = {
  'zh-CN': zhCNMessages,
  'en-US': enUSMessages,
  'ja-JP': jaJPMessages,
};

const STORAGE_KEY = 'gt6tg.uiLocale';

function isUiLocale(value: string | null | undefined): value is UiLocale {
  return value === 'zh-CN' || value === 'en-US' || value === 'ja-JP';
}

function detectInitialUiLocale(): UiLocale {
  if (typeof window !== 'undefined') {
    const fromQuery = new URLSearchParams(window.location.search).get('uiLang');
    if (isUiLocale(fromQuery)) return fromQuery;
    try {
      const fromStorage = window.localStorage.getItem(STORAGE_KEY);
      if (isUiLocale(fromStorage)) return fromStorage;
    } catch {
      // Ignore storage access failures in restricted contexts.
    }
    const nav = window.navigator.language.toLowerCase();
    if (nav.startsWith('ja')) return 'ja-JP';
    if (nav.startsWith('en')) return 'en-US';
  }
  return 'zh-CN';
}

const currentUiLocale = ref<UiLocale>(detectInitialUiLocale());

function syncDocumentLang(locale: UiLocale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

syncDocumentLang(currentUiLocale.value);

export function formatTemplate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (raw, key: string) => {
    const value = params[key];
    return value === undefined ? raw : String(value);
  });
}

export function setUiLocale(locale: UiLocale): void {
  currentUiLocale.value = locale;
  syncDocumentLang(locale);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage errors.
    }
  }
}

export function useI18n() {
  const messages = computed(() => MESSAGES_BY_LOCALE[currentUiLocale.value]);

  const naiveLocale = computed(() => {
    if (currentUiLocale.value === 'en-US') return enUS;
    if (currentUiLocale.value === 'ja-JP') return jaJP;
    return zhCN;
  });

  const naiveDateLocale = computed(() => {
    if (currentUiLocale.value === 'en-US') return dateEnUS;
    if (currentUiLocale.value === 'ja-JP') return dateJaJP;
    return dateZhCN;
  });

  return {
    uiLocale: currentUiLocale,
    messages,
    naiveLocale,
    naiveDateLocale,
    setUiLocale,
    formatTemplate,
  };
}
