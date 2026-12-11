import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { placeFacts } from "@/lib/agent/facts"
import { interestQuery, tagWithInterest } from "@/lib/agent/interest-fallback"
import {
  MAX_RECOMMENDATIONS,
  NEAR_ONLY_TAGS,
  rankPlaces,
  resolveAvailableMinutes,
  type RankablePlace,
  type Ranked,
} from "@/lib/agent/rank"
import {
  addItineraryItem,
  removeItineraryItem,
  setItineraryStatus,
  undoItinerary,
  updateItineraryItem,
} from "@/lib/data/itinerary"
import { rememberFact, setInterest, updateProfile } from "@/lib/data/profile"
import type { Result } from "@/lib/data/result"
import {
  getTravelerContext,
  ITINERARY_COLUMNS,
  nextCommitment,
  type ItineraryItem,
  type TravelerContext,
} from "@/lib/data/session"
import { fetchParisEvents } from "@/lib/events/paris"
import { walkMinutes, type LatLng } from "@/lib/geo"
import { whereLine } from "@/lib/location/corner"
import { getWhere } from "@/lib/location/where"
import { walkingRoute } from "@/lib/maps/walking-route"
import { getOpeningInfo } from "@/lib/places/details"
import { findPlaceByName, type StoredPlace } from "@/lib/places/lookup"
import { openLongEnough } from "@/lib/places/opening"
import { searchPlaces } from "@/lib/places/search"
import { isPartOf } from "@/lib/proximity/interest"
import { formatTodayPlan, itemRef } from "@/lib/realtime/instructions"
import { fillMissingNulls, isToolName, toolSchemas, type ToolArgs, type ToolResult } from "@/lib/realtime/tools"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { transcriptText } from "@/lib/translate/recent"
import { recentTranslation } from "@/lib/translate/server"
import { WALK } from "@/lib/tuning"
import { serverNow } from "@/lib/time/server-clock"
import { zonedDateKey, zonedTimeToIso, zonedTimeValue } from "@/lib/time/zoned"
import { readMenu } from "@/lib/web-page"
import { pickReadableUrl, webSearch } from "@/lib/web-search"

const fail = (error: string): ToolResult => ({ output: JSON.stringify({ error }), cards: [] })

/** Lugares cercanos que entran al ranking de recommend_nearby. */
const MAX_RANK_CANDIDATES = 150
/** Se rankean de más para poder descartar los cerrados sin quedarse cortos. */
const OPENING_CANDIDATES = MAX_RECOMMENDATIONS * 2
/** Lo mismo que en /api/genui: si Google tarda, el lugar pasa sin horario. */
const OPENING_TIMEOUT_MS = 1_500

type PlaceData = { types?: string[]; google_place_id?: string } | null

/** Descarta los cerrados o que cierran antes de que termine la visita (horarios de Google, en paralelo). */
async function keepOpen(ranked: Ranked[], googleIds: Map<string, string>, timeZone: string, now: Date): Promise<Ranked[]> {
  const localTime = zonedTimeValue(now.toISOString(), timeZone)
  const keep = await Promise.all(
    ranked.map(async (r) => {
      const googleId = googleIds.get(r.place.id)
      if (!googleId) return true
      const info = await Promise.race([
        getOpeningInfo(googleId, now, timeZone),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), OPENING_TIMEOUT_MS)),
      ])
      return openLongEnough(info, localTime, r.walkMinutes, r.stayMinutes)
    })
  )
  return ranked.filter((_, i) => keep[i]).slice(0, MAX_RECOMMENDATIONS)
}

