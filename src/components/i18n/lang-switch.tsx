"use client"

import { UI_LANGS, type UiLang } from "@/lib/i18n/shared"
import { cn } from "@/lib/utils"

import { useSetUiLang, useUiLang } from "./lang-provider"

const LABELS: Record<UiLang, string> = { en: "EN", es: "ES" }

/** EN | ES: cambia el idioma de la app, de la voz de Polo y de las pantallas. */
export function LangSwitch({ className }: { className?: string }) {
  const lang = useUiLang()
  const setLang = useSetUiLang()
  return (
    <div role="group" aria-label="Language" className={cn("bg-muted inline-flex rounded-full p-0.5 text-[12px] font-semibold", className)}>
      {UI_LANGS.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => lang !== l && setLang(l)}
          className={cn(
            "cursor-pointer rounded-full px-2.5 py-1 transition-colors",
            lang === l ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {LABELS[l]}
        </button>
      ))}
    </div>
  )
}
