import "server-only"

import { z } from "zod"

import type { TravelerContext } from "@/lib/data/session"
import { MENU_TAGS, type GenUiMenu } from "@/lib/genui/types"
import type { UiLang } from "@/lib/i18n/shared"
import { callStructured } from "@/lib/llm/structured"

/**
 * Lector de cartas: una foto de la carta de un restaurante → los platos traducidos, con
 * precio y etiquetas, cuáles le convienen al viajero (y cuáles chocan con su dieta) y la
 * frase para pedir cada uno en el idioma del lugar. Lo dibuja el componente Menu.
 */

const MENU_MODEL = process.env.MENU_MODEL ?? process.env.VISION_MODEL ?? "gpt-5.6-luna"
const MAX_DISHES = 14
const TIMEOUT_MS = 25_000

const dishSchema = z.object({
  original: z.string().min(1).max(160),
  translation: z.string().min(1).max(160),
  description: z.string().max(200).nullable(),
  price: z.string().max(30).nullable(),
  tags: z.array(z.enum(MENU_TAGS)).max(6),
  fit: z.enum(["good", "avoid"]).nullable(),
  why: z.string().max(140).nullable(),
  order: z.string().min(1).max(200),
})
const answerSchema = z.object({
  is_menu: z.boolean(),
  restaurant: z.string().max(120).nullable(),
  lang: z.string().max(20),
  dishes: z.array(dishSchema).max(40),
})

const nullable = (type: string, description: string) => ({ type: [type, "null"], description })

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_menu", "restaurant", "lang", "dishes"],
  properties: {
    is_menu: { type: "boolean", description: "true si la foto es una carta, un menú o una pizarra de platos." },
    restaurant: nullable("string", "El nombre del lugar si figura en la carta."),
    lang: { type: "string", description: "Idioma de la carta en BCP 47 (ej. 'fr-FR', 'it-IT', 'en-US')." },
    dishes: {
      type: "array",
      description: `Los platos legibles, en el orden de la carta (máx. ${MAX_DISHES}).`,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["original", "translation", "description", "price", "tags", "fit", "why", "order"],
        properties: {
          original: { type: "string", description: "El nombre tal cual está escrito en la carta." },
          translation: { type: "string", description: "El nombre traducido al idioma del viajero (natural, no literal)." },
          description: nullable("string", "Qué es, en una línea corta (ingredientes o preparación). null si el nombre ya lo dice."),
          price: nullable("string", "El precio como figura, con moneda (ej. '12 €'). null si no se ve."),
          tags: { type: "array", items: { type: "string", enum: MENU_TAGS }, description: "Solo lo que sabés con certeza por el plato." },
          fit: { type: ["string", "null"], enum: ["good", "avoid", null], description: "good: de los 2 o 3 que más le recomendás a este viajero. avoid: choca con su dieta o con lo que evita. null: el resto." },
          why: nullable("string", "Por qué good o avoid, en pocas palabras y en el idioma del viajero (ej. 'Clásico de acá y es vegetariano', 'Tiene panceta'). null si fit es null."),
          order: { type: "string", description: "Cómo pedirlo, en el idioma de la carta, cortés y corto (ej. 'Je voudrais la soupe à l'oignon, s'il vous plaît.')." },
        },
      },
    },
  },
}

function travelerLine(ctx: TravelerContext): string {
  const parts = [
    ctx.constraints.dietary.length > 0 ? `Dieta (no negociable): ${ctx.constraints.dietary.join(", ")}.` : "Sin restricciones de comida conocidas.",
    ctx.interests.length > 0 ? `Le gusta: ${ctx.interests.join(", ")}.` : null,
    ctx.profileSummary ? `Lo que sabemos: ${ctx.profileSummary}` : null,
  ]
  return parts.filter(Boolean).join(" ")
}

export type MenuReading = { ok: true; menu: GenUiMenu } | { ok: false; reason: "not_menu" | "unreadable" }

/** Lee la carta de la foto. Lanza si el modelo falla (el route lo convierte en error). */
export async function readMenu(photo: { bytes: Uint8Array; mime: string }, ctx: TravelerContext, lang: UiLang): Promise<MenuReading> {
  const language = lang === "en" ? "inglés" : "español rioplatense"
  const context =
    `El viajero (${ctx.firstName}) sacó una foto de una carta${ctx.city ? ` en ${ctx.city}` : ""}, cerca de ${ctx.locationLabel}. ` +
    `${travelerLine(ctx)} Traducciones, descripciones y "why" en ${language}. ` +
    "Leé los platos y marcá con fit good los 2 o 3 que le recomendarías (un clásico del lugar que va con sus gustos y su dieta), " +
    "y con fit avoid los que chocan con su dieta o con lo que evita. No inventes platos ni precios que no se lean."

  const answer = answerSchema.parse(
    await callStructured({
      model: MENU_MODEL,
      effort: "none",
      maxOutputTokens: 3_000,
      timeoutMs: TIMEOUT_MS,
      content: [
        { type: "input_text", text: context },
        { type: "input_image", image_url: `data:${photo.mime};base64,${Buffer.from(photo.bytes).toString("base64")}`, detail: "high" },
      ],
      schemaName: "menu",
      schema: JSON_SCHEMA,
    })
  )
  if (!answer.is_menu) return { ok: false, reason: "not_menu" }
  const dishes = answer.dishes.slice(0, MAX_DISHES).map((d, i) => ({ ...d, id: `d${i + 1}`, why: d.fit ? d.why : null }))
  if (dishes.length === 0) return { ok: false, reason: "unreadable" }
  return { ok: true, menu: { restaurant: answer.restaurant, lang: answer.lang || "fr-FR", dishes } }
}
