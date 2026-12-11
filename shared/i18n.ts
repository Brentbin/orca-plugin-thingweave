import type { Locale } from './catalog-types.ts'

export function chooseLocale(locale: string | undefined, preference: Locale | 'auto' = 'auto'): Locale {
  return preference === 'auto' ? locale?.toLowerCase().startsWith('zh') ? 'zh' : 'en' : preference
}

export const translation = (locale: Locale) => (en: string, zh: string) => locale === 'zh' ? zh : en
