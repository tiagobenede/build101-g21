/**
 * "Lo que diría un chatbot": la misma respuesta de una pantalla, como el muro de texto de un chat.
 * Sirve para comparar (Burn the Chat): mismos datos, una pantalla con botones contra párrafos.
 * Sale de los datos y del OpenUI Lang de la pantalla, sin llamar a ningún modelo.
 */
import { translate, type UiLang } from "@/lib/i18n/shared"

import type { GenUiData, GenUiPlace } from "./types"

/** Los textos entre comillas de un componente: `Say("…")` → ["…"]. */
function callArgs(source: string, component: string): string[] {
  const out: string[] = []
  const re = new RegExp(`\\b${component}\\(\\s*"((?:[^"\\\\]|\\\\.)*)"`, "g")
  for (const m of source.matchAll(re)) {
    try {
      out.push(JSON.parse(`"${m[1]}"`))
    } catch {
      out.push(m[1])
    }
  }
  return out
}

/** Los lugares que la pantalla usa, en el orden en que aparecen en el OpenUI Lang. */
function placesInScreen(source: string, data: GenUiData): GenUiPlace[] {
  const seen = new Set<string>()
  const out: GenUiPlace[] = []
  for (const m of source.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    const place = data.places[m[1]]
    if (place && !seen.has(place.id)) {
      seen.add(place.id)
      out.push(place)
    }
  }
  return out
}

