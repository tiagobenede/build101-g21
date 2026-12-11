/**
 * Idioma de la interfaz (y de lo que dicen Polo y las pantallas): inglés o castellano.
 * El texto en castellano queda en el código como clave; `EN` tiene su traducción. Lo que
 * falte en `EN` se muestra en castellano, así nada queda vacío.
 */
import { EN } from "./en"

export const UI_LANGS = ["en", "es"] as const
export type UiLang = (typeof UI_LANGS)[number]
export const UI_LANG_COOKIE = "polo-lang"
export const DEFAULT_UI_LANG: UiLang = "en"

export const parseUiLang = (value: string | null | undefined): UiLang => (value === "es" || value === "en" ? value : DEFAULT_UI_LANG)

export type Vars = Record<string, string | number>
export type T = (es: string, vars?: Vars) => string

/** "{name} quedó en tu plan" + { name: "Louvre" } → "Louvre quedó en tu plan". */
export function interpolate(text: string, vars?: Vars): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match))
}

export function translate(lang: UiLang, es: string, vars?: Vars): string {
  return interpolate(lang === "en" ? (EN[es] ?? es) : es, vars)
}

export const makeT = (lang: UiLang): T => (es, vars) => translate(lang, es, vars)

/** Locale para Intl (horas, fechas). */
export const intlLocale = (lang: UiLang) => (lang === "en" ? "en-US" : "es")
