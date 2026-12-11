"use client"

import "@/lib/genui/no-devtools"

import { Renderer } from "@openuidev/react-lang"
import { CodeIcon, FlameIcon, MessageSquareTextIcon } from "lucide-react"
import { Fragment, useMemo, useState } from "react"

import { useT, useUiLang } from "@/components/i18n/lang-provider"
import type { GenUiScreen } from "@/hooks/use-genui"
import { chatbotVersion, readingCost } from "@/lib/genui/chatbot"
import type { GenUiData } from "@/lib/genui/types"
import { cn } from "@/lib/utils"

import { GenUiEnvProvider, genUiLibrary, type GenUiEnv } from "./genui-library"

interface GenUiPanelProps {
  screen: GenUiScreen
  ask: GenUiEnv["ask"]
  addToPlan: GenUiEnv["addToPlan"]
  followUp: GenUiEnv["followUp"]
  setItemStatus?: GenUiEnv["setItemStatus"]
}

/** Pantalla generada por el modelo (OpenUI), dibujada con nuestros componentes mientras llega. */
export function GenUiPanel({ screen, ask, addToPlan, followUp, setItemStatus }: GenUiPanelProps) {
  const t = useT()
  const [chatbot, setChatbot] = useState(false)
  const env = useMemo<GenUiEnv | null>(
    () => (screen.data ? { data: screen.data, ask, addToPlan, followUp, setItemStatus } : null),
    [screen.data, ask, addToPlan, followUp, setItemStatus]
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
      {chatbot ? (
        <ChatbotWall source={screen.response} data={env.data} />
      ) : (
        <GenUiEnvProvider value={env}>
          <Renderer response={screen.response} library={genUiLibrary} isStreaming={screen.streaming} />
        </GenUiEnvProvider>
      )}
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        {!screen.streaming && (
          <button
            type="button"
            aria-pressed={chatbot}
            onClick={() => setChatbot((c) => !c)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 rounded-full px-1 text-[11px] font-medium transition-colors",
              chatbot ? "text-[#C93400]" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <FlameIcon className="size-3" />
            {chatbot ? t("Volver a la pantalla") : t("Lo que diría un chatbot")}
          </button>
        )}
        <LangSource source={screen.response} streaming={screen.streaming} />
      </div>
    </div>
  )
}

/** **negrita** del texto del chatbot, sin parsear markdown entero. */
function Bold({ text }: { text: string }) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>))
}

/** La misma respuesta como la daría un chat: un globo lleno de texto y nada para tocar. */
function ChatbotWall({ source, data }: { source: string; data: GenUiData }) {
  const t = useT()
  const lang = useUiLang()
  const text = useMemo(() => chatbotVersion(source, data, lang), [source, data, lang])
  const { words, seconds } = readingCost(text)
  return (
    <div className="animate-in fade-in flex flex-col gap-2 duration-300" aria-label={t("Lo que diría un chatbot")}>
      <div className="text-muted-foreground flex items-center gap-1.5 px-1 text-[12px] font-medium">
        <MessageSquareTextIcon className="size-3.5" />
        {t("Un chatbot cualquiera")}
      </div>
      <div className="bg-card border-border max-h-[52vh] overflow-y-auto rounded-[18px] rounded-tl-md border px-3.5 py-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap">
        <Bold text={text} />
      </div>
      <p className="bg-[#FF9500]/10 rounded-xl px-3 py-2 text-[13px] leading-snug text-pretty">
        {t("{words} palabras, ~{seconds} s de lectura y ningún botón. Polo: una pantalla y un toque.", { words, seconds })}
      </p>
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