/** Paradas de un Timeline: `Stop("16:15", "id", null)` o `Stop("19:30", null, "Título")`. */
function stops(source: string, data: GenUiData): { time: string; name: string }[] {
  const out: { time: string; name: string }[] = []
  for (const m of source.matchAll(/\bStop\(\s*"([^"]*)"\s*,\s*(null|"(?:[^"\\]|\\.)*")\s*(?:,\s*(null|"(?:[^"\\]|\\.)*"))?/g)) {
    const id = m[2] === "null" ? null : (JSON.parse(m[2]) as string)
    const title = !m[3] || m[3] === "null" ? null : (JSON.parse(m[3]) as string)
    const name = (id && data.places[id]?.name) || title
    if (name) out.push({ time: m[1], name })
  }
  return out
}

const COPY = {
  en: {
    intro: "Great question! I'd be happy to help you with that. 😊",
    here: "Here are some options you might want to consider, based on your current location and preferences:",
    planIntro: "Here's a suggested itinerary for the rest of your day. Of course, feel free to adjust it to your liking!",
    route: (p: GenUiPlace) =>
      `To get to ${p.name}, you can walk there in approximately ${p.walkMinutes} minute${p.walkMinutes === 1 ? "" : "s"}. I recommend using a map application such as Google Maps or Apple Maps for turn-by-turn directions, as I'm unable to show you a live map. Make sure to check the opening hours before you go!`,
    place: (p: GenUiPlace, i: number) =>
      [
        `${i + 1}. **${p.name}** (${translate("en", p.category)})`,
        p.description ? `   ${p.description}` : null,
        `   - Walking distance: about ${p.walkMinutes} minute${p.walkMinutes === 1 ? "" : "s"} from where you are`,
        `   - Suggested visit time: around ${p.visitMinutes} minutes`,
        p.rating ? `   - Rating: ${p.rating}/5 stars` : null,
        p.hoursToday ? `   - Opening hours today: ${p.hoursToday}` : `   - Opening hours: I don't have real-time information, so please check before going.`,
      ]
        .filter(Boolean)
        .join("\n"),
    stop: (s: { time: string; name: string }) => `- **${s.time}**: ${s.name}`,
    compare:
      "When comparing these options, it really depends on your priorities. If you value proximity, the closest one might be best. If you care more about reviews, consider the one with the highest rating.",
    outro:
      "I hope this helps! If you'd like, I can provide more details about any of these places, suggest alternatives, or help you plan the rest of your trip. Just let me know! Would you like me to add any of these to your itinerary? (Note: I can't actually add items to your calendar.)",
  },
  es: {
    intro: "¡Excelente pregunta! Con gusto te ayudo con eso. 😊",
    here: "Acá tenés algunas opciones que podrías considerar, según tu ubicación actual y tus preferencias:",
    planIntro: "Te propongo este itinerario para el resto del día. ¡Por supuesto, podés ajustarlo como quieras!",
    route: (p: GenUiPlace) =>
      `Para llegar a ${p.name}, podés caminar aproximadamente ${p.walkMinutes} minutos. Te recomiendo usar una aplicación de mapas como Google Maps o Apple Maps para las indicaciones paso a paso, ya que no puedo mostrarte un mapa en vivo. ¡No te olvides de revisar el horario antes de ir!`,
    place: (p: GenUiPlace, i: number) =>
      [
        `${i + 1}. **${p.name}** (${p.category})`,
        p.description ? `   ${p.description}` : null,
        `   - Distancia a pie: unos ${p.walkMinutes} minutos desde donde estás`,
        `   - Tiempo de visita sugerido: alrededor de ${p.visitMinutes} minutos`,
        p.rating ? `   - Calificación: ${p.rating}/5 estrellas` : null,
        p.hoursToday ? `   - Horario de hoy: ${p.hoursToday}` : `   - Horario: no tengo información en tiempo real, así que revisalo antes de ir.`,
      ]
        .filter(Boolean)
        .join("\n"),
    stop: (s: { time: string; name: string }) => `- **${s.time}**: ${s.name}`,
    compare:
      "Al comparar estas opciones, realmente depende de tus prioridades. Si valorás la cercanía, el más cercano puede ser el mejor. Si te importan más las reseñas, considerá el de mejor calificación.",
    outro:
      "¡Espero que te sirva! Si querés, puedo darte más detalles sobre cualquiera de estos lugares, sugerirte alternativas o ayudarte a planear el resto del viaje. ¡Avisame! ¿Querés que agregue alguno a tu itinerario? (Nota: en realidad no puedo agregar cosas a tu calendario.)",
  },
} as const

/** El muro de texto que habría respondido un chatbot, en el idioma de la app. */
export function chatbotVersion(source: string, data: GenUiData, lang: UiLang): string {
  const c = COPY[lang]
  const say = callArgs(source, "Say")[0]
  const places = placesInScreen(source, data)
  const parts: string[] = [c.intro]
  if (say) parts.push(say)

  const plan = stops(source, data)
  if (/\bRouteMap\(/.test(source) && places[0]) {
    parts.push(c.route(places[0]))
  } else if (plan.length > 0) {
    parts.push(c.planIntro, plan.map(c.stop).join("\n"))
    const details = places.map(c.place)
    if (details.length) parts.push(details.join("\n\n"))
  } else if (places.length > 0) {
    parts.push(c.here, places.map(c.place).join("\n\n"))
    if (/\bCompare\(/.test(source)) parts.push(c.compare)
  }
  if (data.day) {
    parts.push(
      lang === "en" ? "Here's your schedule for today:" : "Este es tu itinerario de hoy:",
      data.day.items.length
        ? data.day.items.map((i) => `- **${i.time}**${i.endTime ? `–${i.endTime}` : ""}: ${translate(lang, i.title)}${i.status === "done" ? (lang === "en" ? " (completed)" : " (hecho)") : ""}`).join("\n")
        : lang === "en" ? "You don't have anything scheduled." : "No tenés nada agendado.",
      lang === "en"
        ? "Remember to leave enough time to get between activities, and check opening hours in advance. I can't update your itinerary, so make sure to keep your calendar up to date!"
        : "Acordate de dejar tiempo para moverte entre actividades y revisar los horarios. No puedo actualizar tu itinerario, ¡así que mantené tu calendario al día!"
    )
  }
  if (data.menu) {
    const m = data.menu
    parts.push(
      lang === "en"
        ? "Here's a translation of the menu items I could read from your photo:"
        : "Acá tenés una traducción de los platos que pude leer en tu foto:",
      m.dishes
        .map(
          (d, i) =>
            `${i + 1}. **${d.original}** – ${d.translation}${d.price ? ` (${d.price})` : ""}${d.description ? `\n   ${d.description}` : ""}`
        )
        .join("\n"),
      lang === "en"
        ? "If you have any dietary restrictions, I'd recommend asking your server about the ingredients. To order, you could try saying the name of the dish and \"s'il vous plaît\". Bon appétit!"
        : "Si tenés alguna restricción alimentaria, te recomiendo consultar los ingredientes con el mozo. Para pedir, podés decir el nombre del plato y \"s'il vous plaît\". ¡Buen provecho!"
    )
  }
  if (data.story) parts.push([data.story.subject, ...data.story.facts, data.story.anecdote].filter(Boolean).join(" "))
  if (data.phrase) parts.push(`"${data.phrase.text}" (${data.phrase.translation})${data.phrase.pronunciation ? ` — ${data.phrase.pronunciation}` : ""}`)
  parts.push(c.outro)
  return parts.join("\n\n")
}

/** Palabras y segundos de lectura (unas 230 palabras por minuto). */
export function readingCost(text: string): { words: number; seconds: number } {
  const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
  return { words, seconds: Math.max(5, Math.round((words / 230) * 60)) }
}
