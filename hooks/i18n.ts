// What people read: the pane, the status line, toasts, notifications and short
// command replies. The English text is the key, so a missing entry shows English.
// Text an agent reads (wake messages, warnings) stays English. One file per
// language in locales/, one for each VS Code language pack.

import { TEXTS as TR } from './locales/tr.ts'
import { TEXTS as DE } from './locales/de.ts'
import { TEXTS as FR } from './locales/fr.ts'
import { TEXTS as ES } from './locales/es.ts'
import { TEXTS as IT } from './locales/it.ts'
import { TEXTS as PT_BR } from './locales/pt-br.ts'
import { TEXTS as RU } from './locales/ru.ts'
import { TEXTS as ZH_CN } from './locales/zh-cn.ts'
import { TEXTS as ZH_TW } from './locales/zh-tw.ts'
import { TEXTS as JA } from './locales/ja.ts'
import { TEXTS as KO } from './locales/ko.ts'
import { TEXTS as PL } from './locales/pl.ts'
import { TEXTS as CS } from './locales/cs.ts'

export const LANGUAGES = ['en', 'tr', 'de', 'fr', 'es', 'it', 'pt-br', 'ru', 'zh-cn', 'zh-tw', 'ja', 'ko', 'pl', 'cs'] as const
export type Language = (typeof LANGUAGES)[number]

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  tr: 'Türkçe',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  'pt-br': 'Português (Brasil)',
  ru: 'Русский',
  'zh-cn': '简体中文',
  'zh-tw': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  pl: 'Polski',
  cs: 'Čeština',
}

export const LOCALES: Record<Exclude<Language, 'en'>, Readonly<Record<string, string>>> = {
  tr: TR,
  de: DE,
  fr: FR,
  es: ES,
  it: IT,
  'pt-br': PT_BR,
  ru: RU,
  'zh-cn': ZH_CN,
  'zh-tw': ZH_TW,
  ja: JA,
  ko: KO,
  pl: PL,
  cs: CS,
}

export const translate = (
  language: Language,
  text: string,
  values: Readonly<Record<string, string | number>> = {},
): string =>
  (language === 'en' ? text : (LOCALES[language][text] ?? text)).replace(/\{(\w+)\}/g, (whole, name: string) =>
    String(values[name] ?? whole),
  )

const TRADITIONAL = /^zh-(tw|hk|mo|hant)/

/** A locale such as `pt_BR.UTF-8` or `zh-hant` as one of LANGUAGES; English when there is none. */
export const toLanguage = (locale: string): Language => {
  const tag = locale.toLowerCase().replace(/_/g, '-').replace(/[.@].*$/, '')
  if (TRADITIONAL.test(tag)) return 'zh-tw'
  const primary = tag.split('-')[0]

  return LANGUAGES.find(l => l === tag) ?? LANGUAGES.find(l => l.split('-')[0] === primary) ?? 'en'
}

/** VS Code's display language where the session runs in it, else the system's locale. */
export const detectLanguage = (vscodeNls: string | undefined, locale: string | undefined): Language => {
  let shown = locale
  if (vscodeNls) {
    try {
      const nls = JSON.parse(vscodeNls) as { resolvedLanguage?: string; userLocale?: string }
      shown = nls.resolvedLanguage ?? nls.userLocale ?? locale
    } catch {
      // An unreadable value leaves the system locale.
    }
  }

  return toLanguage(shown ?? '')
}
