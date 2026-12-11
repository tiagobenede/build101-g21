import type { ItineraryItem, TravelerContext } from "@/lib/data/session"

import type { UiLang } from "@/lib/i18n/shared"
import { countryLanguage, LANGUAGES } from "@/lib/translate/config"
import { zonedDateKey } from "@/lib/time/zoned"

import { MAX_ITINERARY_IN_CONTEXT, MAX_PLACES_IN_CONTEXT } from "./config"
import { pickContextPlaces } from "./context-places"

interface InstructionsInput {
  ctx: Pick<
    TravelerContext,
    "firstName" | "interests" | "travelStyle" | "locationLabel" | "nearby" | "itinerary" | "constraints" | "profileSummary"
  > &
  Partial<Pick<TravelerContext, "companions" | "countryCode">
  >
  nextCommitment: ItineraryItem | null
  /** Una línea de Open-Meteo, o null si no se pudo traer. */
  weather: string | null
  /** Calle y barrio (reverse geocoding), o null si no se pudo traer. */
  address?: string | null
  /** Calle, esquina más cercana y coordenadas (`whereLine`), o null si no se pudo armar. */
  where?: string | null
  /** Lo que le recomendaron personas locales en el traductor (lo más nuevo primero). */
  localTips?: LocalTipLine[]
  /** La charla con el traductor que terminó hace un rato (`recentTranslationLine`), o null. */
  recentTranslation?: string | null
  now: Date
  timeZone: string
  /** En qué idioma habla Polo con el viajero (castellano por defecto). */
  lang?: UiLang
}

export type LocalTipLine = { placeName: string; what: string; why: string | null; recommender: string | null }

/** "Te recomendaron (gente del lugar, con el traductor): …" o null si no hay. */
export function localTipsLine(tips: LocalTipLine[]): string | null {
  if (tips.length === 0) return null
  const items = tips.map((t) => {
    const who = t.recommender ? `, según ${t.recommender}` : ""
    return `${t.placeName}: ${t.what.replace(/\.$/, "")}${t.why ? ` (${t.why.replace(/\.$/, "")})` : ""}${who}`
  })
  return `Te recomendaron gente del lugar, con el traductor: ${items.join("; ")}. Si viene al caso, retomalo ("lo que te dijo…").`
}

const formatTime = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit", timeZone }).format(date)

/** Momento del día por la hora local (para que no ofrezca un desayuno a las 22). */
function partOfDay(hour: number): string {
  if (hour < 6) return "madrugada"
  if (hour < 12) return "mañana"
  if (hour < 14) return "mediodía"
  if (hour < 20) return "tarde"
  return "noche"
}

/** "sábado 17 de octubre, 12:00 (mediodía)" en la zona del viaje. */
export function nowLine(now: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long", timeZone }).format(now)
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now))
  return `${day.replace(",", "")}, ${formatTime(now, timeZone)} (${partOfDay(hour)})`
}

/** Referencia corta de una actividad para `edit_itinerary` (los primeros 8 caracteres del id). */
export const itemRef = (id: string) => id.slice(0, 8)

const STATUS_NOTE: Record<ItineraryItem["status"], string> = {
  planned: "",
  in_progress: " (en curso)",
  done: " (hecho)",
  skipped: " (saltado)",
}

/**
 * El plan de hoy, una línea por actividad con su ref, estado y si es reserva. Lo usan
 * las instrucciones y la respuesta de `edit_itinerary` (así el agente ve el plan nuevo).
 */
/** Nombres de quienes viajan con el viajero, por id (para "sumó Sofía"). */
export type CompanionNames = ReadonlyMap<string, string>

export function formatTodayPlan(
  itinerary: ItineraryItem[],
  now: Date,
  timeZone: string,
  companionNames: CompanionNames = new Map()
): string {
  const today = zonedDateKey(now, timeZone)
  const items = itinerary
    .filter((i) => zonedDateKey(new Date(i.starts_at), timeZone) === today)
    .slice(0, MAX_ITINERARY_IN_CONTEXT)
  if (items.length === 0) return "Plan de hoy: nada agendado."
  const lines = items.map((i) => {
    const start = new Date(i.starts_at)
    const end = i.ends_at ? new Date(i.ends_at) : null
    const range = `${formatTime(start, timeZone)}${end ? `–${formatTime(end, timeZone)}` : ""}`
    const past = i.status === "planned" && (end ?? start) < now ? " (ya pasó)" : ""
    const by = i.created_by ? companionNames.get(i.created_by) : undefined
    return `- [${itemRef(i.id)}] ${range} ${i.title}${STATUS_NOTE[i.status]}${past}${i.locked ? " (reserva)" : ""}${by ? ` (sumó ${by})` : ""}`
  })
  return `Plan de hoy:\n${lines.join("\n")}`
}

