"use client"

import { MicIcon } from "lucide-react"
import Link from "next/link"

import { useT } from "@/components/i18n/lang-provider"

/** Abajo de las pantallas secundarias: volver a hablar con Polo, que es la app. */
export function BackToPolo() {
  const t = useT()
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[max(1rem,env(safe-area-inset-bottom))]">
      <Link
        href="/talk"
        className="bg-foreground text-background pointer-events-auto inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-semibold shadow-lg transition-transform active:scale-95"
      >
        <MicIcon className="size-4" />
        {t("Volver a Polo")}
      </Link>
    </div>
  )
}