async function recommendNearby(
  args: ToolArgs<"recommend_nearby">,
  conversationId: string,
  location: LatLng | null
): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const supabase = await createClient()

  const { data: previous, error } = await supabase
    .from("recommendations")
    .select("place_id")
    .eq("conversation_id", conversationId)
  if (error) return fail("No pude leer la conversación.")

  const now = await serverNow()
  const commitment = nextCommitment(ctx.itinerary, now)
  const availableMinutes = resolveAvailableMinutes(
    args.available_minutes,
    commitment ? new Date(commitment.starts_at) : null,
    now
  )
  const nextStop =
    commitment && commitment.lat !== null && commitment.lng !== null
      ? { lat: commitment.lat, lng: commitment.lng, walkMinutes: walkMinutes(ctx.location, { lat: commitment.lat, lng: commitment.lng }) }
      : null
  // Caminando: para comer o un café, cerca; para lo demás, un poco más. El agente lo sube si
  // el viajero dice que no le importa caminar.
  const maxWalkMinutes =
    args.max_walk_minutes ?? (args.interest && NEAR_ONLY_TAGS.includes(args.interest) ? WALK.nearMinutes : WALK.defaultMaxMinutes)
  // Lo que está a pocos metros es donde ya está (y sus alas): en el Louvre no le propone el Louvre.
  // Para comer o un café sí vale lo de al lado.
  const nearOnly = Boolean(args.interest && NEAR_ONLY_TAGS.includes(args.interest))
  const here = nearOnly ? [] : ctx.nearby.filter((p) => p.distanceMeters < WALK.minRecommendMeters)
  const asParent = (p: (typeof ctx.nearby)[number]) => ({ placeId: p.id, name: p.name, category: p.category, rating: p.rating, ratingCount: p.rating_count ?? null, lat: p.lat, lng: p.lng })
  const isHere = (p: (typeof ctx.nearby)[number]) => here.some((h) => h.id === p.id || isPartOf(asParent(p), asParent(h)))
  // Los más cercanos (vienen ordenados): con la zona llena de lugares, la lista de ids no entra en la URL.
  const candidates = ctx.nearby.filter((p) => !isHere(p)).slice(0, MAX_RANK_CANDIDATES)
  // Los tipos de Google (en `places.data`) sirven para respetar la dieta.
  const { data: typed } = await supabase.from("places").select("id, data").in("id", candidates.map((p) => p.id))
  const typesById = new Map((typed ?? []).map((p) => [p.id as string, (p.data as PlaceData)?.types ?? []]))
  // Para pedir el horario a Google; los lugares semilla no tienen y pasan igual.
  const googleIds = new Map<string, string>()
  for (const p of typed ?? []) {
    const googleId = (p.data as PlaceData)?.google_place_id
    if (googleId) googleIds.set(p.id as string, googleId)
  }

  let closedDropped = false
  const rank = async (places: RankablePlace[]) => {
    const all = rankPlaces({
      places,
      interests: ctx.interests,
      requestedTag: args.interest,
      availableMinutes,
      maxWalkMinutes,
      alreadyRecommended: previous.map((r) => r.place_id as string),
      // En un viaje compartido se respeta la dieta de todos.
      dietary: [...new Set([...ctx.constraints.dietary, ...ctx.companions.flatMap((c) => c.dietary)])],
      limit: OPENING_CANDIDATES,
      nextStop,
    })
    const open = await keepOpen(all, googleIds, ctx.timeZone, now)
    if (open.length === 0 && all.length > 0) closedDropped = true
    return open
  }
  let ranked = await rank(candidates.map((p) => ({ ...p, googleTypes: typesById.get(p.id) })))
  // Nada guardado para lo que pidió (p. ej. "compras" sin shoppings en caché): se busca en Google.
  if (ranked.length === 0 && args.interest) {
    const found = await searchPlaces(interestQuery(args.interest), null, ctx.location, ctx.city ?? "", { maxWalkMinutes, now }).catch(
      (err: unknown) => {
        console.error("[tools] recommend_nearby fallback failed", err instanceof Error ? err.message : err)
        return []
      }
    )
    for (const p of found) {
      const googleId = (p.data as PlaceData)?.google_place_id
      if (googleId) googleIds.set(p.id, googleId)
    }
    ranked = await rank(
      tagWithInterest(found, args.interest).map((p) => ({ ...p, googleTypes: (p.data as PlaceData)?.types }))
    )
  }

  if (ranked.length > 0) {
    const { error: insertError } = await supabase.from("recommendations").insert(
      ranked.map((r) => ({
        conversation_id: conversationId,
        user_id: ctx.userId,
        place_id: r.place.id,
        walk_minutes: r.walkMinutes,
      }))
    )
    if (insertError) console.error("[tools] insert recommendations failed", insertError.message)
  }

  return {
    output: JSON.stringify({
      available_minutes: availableMinutes,
      max_walk_min: maxWalkMinutes,
      next_commitment: commitment?.title ?? null,
      // Con lugar: lo recomendado queda de camino; then_walk_min es lo que camina después hasta ahí.
      next_commitment_walk_min: nextStop?.walkMinutes ?? null,
      ...(ranked.length === 0
        ? {
            note: closedDropped
              ? "Lo que hay cerca está cerrado o cierra antes de que llegue a disfrutarlo. Decíselo y ofrecé otra cosa."
              : `Nada a menos de ${maxWalkMinutes} min a pie. Decíselo y preguntá si quiere caminar más.`,
          }
        : {}),
      places: ranked.map((r) => ({
        name: r.place.name,
        category: r.place.category,
        walk_min: r.walkMinutes,
        stay_min: r.stayMinutes,
        ...(r.walkToNextMinutes !== null ? { then_walk_min: r.walkToNextMinutes } : {}),
        matches: r.matchedTags,
      })),
    }),
    cards: ranked.map((r) => ({
      id: r.place.id,
      name: r.place.name,
      category: r.place.category,
      description: r.place.description,
      walkMinutes: r.walkMinutes,
      stayMinutes: r.stayMinutes,
    })),
  }
}

