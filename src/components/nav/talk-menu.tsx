"use client"

import { ChevronRightIcon, LanguagesIcon, MapIcon, MenuIcon, UserIcon, UsersIcon, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { useT } from "@/components/i18n/lang-provider"
import { LangSwitch } from "@/components/i18n/lang-switch"
import { ResetDemoButton } from "@/components/profile/reset-demo-button"
import { Button } from "@/components/ui/button"

const LINKS: { href: string; label: string; icon: LucideIcon; tint: string }[] = [
  { href: "/trip", label: "Tu viaje", icon: UsersIcon, tint: "#30B0C7" },
  { href: "/profile", label: "Lo que Polo sabe de vos", icon: UserIcon, tint: "#5E5CE6" },
  { href: "/map", label: "Mapa y controles de la demo", icon: MapIcon, tint: "#34C759" },
]

/**
 * Lo poco que no es charla: idioma, el viaje, el perfil y la demo. Polo es la app (la voz
 * entra, las pantallas salen); esto queda en un menú chico arriba a la izquierda.
 */
export function TalkMenu({ buttonClassName }: { buttonClassName?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("pointerdown", onDown)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <Button
        variant="ghost"
        size="icon"
        className={buttonClassName}
        aria-label={t("Menú")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <MenuIcon className="size-5" />
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={t("Menú")}
          className="bg-card animate-in fade-in zoom-in-95 slide-in-from-top-1 absolute top-12 left-0 z-50 w-72 origin-top-left overflow-hidden rounded-[20px] shadow-[0_12px_40px_rgba(0,0,0,0.18)] duration-150"
        >
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="flex size-9 items-center justify-center rounded-[10px] bg-[#0071E3] text-white">
              <LanguagesIcon className="size-[18px]" />
            </span>
            <span className="flex-1 text-[15px]">{t("Idioma")}</span>
            <LangSwitch />
          </div>
          {LINKS.map(({ href, label, icon: Icon, tint }) => (
            <Link
              key={href}
              href={href}
              role="menuitem"
              className="border-border hover:bg-muted/60 flex items-center gap-3 border-t px-4 py-3 text-[15px] transition-colors"
            >
              <span className="flex size-9 items-center justify-center rounded-[10px] text-white" style={{ background: tint }}>
                <Icon className="size-[18px]" />
              </span>
              <span className="flex-1">{t(label)}</span>
              <ChevronRightIcon className="text-muted-foreground/60 size-4" />
            </Link>
          ))}
          <div className="border-border border-t">
            <ResetDemoButton />
          </div>
        </div>
      )}
    </div>
  )
}
