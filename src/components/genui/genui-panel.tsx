"use client"

import "@/lib/genui/no-devtools"

import { Renderer } from "@openuidev/react-lang"
import { CodeIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { useT } from "@/components/i18n/lang-provider"
import type { GenUiScreen } from "@/hooks/use-genui"
import { cn } from "@/lib/utils"

import { GenUiEnvProvider, genUiLibrary, type GenUiEnv } from "./genui-library"

interface GenUiPanelProps {
  screen: GenUiScreen
  ask: GenUiEnv["ask"]
  addToPlan: GenUiEnv["addToPlan"]
  followUp: GenUiEnv["followUp"]
}

/** Pantalla generada por el modelo (OpenUI), dibujada con nuestros componentes mientras llega. */
export function GenUiPanel({ screen, ask, addToPlan, followUp }: GenUiPanelProps) {
  const t = useT()
  const env = useMemo<GenUiEnv | null>(
    () => (screen.data ? { data: screen.data, ask, addToPlan, followUp } : null),
    [screen.data, ask, addToPlan, followUp]
  )

  if (!env || !screen.response) {
    return (
      <div className="flex flex-col gap-2.5" aria-busy="true" aria-label={t("Armando la pantalla")}>
        <div className="bg-card h-6 w-3/4 animate-pulse rounded-full" />
        <div className="bg-card h-40 animate-pulse rounded-[22px]" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <GenUiEnvProvider value={env}>
        <Renderer response={screen.response} library={genUiLibrary} isStreaming={screen.streaming} />
      </GenUiEnvProvider>
      <LangSource source={screen.response} streaming={screen.streaming} />
    </div>
  )
}

/** El OpenUI Lang que escribió el modelo para esta pantalla, tal como llega: para ver cómo se arma. */
function LangSource({ source, streaming }: { source: string; streaming: boolean }) {
  const [open, setOpen] = useState(false)
  const t = useT()
  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 rounded-full px-1 text-[11px] font-medium transition-colors"
      >
        <CodeIcon className="size-3" />
        {open ? t("Ocultar OpenUI Lang") : t("Ver OpenUI Lang")}
      </button>
      {open && (
        <pre
          aria-label={t("OpenUI Lang de esta pantalla")}
          className="bg-foreground/[0.04] border-border w-full overflow-x-auto rounded-xl border px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre"
        >
          {source.trim()}
          <span className={cn("bg-brand ml-0.5 inline-block h-3 w-1.5 align-middle", streaming ? "animate-pulse" : "hidden")} />
        </pre>
      )}
    </div>
  )
}