const SUMMARY_MAX_CHARS = 90

async function searchPlacesTool(args: ToolArgs<"search_places">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const maxWalkMinutes = args.max_walk_minutes
  const found = await searchPlaces(args.query, args.open_now, ctx.location, ctx.city ?? "", { maxWalkMinutes, now: await serverNow() }).catch(
    (err: unknown) => {
      console.error("[tools] search_places failed", err instanceof Error ? err.message : err)
      return null
    }
  )
  if (!found) return fail("No pude buscar en Google ahora.")

  return {
    output: JSON.stringify({
      places: found.map((p) => ({
        name: p.name,
        category: p.category,
        walk_min: p.walkMinutes,
        open_now: p.openNow,
        rating: p.rating,
        summary: p.description?.slice(0, SUMMARY_MAX_CHARS) ?? null,
        phone: (p.data.phone as string | undefined) ?? null,
      })),
      ...(found.length === 0 && maxWalkMinutes !== null
        ? { note: `Nada a menos de ${maxWalkMinutes} min a pie. Decíselo y preguntá si quiere caminar más.` }
        : {}),
    }),
    cards: found.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      description: p.description,
      walkMinutes: p.walkMinutes,
      stayMinutes: p.typical_visit_minutes,
    })),
  }
}

const EVENT_DEFAULT_MINUTES = 90
const EVENT_MAX_MINUTES = 240

async function searchEventsTool(args: ToolArgs<"search_events">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const city = ctx.city ?? ""
  if (!/par[ií]s/i.test(city)) {
    return fail(`No hay agenda de eventos para ${city || "esta ciudad"}. Sin decírselo, buscá con web_search ("eventos hoy en ${city || "la ciudad"}").`)
  }

  const now = await serverNow()
  const events = await fetchParisEvents({
    near: ctx.location,
    when: args.when,
    kind: args.kind,
    freeOnly: args.free_only ?? false,
    now,
    timeZone: ctx.timeZone,
  }).catch((err: unknown) => {
    console.error("[tools] search_events failed", err instanceof Error ? err.message : err)
    return null
  })
  if (!events) return fail("No pude leer la agenda de la ciudad ahora.")

  const rows = events.map((e) => {
    const minutes = Math.round((new Date(e.endsAt).getTime() - new Date(e.startsAt).getTime()) / 60_000)
    return {
      id: `qfap:${e.id}`,
      name: e.title,
      category: "evento",
      tags: [],
      description: e.summary?.slice(0, DESCRIPTION_MAX_CHARS) ?? null,
      city,
      lat: e.lat,
      lng: e.lng,
      rating: null,
      typical_visit_minutes: minutes > 0 && minutes <= EVENT_MAX_MINUTES ? minutes : EVENT_DEFAULT_MINUTES,
      image_url: null,
      data: { source: "que-faire-a-paris", venue: e.venue, url: e.url, starts_at: e.startsAt, ends_at: e.endsAt, free: e.free },
      fetched_at: now.toISOString(),
    }
  })
  // En `places` para que se pueda sumar al plan o pedir el detalle por nombre.
  if (rows.length > 0) {
    const { error } = await createAdminClient().from("places").upsert(rows)
    if (error) console.error("[tools] upsert events failed", error.message)
  }

  const today = zonedDateKey(now, ctx.timeZone)
  const when = (iso: string) => {
    const day = zonedDateKey(new Date(iso), ctx.timeZone) === today ? "hoy" : "mañana"
    return `${day} ${zonedTimeValue(iso, ctx.timeZone)}`
  }

  return {
    output: JSON.stringify({
      events: events.map((e) => ({
        name: e.title,
        venue: e.venue,
        starts: when(e.startsAt),
        ends: zonedTimeValue(e.endsAt, ctx.timeZone),
        already_started: new Date(e.startsAt) < now,
        walk_min: walkMinutes(ctx.location, e),
        free: e.free,
        summary: e.summary?.slice(0, SUMMARY_MAX_CHARS) ?? null,
      })),
    }),
    cards: rows.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      description: r.description,
      walkMinutes: walkMinutes(ctx.location, r),
      stayMinutes: r.typical_visit_minutes,
    })),
  }
}

