import { NextResponse } from "next/server"

import { getTravelerContext } from "@/lib/data/session"
import type { GenUiMenu } from "@/lib/genui/types"
import { getUiLang } from "@/lib/i18n/server"
import { latLngSchema } from "@/lib/location/schema"
import { readMenu } from "@/lib/menu/read"
import { allowRequest } from "@/lib/realtime/rate-limit"

const MAX_PHOTO_BYTES = 4 * 1024 * 1024
const MIME_TYPES = ["image/jpeg", "image/png"] as const
const MAX_PER_MINUTE = 6

type MenuResponse = { success: true; data: GenUiMenu } | { success: false; error: string }

const fail = (status: number, error: string) => NextResponse.json<MenuResponse>({ success: false, error }, { status })

/**
 * Lector de cartas: foto de la carta (multipart, campo `photo`, y la ubicación en vivo) →
 * platos traducidos y cuáles le convienen al viajero. Route handler (no server action)
 * porque tarda varios segundos.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null)
  const photo = form?.get("photo")
  if (!(photo instanceof File)) return fail(400, "Falta la foto.")
  const mime = MIME_TYPES.find((t) => t === photo.type)
  if (!mime) return fail(415, "La foto tiene que ser JPEG o PNG.")
  if (photo.size === 0 || photo.size > MAX_PHOTO_BYTES) return fail(413, "La foto es muy grande (máximo 4 MB).")

  const location = latLngSchema.safeParse({ lat: Number(form?.get("lat")), lng: Number(form?.get("lng")) })
  const [ctx, lang] = await Promise.all([getTravelerContext({ location: location.success ? location.data : null }), getUiLang()])
  if (!allowRequest(`menu:${ctx.userId}`, MAX_PER_MINUTE)) return fail(429, "Demasiados pedidos seguidos.")

  try {
    const result = await readMenu({ bytes: new Uint8Array(await photo.arrayBuffer()), mime }, ctx, lang)
    if (!result.ok) return fail(422, result.reason === "not_menu" ? "Eso no parece una carta. Sacale una foto a la carta, de frente." : "No pude leer los platos. Probá con más luz y más cerca.")
    return NextResponse.json<MenuResponse>({ success: true, data: result.menu })
  } catch (err) {
    console.error("[menu] read failed", err instanceof Error ? err.message : err)
    return fail(502, "No pude leer la carta. Probá de nuevo.")
  }
}
