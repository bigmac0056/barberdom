import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { kz } from './kz'
import { ru, type DictKey } from './ru'

export type Lang = 'ru' | 'kz'

const dictionaries: Record<Lang, Record<DictKey, string>> = { ru, kz }
const STORAGE_KEY = 'bd.lang'

function initialLang(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'ru' || saved === 'kz') return saved
  return navigator.language.toLowerCase().startsWith('kk') ? 'kz' : 'ru'
}

type I18nValue = {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: DictKey) => string
  /** Выбрать поле по языку: pick(service, 'name') → service.name_ru | service.name_kz */
  pick: <T extends Record<string, unknown>>(obj: T, field: string) => string
}

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)

  useEffect(() => {
    document.documentElement.lang = lang === 'kz' ? 'kk' : 'ru'
  }, [lang])

  const setLang = useCallback((next: Lang) => {
    localStorage.setItem(STORAGE_KEY, next)
    setLangState(next)
  }, [])

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      t: (key) => dictionaries[lang][key] ?? ru[key],
      pick: (obj, field) => String(obj[`${field}_${lang}`] || obj[`${field}_ru`] || ''),
    }),
    [lang, setLang],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>')
  return ctx
}