const DESCRIPTION_MAX_CHARS = 160

async function placeFactsTool(args: ToolArgs<"place_facts">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const facts = await placeFacts(args.subject, args.question, ctx.city ?? null).catch((err: unknown) => {
    console.error("[tools] place_facts failed", err instanceof Error ? err.message : err)
    return null
  })
  if (!facts) return fail("No pude buscar los datos ahora.")
  if (!facts.known || facts.facts.length === 0) {
    return {
      output: JSON.stringify({ known: false, note: "No hay datos de guía: buscalo ya con web_search (el nombre y la ciudad), no digas que no sabés." }),
      cards: [],
    }
  }
  return { output: JSON.stringify({ facts: facts.facts, anecdote: facts.anecdote }), cards: [] }
}

const PLACE_NOT_FOUND = "No lo encontré ni guardado ni en Google: preguntale cómo se llama exacto o en qué zona queda."

/**
 * Un lugar por nombre: primero los guardados y, si no está, en Google (queda guardado). Así
 * "¿a qué hora cierra X?" o "llevame a X" funcionan aunque X no haya salido antes en la charla.
 */
async function placeByName(name: string, ctx: TravelerContext): Promise<StoredPlace | null> {
  const saved = await findPlaceByName(await createClient(), name, ctx.location)
  if (saved) return saved
  const found = await searchPlaces(name, null, ctx.location, ctx.city ?? "").catch((err: unknown) => {
    console.error("[tools] place lookup in Google failed", err instanceof Error ? err.message : err)
    return null
  })
  return (found?.[0] as StoredPlace | undefined) ?? null
}

async function getPlaceTool(args: ToolArgs<"get_place">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const place = await placeByName(args.place_name, ctx)
  if (!place) return fail(PLACE_NOT_FOUND)

  const googleId = place.data?.google_place_id
  const opening = googleId ? await getOpeningInfo(googleId, await serverNow(), ctx.timeZone) : null
  const walk = walkMinutes(ctx.location, place)
  return {
    output: JSON.stringify({
      name: place.name,
      category: place.category,
      walk_min: walk,
      visit_min: place.typical_visit_minutes,
      rating: place.rating,
      description: place.description?.slice(0, DESCRIPTION_MAX_CHARS) ?? null,
      open_now: opening?.openNow ?? null,
      hours_today: opening?.hoursToday ?? null,
      phone: place.data?.phone ?? null,
    }),
    cards: [
      {
        id: place.id,
        name: place.name,
        category: place.category,
        description: place.description,
        walkMinutes: walk,
        stayMinutes: place.typical_visit_minutes,
      },
    ],
  }
}

