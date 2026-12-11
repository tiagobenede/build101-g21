"use client"

import { useRouter } from "next/navigation"
import { createContext, useCallback, useContext, useMemo } from "react"

import { DEFAULT_UI_LANG, makeT, parseUiLang, translate, UI_LANG_COOKIE, type T, type UiLang, type Vars } from "@/lib/i18n/shared"

const LangContext = createContext<UiLang>(DEFAULT_UI_LANG)

export function LangProvider({ lang, children }: { lang: UiLang; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>
}

export const useUiLang = () => useContext(LangContext)

export function useT(): T {
  const lang = useUiLang()
  return useMemo(() => makeT(lang), [lang])
}

/** Cambia el idioma: guarda la cookie (un año) y vuelve a pedir la pantalla al server. */
export function useSetUiLang() {
  const router = useRouter()
  return useCallback(
    (lang: UiLang) => {
      document.cookie = `${UI_LANG_COOKIE}=${lang}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
      router.refresh()
    },
    [router]
  )
}

/** Fuera de React (callbacks de hooks, avisos): traduce al idioma de la página (`<html lang>`). */
export const tNow = (es: string, vars?: Vars): string =>
  translate(parseUiLang(typeof document === "undefined" ? null : document.documentElement.lang), es, vars)