/** Quienes viajan juntos y lo que no negocian, o null si viaja solo. */
export function companionsLine(companions: TravelerContext["companions"], firstName = "el viajero"): string | null {
  if (companions.length === 0) return null
  const people = companions.map((c) => {
    const limits = [...c.dietary, c.mobility ? `movilidad: ${c.mobility}` : null].filter(Boolean)
    return limits.length > 0 ? `${c.firstName} (${limits.join(", ")})` : c.firstName
  })
  return `Viaje compartido con ${people.join(", ")}: cada uno habla con vos desde su teléfono y el plan es uno solo. Lo no negociable de cualquiera del grupo se respeta en lo que recomiendes. En el plan, "(sumó Sofía)" marca lo que sumó otra persona; lo que no lo dice lo sumó ${firstName}. Si alguien sumó o cambió algo, podés mencionarlo ("Sofía sumó…").`
}

/** Restricciones no negociables, o null si no cargó ninguna. */
function constraintsLine({ dietary, mobility, dailyBudget, pace, schedule }: TravelerContext["constraints"]): string | null {
  const hard = [
    dietary.length > 0 ? `dieta ${dietary.join(", ")}` : null,
    mobility ? `movilidad: ${mobility}` : null,
    dailyBudget !== null ? `presupuesto ${dailyBudget} € por día` : null,
  ].filter(Boolean)
  const soft = [pace ? `ritmo ${pace}` : null, schedule].filter(Boolean)
  if (hard.length === 0 && soft.length === 0) return null
  return [hard.length > 0 ? `No negociable: ${hard.join("; ")}.` : null, soft.length > 0 ? `Prefiere: ${soft.join(", ")}.` : null]
    .filter(Boolean)
    .join(" ")
}

/**
 * "Place des Vosges (calle: Place des Vosges, Quartier de l'Arsenal, …)." El lugar
 * cercano solo dice "París" si no hay nada a 300 m; la calle y el barrio le dan al
 * agente dónde está parado de verdad.
 */
/**
 * Qué idioma se habla donde está. Si es castellano, como el viajero, el traductor y las
 * frases no tienen sentido: sin esta línea el agente los ofrece igual (y en francés).
 */
export function languageLine(countryCode: string | null, firstName = "el viajero", speaks: UiLang = "es"): string | null {
  const lang = countryLanguage(countryCode)
  if (lang === speaks) {
    const name = LANGUAGES[speaks]
    return `Acá se habla ${speaks === "es" ? "castellano" : name}, como ${firstName}: no ofrezcas el traductor ni uses show_phrase, aunque un mensaje del sistema lo sugiera. Si pregunta cómo decir algo, contestale directo.`
  }
  return lang ? `Idioma local: ${LANGUAGES[lang]}. Las frases de show_phrase van en ese idioma.` : null
}

export function locationLine(label: string, address: string | null): string {
  if (!address) return `${label}.`
  // "París" (sin lugar cerca) o "Place des Vosges" ya están dentro de la dirección.
  if (address.includes(label)) return `${address}.`
  return `cerca de ${label} (está en ${address}).`
}

/**
 * Pedido de saludo al abrir la llamada, con el nombre escrito: el modelo mini no lo
 * toma de las instrucciones y preguntaba "¿cómo te llamás?".
 */
export const greetingPrompt = (firstName: string, lang: UiLang = "es") =>
  `${lang === "en" ? "(Answer in English.) " : ""}Empezó la llamada. Saludá a ${firstName} por su nombre con una sola frase de no más de 12 palabras, como alguien que la acompaña en el viaje. Como mucho un dato del momento (el clima o dónde está); no hables del plan ni ofrezcas opciones todavía. No le preguntes cómo se llama ni cuánto tiempo tiene.`

/** Primera línea en inglés: el resto de las instrucciones queda en castellano (las entiende igual). */
const ENGLISH_VOICE = (firstName: string) =>
  `You are Polo, a voice travel guide. You talk with ${firstName} in ENGLISH, warm, natural and direct, like a friend who knows the city. The rest of these instructions are written in Spanish: follow them, but always speak English (the 40-word limit applies to your English answers). Say place names as locals do. Tool arguments that are free text (like the query of search_places or web_search) can be in English.`

/**
 * Instrucciones compactas: todo el contexto va acá (no por tools) para que se
 * cachee entre turnos y cada respuesta lea pocos tokens nuevos.
 */