async function showRouteTool(args: ToolArgs<"show_route">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const place = await placeByName(args.place_name, ctx)
  if (!place) return fail(PLACE_NOT_FOUND)

  // La misma ruta (cacheada) que después dibuja el mapa de la pantalla.
  const route = await walkingRoute(ctx.location, place)
  const walk = route?.minutes ?? walkMinutes(ctx.location, place)
  return {
    output: JSON.stringify({
      name: place.name,
      walk_min: walk,
      walk_meters: route?.meters ?? null,
      shown: "El mapa con la caminata ya está en la pantalla.",
    }),
    destination: { name: place.name, lat: place.lat, lng: place.lng },
    cards: [
      {
        id: place.id,
        name: place.name,
        category: place.category,
        description: place.description,
        walkMinutes: walk,
        stayMinutes: place.typical_visit_minutes,
      },
    ],
  }
}

/** Para que Google devuelva resultados del país del viaje (`trips.country` viene en español). */
const COUNTRY_CODES: Record<string, string> = {
  francia: "fr",
  españa: "es",
  italia: "it",
  portugal: "pt",
  alemania: "de",
  "reino unido": "gb",
  argentina: "ar",
  uruguay: "uy",
  chile: "cl",
  méxico: "mx",
  "estados unidos": "us",
}

/** Preguntas sobre lo que tiene un lugar: ahí vale la pena abrir su web (suma 1–2 s). */
const ASKS_WHAT_THEY_HAVE = /men[uú]|carta|carte|plato|precio|tienen|tiene|sirven|venden|hay /i

/** Va pegado al resultado: el modelo lo lee justo antes de contestar, mejor que en las instrucciones. */
const WEB_ANSWER_HINT =
  "Contestá la pregunta en 1 o 2 frases (máx. 40 palabras). Si viene `page`, es el texto de su web: usalo primero. Los textos pueden estar en otro idioma: leelos igual. No nombres los sitios: si importa, decí \"según su web\" o \"en las reseñas\"."

async function webSearchTool(args: ToolArgs<"web_search">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  // La ciudad donde está ahora (no la del viaje): si no, "el menú de X" busca en otro país.
  const city = ctx.city ?? ""
  const query = [args.place_name, args.place_name ? city : null, args.question].filter(Boolean).join(" ")
  // El país de donde está ahora; el del viaje solo si no sabemos dónde está.
  const country =
    ctx.countryCode?.toLowerCase() ?? (ctx.trip?.country ? (COUNTRY_CODES[ctx.trip.country.toLowerCase()] ?? null) : null)

  // Los fragmentos casi nunca traen el menú: si la pregunta es sobre lo que tiene un lugar, leemos su web.
  // Con la web oficial de Google Places se lee en paralelo con la búsqueda; si no, después, con el mejor resultado.
  const wantsPage = Boolean(args.place_name) && ASKS_WHAT_THEY_HAVE.test(args.question)
  const place = wantsPage && args.place_name ? await findPlaceByName(await createClient(), args.place_name, ctx.location) : null
  const website = place?.data?.website ?? null

  const [found, sitePage] = await Promise.all([
    webSearch(query, country).catch((err: unknown) => {
      console.error("[tools] web_search failed", err instanceof Error ? err.message : err)
      return null
    }),
    website ? readMenu(website, args.question) : Promise.resolve(null),
  ])
  if (!found && !sitePage) return fail("No pude buscar en la web ahora.")
  if (found && !found.answer && found.results.length === 0 && !sitePage) {
    return fail("No encontré nada sobre eso. Probá una vez con otras palabras (el nombre y la ciudad) antes de decir que no hay.")
  }

  const fallbackUrl = wantsPage && !sitePage && found ? pickReadableUrl(found.results, args.place_name) : null
  const page = sitePage ?? (fallbackUrl ? await readMenu(fallbackUrl, args.question) : null)

  return {
    output: JSON.stringify({
      answer: found?.answer ?? null,
      results: (found?.results ?? []).map(({ title, snippet, source }) => ({ title, snippet, source })),
      ...(page ? { page: { source: new URL(page.url).hostname.replace(/^www\./, ""), text: page.excerpt } } : {}),
      how_to_answer: WEB_ANSWER_HINT,
    }),
    cards: [],
  }
}

