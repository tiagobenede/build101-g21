"use client"

import { useCallback, useRef, useState } from "react"
import { toast } from "sonner"

import { tNow } from "@/components/i18n/lang-provider"
import type { LatLng } from "@/lib/geo"
import type { GenUiMenu } from "@/lib/genui/types"

type ApiResponse<T> = { success: true; data: T } | { success: false; error: string }

/**
 * Lector de cartas: foto → `/api/menu` → los platos traducidos y lo que le conviene.
 * La pantalla (Menu) y la voz los reciben por `onMenu`.
 */
export function useMenuReader(
  getLocation: () => LatLng | null,
  onMenu: (menu: GenUiMenu) => void,
  { onStart, onFail }: { onStart?: () => void; onFail?: (reason: string) => void } = {}
) {
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const read = useCallback(
    async (photo: Blob) => {
      if (busyRef.current) return
      busyRef.current = true
      setBusy(true)
      const toastId = toast.loading(tNow("Leyendo la carta…"))
      onStart?.()
      const location = getLocation()
      try {
        const form = new FormData()
        form.append("photo", photo, "menu.jpg")
        if (location) {
          form.append("lat", String(location.lat))
          form.append("lng", String(location.lng))
        }
        const res = await fetch("/api/menu", { method: "POST", body: form })
        const body = (await res.json().catch(() => null)) as ApiResponse<GenUiMenu> | null
        if (!body?.success) throw new Error(body && !body.success ? body.error : "No pude leer la carta. Probá de nuevo.")
        toast.dismiss(toastId)
        onMenu(body.data)
      } catch (err) {
        const message = err instanceof Error ? err.message : "No pude leer la carta. Probá de nuevo."
        toast.error(tNow(message), { id: toastId })
        onFail?.(message)
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [getLocation, onMenu, onStart, onFail]
  )

  return { read, busy }
}
