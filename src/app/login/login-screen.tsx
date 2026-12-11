"use client"

import { useT } from "@/components/i18n/lang-provider"
import { LangSwitch } from "@/components/i18n/lang-switch"
import { AppIcon } from "@/components/rumbo/app-icon"
import type { DemoAccount } from "@/lib/demo-accounts"

import { AccountPicker } from "./account-picker"

export function LoginScreen({ accounts }: { accounts: readonly DemoAccount[] }) {
  const t = useT()
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <LangSwitch className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4" />
      <div className="animate-in fade-in slide-in-from-bottom-2 flex w-full max-w-sm flex-col items-center duration-500">
        <AppIcon />
        <h1 className="mt-5 text-3xl font-semibold tracking-tight">Polo</h1>
        <p className="text-muted-foreground mt-1.5 text-center text-[15px] text-balance">
          {t("Tu guía de viaje por voz. Le hablás y cada respuesta es una pantalla, no un chat.")}
        </p>
        <AccountPicker accounts={accounts} />
      </div>
    </main>
  )
}