/** El plan de hoy recién leído, para que el agente vea cómo quedó después del cambio. */
async function freshPlan(db: SupabaseClient, ctx: TravelerContext, now: Date): Promise<string> {
  if (!ctx.trip) return "Plan de hoy: nada agendado."
  const { data, error } = await db.from("itinerary_items").select(ITINERARY_COLUMNS).eq("trip_id", ctx.trip.id).order("starts_at")
  if (error) throw new Error(`No se pudo leer el itinerario: ${error.message}`)
  return formatTodayPlan(data as ItineraryItem[], now, ctx.timeZone, new Map(ctx.companions.map((c) => [c.userId, c.firstName])))
}

async function editItinerary(args: ToolArgs<"edit_itinerary">, location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  const db = await createClient()
  const now = await serverNow()

  // El agente habla en hora local del viaje ("16:00", "mañana" → date); sin fecha es hoy allá.
  const day = args.date ?? zonedDateKey(now, ctx.timeZone)
  const time = (hhmm: string | null) => {
    if (!hhmm || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
    try {
      return zonedTimeToIso(day, hhmm, ctx.timeZone)
    } catch {
      return null
    }
  }
  const startsAt = time(args.start_time)
  const endsAt = time(args.end_time)
  if ((args.start_time && !startsAt) || (args.end_time && !endsAt)) return fail("Hora inválida: usá HH:MM.")

  const ref = args.item_ref?.replace(/[[\]\s]/g, "").toLowerCase() ?? ""
  const item = ref.length >= 4 ? ctx.itinerary.find((i) => i.id.startsWith(ref)) : undefined
  const needsItem = args.op !== "add" && args.op !== "undo"
  if (needsItem && !item) return fail("No encontré esa actividad en el plan: usá la ref entre corchetes.")

  let result: Result<unknown>
  switch (args.op) {
    case "add": {
      if (!startsAt) return fail("Falta la hora (start_time).")
      const place = args.place_name ? await findPlaceByName(db, args.place_name, ctx.location) : null
      const title = place ? null : (args.title ?? args.place_name)
      if (!place && !title) return fail("Falta qué agregar (place_name o title).")
      result = await addItineraryItem(
        db,
        { title, placeId: place?.id ?? null, startsAt, endsAt, notes: null, source: null, sourceRef: null, locked: null },
        "agent"
      )
      break
    }
    case "move":
      if (!startsAt) return fail("Falta la nueva hora (start_time).")
      result = await updateItineraryItem(db, item!.id, { startsAt, ...(endsAt ? { endsAt } : {}) }, "agent")
      break
    case "remove":
      result = await removeItineraryItem(db, item!.id, "agent")
      break
    case "done":
    case "skip":
      result = await setItineraryStatus(db, item!.id, args.op === "done" ? "done" : "skipped")
      break
    case "undo":
      result = await undoItinerary(db)
      break
  }

  if (!result.ok) return fail(result.error)
  const added = args.op === "add" ? (result.data as ItineraryItem) : null
  return {
    output: JSON.stringify({ ok: true, ...(added ? { added_ref: itemRef(added.id) } : {}), plan: await freshPlan(db, ctx, now) }),
    cards: [],
  }
}

async function rememberTool(args: ToolArgs<"remember">, location: LatLng | null): Promise<ToolResult> {
  const db = await createClient()
  const saved = await rememberFact(db, {
    statement: args.statement,
    kind: args.kind,
    polarity: args.avoid ? -1 : 1,
    source: "stated",
    evidence: null,
    supersedes: null,
  })
  if (!saved.ok) return fail(saved.error)

  // "Me encantan los McDonald's" también va a los gustos del perfil: así lo ven
  // recommend_nearby, los avisos por cercanía, el mapa y la home. "No me gustan los museos" lo saca.
  for (const interest of args.interests ?? []) {
    const updated = await setInterest(db, interest, !args.avoid)
    if (!updated.ok) return fail(updated.error)
  }

  // Una dieta también va a las restricciones del perfil, así el ranking la filtra en el server.
  if (args.diet) {
    const ctx = await getTravelerContext({ location })
    const { dietary, mobility, dailyBudget, pace, schedule } = ctx.constraints
    if (!dietary.includes(args.diet)) {
      const updated = await updateProfile(db, {
        // Todos, también los propios: si no, guardar la dieta borraría "mcdonald's".
        interests: ctx.interests,
        dietary: [...dietary, args.diet],
        mobility,
        dailyBudget,
        pace,
        schedule,
      })
      if (!updated.ok) return fail(updated.error)
    }
  }
  return { output: JSON.stringify({ ok: true, profile: saved.data.summary }), cards: [] }
}

/** Dónde está parado: calle, esquina y coordenadas de la ubicación en vivo. */
async function whereAmITool(location: LatLng | null): Promise<ToolResult> {
  const at = location ?? (await getTravelerContext()).location
  return { output: JSON.stringify({ where: whereLine(await getWhere(at)) }), cards: [] }
}

/** La última charla con el traductor, entera, si terminó hace poco. */
async function showDayTool(location: LatLng | null): Promise<ToolResult> {
  const ctx = await getTravelerContext({ location })
  return { output: JSON.stringify({ shown: true, plan: await freshPlan(await createClient(), ctx, await serverNow()) }), cards: [] }
}

async function translationTranscriptTool(): Promise<ToolResult> {
  const translation = await recentTranslation(await createClient())
  if (!translation) return fail("No hay una charla reciente con el traductor.")
  return {
    output: JSON.stringify({ lang_pair: translation.langPair, transcript: transcriptText(translation.turns) }),
    cards: [],
  }
}

/** Ejecuta un tool del agente con los permisos del usuario logueado. */
export async function runTool(
  name: string,
  rawArgs: string,
  conversationId: string,
  location: LatLng | null = null
): Promise<ToolResult> {
  if (!isToolName(name)) return fail(`Tool desconocido: ${name}.`)

  let json: unknown
  try {
    json = JSON.parse(rawArgs || "{}")
  } catch {
    return fail("Argumentos inválidos.")
  }
  const invalid = fail("Argumentos inválidos.")
  json = fillMissingNulls(name, json)

  switch (name) {
    case "recommend_nearby": {
      const args = toolSchemas.recommend_nearby.safeParse(json)
      return args.success ? recommendNearby(args.data, conversationId, location) : invalid
    }
    case "search_places": {
      const args = toolSchemas.search_places.safeParse(json)
      return args.success ? searchPlacesTool(args.data, location) : invalid
    }
    case "search_events": {
      const args = toolSchemas.search_events.safeParse(json)
      return args.success ? searchEventsTool(args.data, location) : invalid
    }
    case "web_search": {
      const args = toolSchemas.web_search.safeParse(json)
      return args.success ? webSearchTool(args.data, location) : invalid
    }
    case "place_facts": {
      const args = toolSchemas.place_facts.safeParse(json)
      return args.success ? placeFactsTool(args.data, location) : invalid
    }
    case "show_phrase": {
      // La pantalla la arma el cliente con los mismos argumentos: acá solo se valida.
      const args = toolSchemas.show_phrase.safeParse(json)
      return args.success ? { output: JSON.stringify({ shown: true }), cards: [] } : invalid
    }
    case "get_place": {
      const args = toolSchemas.get_place.safeParse(json)
      return args.success ? getPlaceTool(args.data, location) : invalid
    }
    case "show_route": {
      const args = toolSchemas.show_route.safeParse(json)
      return args.success ? showRouteTool(args.data, location) : invalid
    }
    case "where_am_i":
      return whereAmITool(location)
    case "edit_itinerary": {
      const args = toolSchemas.edit_itinerary.safeParse(json)
      return args.success ? editItinerary(args.data, location) : invalid
    }
    case "remember": {
      // El modelo a veces manda kind "avoid": es un gusto en negativo, no un error para descartar lo que contó.
      const kind = (json as { kind?: unknown } | null)?.kind
      const fixed = kind === "constraint" || kind === "preference" ? json : { ...(json as object), kind: "preference" }
      const args = toolSchemas.remember.safeParse(fixed)
      return args.success ? rememberTool(args.data, location) : invalid
    }
    case "show_day":
      return showDayTool(location)
    case "translation_transcript":
      return translationTranscriptTool()
    case "open_camera":
    case "open_translator":
      // Lo abre el cliente (use-realtime-call); acá no llega, pero el switch tiene que cubrirlo.
      return { output: JSON.stringify({ opened: true }), cards: [] }
  }
}