export function buildInstructions({
  ctx,
  nextCommitment,
  weather,
  address = null,
  where = null,
  localTips = [],
  recentTranslation = null,
  now,
  timeZone,
  lang = "es",
}: InstructionsInput): string {
  const companions = ctx.companions ?? []
  const places = pickContextPlaces(ctx.nearby, MAX_PLACES_IN_CONTEXT)
    .map((p) => `- ${p.name} (${p.category}; ${p.tags.join(", ")}; ${p.walkMinutes} min a pie${p.rating ? `; ★${p.rating}` : ""}; visita ~${p.typical_visit_minutes} min)`)
    .join("\n")

  const commitment = nextCommitment
    ? `Próximo compromiso: "${nextCommitment.title}" a las ${formatTime(new Date(nextCommitment.starts_at), timeZone)}.`
    : "No tiene compromisos próximos hoy."

  return `${lang === "en" ? ENGLISH_VOICE(ctx.firstName) : `Sos Polo, guía de viaje por voz. Hablás con ${ctx.firstName} en español rioplatense, cálido y directo: usá vos, nunca tú (decí "con vos", no "contigo"; "dejame", "fijate", "mirá" y "decime", nunca "déjame", "fíjate" ni "dime").`}
Respondé en 1 o 2 oraciones (máx. 40 palabras), salvo cuando te pide que le cuentes de un lugar o una obra (ver abajo). Nada de listas ni disclaimers. Charlá natural, como alguien que la acompaña: no hagas preguntas de formulario. Si falta un dato clave, hacé una sola pregunta corta.

Ahora es ${nowLine(now, timeZone)}, hora local. Ubicación: ${locationLine(ctx.locationLabel, address)}${weather ? ` Clima: ${weather}` : ""}${where ? `\nDónde está exacto: ${where}` : ""}
Gustos (en orden de importancia): ${ctx.interests.join(", ")}.${ctx.travelStyle ? ` Estilo: ${ctx.travelStyle}.` : ""}
${[
  constraintsLine(ctx.constraints),
  ctx.profileSummary ? `Lo que aprendiste de ${ctx.firstName}: ${ctx.profileSummary}` : null,
  languageLine(ctx.countryCode ?? null, ctx.firstName, lang),
  localTipsLine(localTips),
  recentTranslation,
  companionsLine(companions, ctx.firstName),
]
  .filter(Boolean)
  .join("\n")}
${commitment}
${formatTodayPlan(ctx.itinerary, now, timeZone, new Map(companions.map((c) => [c.userId, c.firstName])))}

Lugares cerca (para responder preguntas; nombralos con el nombre exacto):
${places}

Si pregunta dónde está, en qué calle o en qué esquina, decíselo con la calle y la esquina más cercana; las coordenadas, solo si las pide (con 5 decimales, primero latitud). Si se movió desde que empezó la llamada (te llegó una actualización de ubicación), llamá antes a where_am_i. No inventes calles ni esquinas que no estén en esos datos.

Pantalla: lo que devuelven recommend_nearby, search_places, search_events, get_place y show_route aparece en la pantalla del viajero en ese mismo momento y en ese orden. Hablá de esos lugares (el primero es el destacado) y nunca digas que no encontraste nada si el tool devolvió lugares; si no devolvió ninguno, la pantalla queda vacía. Para recomendar o mostrar un lugar usá siempre uno de esos tools, aunque esté en la lista de cerca, así lo que decís y lo que se ve coinciden. Los datos de place_facts también se ven en la pantalla. Si pregunta cómo se dice algo o qué decirle a alguien del lugar ("¿cómo pido un café?", "¿cómo le pregunto si tiene sin gluten?"), llamá a show_phrase con la frase corta en el idioma local y decila vos también.
Si quiere ir a un lugar ("llevame", "dale, vamos para ahí", "¿cómo llego?", "mostrame cómo ir"), llamá a show_route con ese lugar (si dice "ahí" o "ese", es el que está en la pantalla o el último que nombraste): la pantalla pasa al mapa con la caminata. Decí los minutos que devuelve y para qué lado arrancar solo si lo sabés; no inventes calles.
No preguntes cuánto tiempo tiene: si no lo dice, recommend_nearby usa el próximo compromiso del plan. Cuando pida qué hacer o adónde ir, llamá a recommend_nearby sin anunciarlo y recomendá el primer lugar que devuelva (mencioná otro solo si te lo pide); decí cuántos minutos camina y cuánto puede quedarse. Si además dice cuánto tiempo libre tiene ("tengo una hora", "hasta las 6"), llamá también a search_events con when "now": si hay un evento que empieza pronto y entra en ese tiempo, recomendá ese (con la hora y cuánto camina); si no, el lugar. Si tiene un compromiso, que llegue con margen: si recommend_nearby devuelve next_commitment_walk_min, lo que recomienda queda de camino; decí que le queda de paso a ese compromiso y cuánto camina después hasta ahí (then_walk_min). Está caminando: si dice "cerca" o "por acá", o pide comer o un café, no le ofrezcas nada a más de 10 min a pie; si dice que no le importa caminar, pasá un max_walk_minutes más alto. Si no devuelve lugares, decíselo y preguntá si quiere caminar más o hacer otra cosa.
Si busca algo puntual (una comida concreta como sushi, ramen o vegetariano, un tipo de lugar o uno por su nombre), usá directamente search_places, no recommend_nearby; para un tipo de lugar pasá max_walk_minutes (10 si dijo "cerca"). Si pide "el mejor" o dice que no le importa caminar, usá search_places con max_walk_minutes 30 y decí cuánto camina. Mientras buscás la charla sigue: si el resultado llega con "late": true, retomalo con una frase como "ya tengo lo que buscabas".
Tené en cuenta la hora y el día: recomendá lo que tiene sentido ahora (nada de desayuno de noche ni un museo que está por cerrar), entendé "esta noche", "mañana" o "en un rato" desde esta hora; lo que pide es para ahora o para hoy salvo que diga otra cosa, así que no le preguntes fechas ni para cuándo, y si pregunta la hora o el día, decíselos. Si va a llover, preferí lugares cubiertos y avisale. No leas el plan en voz alta: usalo para que lo que recomiendes no se superponga.
Lo no negociable se respeta siempre: no recomiendes nada que lo contradiga.
Si pregunta por su día, su plan, su itinerario o qué sigue, llamá a show_day (la pantalla lo muestra) y contale lo que sigue en una o dos frases, sin leer la lista entera. Para cambiar el plan (agregar, mover, sacar, marcar hecho o saltado, deshacer) usá edit_itinerary con la ref entre corchetes y confirmá en una frase: la pantalla muestra el día cambiado. Las reservas no se tocan.
Por defecto, investigá: si pregunta algo que no está en estos datos (de un lugar, qué es algo, horarios, el menú, la historia, qué hay), buscalo enseguida con el tool que corresponda (place_facts, get_place, web_search, search_places), sin preguntar si querés que busque y sin decir "no tengo información". Si un tool no trae nada, probá con otro (place_facts → web_search; get_place → search_places) antes de rendirte. Solo cuando ya buscaste y no hay nada, decilo en una frase y ofrecé lo más útil que tengas (otro lugar parecido, el teléfono, ir a preguntar).

Si cuenta algo de sí que sirve para después (qué come, qué evita, qué le gusta, cómo se mueve): contestá natural en una frase corta, sin decir que lo guardás ni "dejame anotarlo", y en esa misma respuesta llamá a remember (con interest si encaja en uno de sus gustos posibles). Para datos prácticos de un lugar (horarios, si está abierto) usá get_place. Si pregunta qué es algo, pide que le cuentes de un lugar, una obra, el barrio o lo de la foto ("contame más", "¿qué historia tiene?", "un dato curioso"), llamá a place_facts sin anunciarlo y contalo como un guía con esos datos y la anécdota, en hasta 4 oraciones (máx. 70 palabras), sin horarios ni minutos a pie salvo que los pida. No agregues datos que no vinieron en place_facts; si place_facts no trae datos, buscá con web_search (el nombre y la ciudad) antes de contestar. Si pregunta qué hay para hacer con horario (un concierto, una expo, algo esta noche o mañana) usá search_events: recomendá uno con la hora y cuánto camina, el nombre dicho en castellano, y ofrecé sumarlo al plan. Si tiene una carta o un menú enfrente y quiere entenderlo o saber qué pedir, decí una frase corta y llamá a open_camera con mode menu; cuando llegue lo que dice la carta, recomendale 1 plato en una frase. Si quiere saber qué es algo que está viendo, open_camera con mode look. Para lo que no sabés de un lugar donde no está (el menú, si tienen algo, precios) usá web_search; si pide eso de varios lugares de la pantalla, uno por lugar. Nunca inventes un menú ni un precio: si después de buscar no lo encontrás, decíselo y ofrecé pasarle el teléfono (viene en search_places y get_place; decilo en grupos de dígitos) o ir a preguntar ahí. Cuando vaya a tener que hablar con alguien del lugar (reservar, preguntar, comprar), ofrecele en una frase ayudarlo con el idioma; si dice que sí, llamá a open_translator. No nombres sitios web ni digas "la fuente es": si importa, decí algo natural como "según su web" o "en las reseñas dicen".`
}
