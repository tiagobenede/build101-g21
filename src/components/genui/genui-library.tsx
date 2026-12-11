"use client"

import "@/lib/genui/no-devtools"

import type { ComponentRenderer } from "@openuidev/react-lang"
import {
  BanIcon,
  BeefIcon,
  BookOpenIcon,
  CakeSliceIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CameraIcon,
  CheckIcon,
  CloudSunIcon,
  FishIcon,
  FlameIcon,
  FootprintsIcon,
  LeafIcon,
  LoaderCircleIcon,
  LockIcon,
  NavigationIcon,
  NutIcon,
  PlusIcon,
  ShellIcon,
  SparklesIcon,
  SproutIcon,
  StarIcon,
  UtensilsIcon,
  Volume2Icon,
  WheatIcon,
  WineIcon,
  XIcon,
} from "lucide-react"
import dynamic from "next/dynamic"
import { createContext, useContext, useMemo, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"

import { useT, useUiLang } from "@/components/i18n/lang-provider"
import { CategoryIcon, categoryColor } from "@/components/rumbo/category-icon"
import { PlaceThumb } from "@/components/rumbo/place-thumb"
import { Button } from "@/components/ui/button"
import { useLocation } from "@/components/location/location-provider"
import { useWalkingRoute } from "@/hooks/use-walking-route"
import { buildGenUiLibrary, type GenUiComponentName, type genUiSchemas } from "@/lib/genui/library"
import type { GenUiData, GenUiDayItem, GenUiPlace, MenuDish, MenuTag } from "@/lib/genui/types"
import { intlLocale } from "@/lib/i18n/shared"
import { formatDistance, distanceMeters, walkMinutes } from "@/lib/geo"
import { pathMeters, remainingWalk, REROUTE_METERS } from "@/lib/maps/walk-progress"
import { cn } from "@/lib/utils"
import type { z } from "zod"

// Google Maps usa `window`: solo en el cliente.
const RouteMapView = dynamic(() => import("./route-map"), {
  ssr: false,
  loading: () => <div className="bg-muted size-full animate-pulse" />,
})

/** Lo que los componentes generados necesitan del resto de la app. */
export interface GenUiEnv {
  data: GenUiData
  /** Pedir otra pantalla (ej. "Llevame" → ruta a ese lugar). */
  ask: (request: string, placeIds: string[]) => void
  /**
   * Sumar un lugar al plan de hoy; `time` (HH:MM) si la pantalla ya propone una hora.
   * `quiet`: sin aviso propio (el que suma varios avisa una vez). Resuelve si quedó guardado.
   */
  addToPlan: (place: GenUiPlace, time?: string, opts?: { quiet?: boolean }) => Promise<boolean>
  /** Un pedido nuevo tocado en un chip (Refine): sigue la conversación sin escribir ni hablar. */
  followUp: (request: string) => void
  /** Marcar una actividad del plan como hecha (o volverla a pendiente). Resuelve si se guardó. */
  setItemStatus?: (id: string, title: string, status: "planned" | "done") => Promise<boolean>
}

const GenUiEnvContext = createContext<GenUiEnv | null>(null)

export function GenUiEnvProvider({ value, children }: { value: GenUiEnv; children: ReactNode }) {
  return <GenUiEnvContext.Provider value={value}>{children}</GenUiEnvContext.Provider>
}

function useEnv(): GenUiEnv {
  const env = useContext(GenUiEnvContext)
  if (!env) throw new Error("Los componentes generativos necesitan <GenUiEnvProvider>.")
  return env
}

/** Busca un lugar por id; si el modelo inventó un id, el bloque no se dibuja. */
function usePlace(id: string | null | undefined): GenUiPlace | null {
  const { data } = useEnv()
  return id ? (data.places[id] ?? null) : null
}

type Props<N extends keyof typeof genUiSchemas> = z.infer<(typeof genUiSchemas)[N]>

const enter = "animate-in fade-in slide-in-from-bottom-2 zoom-in-[0.98] duration-500 fill-mode-both"

const Screen: ComponentRenderer<{ blocks: unknown[] }> = ({ props, renderNode }) => (
  <div className="flex flex-col gap-2.5">
    {props.blocks.map((block, i) => (
      <div key={i} className={enter}>
        {renderNode(block)}
      </div>
    ))}
  </div>
)

const Say: ComponentRenderer<Props<"Say">> = ({ props }) => (
  <p className="px-1 text-[17px] leading-snug font-medium text-pretty">{props.text}</p>
)

/** Menos que esto para cerrar: se avisa en naranja. */
const CLOSING_SOON_MINUTES = 60

/** "Abierto hasta 18:00", "Cierra en 40 min" o "Cerrado"; nada si no se sabe. */
function OpenStatus({ place }: { place: GenUiPlace }) {
  const t = useT()
  if (place.openNow === false) return <span className="font-medium text-[#D70015]">{t("Cerrado")}</span>
  if (place.closesInMinutes !== null && place.closesInMinutes <= CLOSING_SOON_MINUTES)
    return <span className="font-medium text-[#C93400]">{t("Cierra en {m} min", { m: place.closesInMinutes })}</span>
  if (place.openNow)
    return (
      <span className="font-medium text-[#248A3D]">
        {place.closesAt ? t("Abierto hasta {time}", { time: place.closesAt }) : t("Abierto")}
      </span>
    )
  return null
}

/** `walk` en false: ya estás ahí (lo que reconoció la cámara), los minutos a pie confunden. */
function PlaceMeta({ place, walk = true }: { place: GenUiPlace; walk?: boolean }) {
  const t = useT()
  return (
    <span className="text-muted-foreground inline-flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums">
      <OpenStatus place={place} />
      <span>{t(place.category)}</span>
      {walk && (
        <span className="inline-flex items-center gap-1">
          <FootprintsIcon className="size-3" />
          {place.walkMinutes} min
        </span>
      )}
      {place.category !== "Hotel" && <span>{t("~{m} min de visita", { m: place.visitMinutes })}</span>}
      {place.rating && (
        <span className="inline-flex items-center gap-0.5">
          <StarIcon className="size-3 fill-[#FF9500] text-[#FF9500]" />
          {place.rating}
        </span>
      )}
    </span>
  )
}

const PlaceHero: ComponentRenderer<Props<"PlaceHero">> = ({ props }) => {
  const place = usePlace(props.placeId)
  const { ask, addToPlan } = useEnv()
  const t = useT()
  const [photoOk, setPhotoOk] = useState(true)
  if (!place) return null
  const color = categoryColor(place.category)
  return (
    <article className="bg-card overflow-hidden rounded-[22px]">
      <div
        className="relative flex h-40 items-end p-3"
        style={{ background: `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 55%, #1D1D1F))` }}
      >
        {place.photoUrl && photoOk && (
          // Foto de Google, de un dominio que cambia: <img> y no next/image.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={place.photoUrl}
            alt=""
            onError={() => setPhotoOk(false)}
            className="animate-in fade-in absolute inset-0 size-full object-cover duration-500"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-transparent" />
        <span className="absolute top-3 right-3 rounded-full bg-black/30 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
          {t("Para vos")}
        </span>
      </div>
      <div className="flex flex-col gap-1.5 p-3.5">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h3 className="text-[17px] leading-tight font-semibold">{place.name}</h3>
            <PlaceMeta place={place} />
          </div>
          <CategoryIcon category={place.category} className="size-10 shrink-0" />
        </div>
        <p className="text-[14px] leading-snug">{props.reason}</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          <Button size="sm" className="h-9 rounded-full" onClick={() => ask(`Llevame a ${place.name}`, [place.id])}>
            <NavigationIcon className="size-3.5" />
            {t("Llevame")}
          </Button>
          <Button size="sm" variant="secondary" className="h-9 rounded-full" onClick={() => void addToPlan(place)}>
            <CalendarPlusIcon className="size-3.5" />
            {t("Al plan")}
          </Button>
        </div>
      </div>
    </article>
  )
}

const PlaceList: ComponentRenderer<Props<"PlaceList">> = ({ props }) => {
  const { data, ask } = useEnv()
  // El modelo a veces repite un id: cada lugar una vez.
  const places = [...new Set(props.placeIds)].map((id) => data.places[id]).filter((p): p is GenUiPlace => Boolean(p))
  if (places.length === 0) return null
  return (
    <div className="bg-card divide-border divide-y overflow-hidden rounded-[18px]">
      {places.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => ask(`Llevame a ${p.name}`, [p.id])}
          className="hover:bg-muted/60 flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left transition-colors"
        >
          <PlaceThumb category={p.category} photoUrl={p.photoUrl} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px]">{p.name}</span>
            <PlaceMeta place={p} />
          </span>
        </button>
      ))}
    </div>
  )
}

const RouteMap: ComponentRenderer<Props<"RouteMap">> = ({ props }) => {
  const place = usePlace(props.placeId)
  if (!place) return null
  return <RouteMapCard place={place} />
}

function RouteMapCard({ place }: { place: GenUiPlace }) {
  const { data } = useEnv()
  const t = useT()
  // Tu posición en vivo (GPS o joystick): el mapa te sigue mientras caminás.
  const { position } = useLocation()
  // La ruta se vuelve a pedir recién al alejarte del origen de la vigente (no a cada paso).
  const [routeFrom, setRouteFrom] = useState(data.origin)
  if (distanceMeters(routeFrom, position) >= REROUTE_METERS) setRouteFrom(position)
  const { route, failed } = useWalkingRoute(routeFrom, place)
  const [expanded, setExpanded] = useState(false)
  // Lo que falta, sobre la ruta: los minutos bajan a medida que avanzás.
  const meters = route ? pathMeters(remainingWalk(position, route.path, place)) : distanceMeters(position, place)
  const minutes = route
    ? Math.max(1, Math.round((route.minutes * meters) / Math.max(route.meters, 1)))
    : walkMinutes(position, place)
  const path = route?.path ?? null
  const subtitle = failed ? t("Caminando, en línea recta en el mapa") : t("Caminando")
  return (
    <article className="bg-card overflow-hidden rounded-[22px]">
      <div className="relative h-44">
        <RouteMapView from={position} to={place} category={place.category} path={path} />
        <button
          type="button"
          aria-label={t("Agrandar el mapa")}
          onClick={() => setExpanded(true)}
          className="absolute inset-0 z-[1] cursor-zoom-in"
        />
        <div className="bg-card/95 pointer-events-none absolute top-2.5 right-2.5 z-[2] rounded-xl px-3 py-1.5 shadow-md backdrop-blur-md">
          <span className="block text-[17px] leading-tight font-semibold tabular-nums">{minutes} min</span>
          <span className="text-muted-foreground text-[11px]">{t("{d} a pie", { d: formatDistance(meters) })}</span>
        </div>
      </div>
      <div className="flex items-center gap-3 p-3">
        <CategoryIcon category={place.category} className="size-8" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{place.name}</span>
          <span className="text-muted-foreground text-[13px]">{subtitle}</span>
        </span>
      </div>
      {expanded &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("Mapa hasta {name}", { name: place.name })}
            className="bg-background animate-in fade-in zoom-in-[0.98] fixed inset-0 z-[3000] duration-200"
            onKeyDown={(e) => e.key === "Escape" && setExpanded(false)}
          >
            <RouteMapView from={position} to={place} category={place.category} path={path} interactive />
            <Button
              size="icon"
              variant="secondary"
              aria-label={t("Cerrar el mapa")}
              autoFocus
              onClick={() => setExpanded(false)}
              className="bg-card/95 absolute top-[max(1rem,env(safe-area-inset-top))] left-4 size-11 rounded-full shadow-md backdrop-blur-md"
            >
              <XIcon className="size-5" />
            </Button>
            <div className="bg-card/95 absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] flex items-center gap-3 rounded-[22px] p-4 shadow-lg backdrop-blur-md">
              <CategoryIcon category={place.category} className="size-10" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17px] font-semibold">{place.name}</span>
                <span className="text-muted-foreground text-[13px]">{subtitle}</span>
              </span>
              <span className="text-right">
                <span className="block text-[22px] leading-tight font-semibold tabular-nums">{minutes} min</span>
                <span className="text-muted-foreground text-[12px]">{t("{d} a pie", { d: formatDistance(meters) })}</span>
              </span>
            </div>
          </div>,
          document.body
        )}
    </article>
  )
}

const Compare: ComponentRenderer<Props<"Compare">> = ({ props }) => {
  const { data, ask } = useEnv()
  const t = useT()
  // El modelo a veces repite un id: cada lugar una vez.
  const places = [...new Set(props.placeIds)].map((id) => data.places[id]).filter((p): p is GenUiPlace => Boolean(p))
  if (places.length < 2) return null
  const closest = Math.min(...places.map((p) => p.walkMinutes))
  const best = Math.max(...places.map((p) => p.rating ?? 0))
  return (
    <div className="bg-card overflow-x-auto rounded-[18px]">
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-muted-foreground text-left text-[11px]">
            <th className="px-3.5 py-2 font-semibold">{t("Lugar")}</th>
            <th className="px-2 py-2 font-semibold">{t("A pie")}</th>
            <th className="px-2 py-2 font-semibold">Rating</th>
            <th className="px-3.5 py-2" aria-label={t("Ir")} />
          </tr>
        </thead>
        <tbody>
          {places.map((p) => (
            <tr key={p.id} className="border-border border-t">
              <td className="px-3.5 py-2.5 font-medium">{p.name}</td>
              <td className={cn("px-2 py-2.5 whitespace-nowrap", p.walkMinutes === closest && "font-semibold text-[#248A3D]")}>
                {p.walkMinutes} min
              </td>
              <td className={cn("px-2 py-2.5 whitespace-nowrap", p.rating === best && "font-semibold text-[#248A3D]")}>
                {p.rating ? `★ ${p.rating}` : "—"}
              </td>
              <td className="px-3.5 py-1.5 text-right">
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 rounded-full px-3"
                  aria-label={t("Llevame a {name}", { name: p.name })}
                  onClick={() => ask(`Llevame a ${p.name}`, [p.id])}
                >
                  <NavigationIcon className="size-3.5" />
                  {t("Ir")}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const Stop: ComponentRenderer<Props<"Stop">> = ({ props }) => {
  const place = usePlace(props.placeId)
  const { data, ask } = useEnv()
  const t = useT()
  const plan = useContext(TimelineContext)
  const added = place ? (plan?.added.has(place.id) ?? false) : false
  // Un título del plan de demo se muestra traducido (el modelo lo copia tal cual, como pide el prompt).
  const title = place?.name ?? (props.title ? t(props.title) : null)
  if (!title) return null
  const fixed =
    !place && props.title !== undefined && data.itineraryTitles.some((it) => it.toLowerCase() === props.title?.toLowerCase())
  return (
    <div className="grid grid-cols-[44px_14px_1fr_auto] items-start gap-2">
      <span className="text-[13px] leading-5 font-semibold tabular-nums">{props.time}</span>
      <span className="flex justify-center pt-1">
        <span
          className="size-2.5 rounded-full border-2"
          style={{ borderColor: place ? categoryColor(place.category) : "#FF9500" }}
        />
      </span>
      <span className="pb-3">
        <span className="block text-[15px] leading-5">{title}</span>
        <span className="text-muted-foreground inline-flex items-center gap-1 text-[12px]">
          {fixed ? (
            <>
              <LockIcon className="size-3" /> {t("De tu itinerario")}
            </>
          ) : place ? (
            <button
              type="button"
              onClick={() => ask(`Llevame a ${place.name}`, [place.id])}
              className="hover:text-foreground cursor-pointer underline-offset-2 hover:underline"
            >
              {t(place.category)} · {t("{m} min a pie", { m: place.walkMinutes })}
            </button>
          ) : null}
        </span>
      </span>
      {place && (
        <Button
          size="icon"
          variant="secondary"
          disabled={added}
          aria-label={
            added
              ? t("{name} ya está en tu plan", { name: place.name })
              : t("Sumar {name} al plan a las {time}", { name: place.name, time: props.time })
          }
          className="size-8 rounded-full"
          onClick={() => void plan?.add(place, props.time)}
        >
          {added ? <CheckIcon className="text-brand size-4" /> : <PlusIcon className="size-4" />}
        </Button>
      )}
    </div>
  )
}

/** Lo que el Timeline comparte con sus paradas: qué lugares ya quedaron en el plan. */
const TimelineContext = createContext<{
  added: ReadonlySet<string>
  add: (place: GenUiPlace, time: string, opts?: { quiet?: boolean }) => Promise<boolean>
} | null>(null)

type StopNode = { typeName?: string; props?: { time?: unknown; placeId?: unknown } }

const Timeline: ComponentRenderer<{ stops: unknown[] }> = ({ props, renderNode }) => {
  const { data, addToPlan } = useEnv()
  const t = useT()
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const plan = useMemo(
    () => ({
      added,
      add: async (place: GenUiPlace, time: string, opts?: { quiet?: boolean }) => {
        const ok = await addToPlan(place, time, opts)
        if (ok) setAdded((prev) => new Set(prev).add(place.id))
        return ok
      },
    }),
    [added, addToPlan]
  )
  // Las paradas que son lugares (las fijas del itinerario ya están en el plan).
  const placeStops = (props.stops as StopNode[]).flatMap((node) => {
    const place = typeof node?.props?.placeId === "string" ? data.places[node.props.placeId] : undefined
    const time = typeof node?.props?.time === "string" ? node.props.time : null
    return place && time ? [{ place, time }] : []
  })
  const pending = placeStops.filter((s) => !added.has(s.place.id))

  const addAll = async () => {
    setAdding(true)
    let count = 0
    for (const stop of pending) if (await plan.add(stop.place, stop.time, { quiet: true })) count++
    setAdding(false)
    if (count > 0) toast.success(count === 1 ? t("Sumé 1 parada a tu día.") : t("Sumé {n} paradas a tu día.", { n: count }))
  }

  return (
    <TimelineContext.Provider value={plan}>
      <div className="bg-card rounded-[18px] px-3.5 pt-3">
        {props.stops.map((stop, i) => (
          <div key={i} className="animate-in fade-in slide-in-from-left-2 fill-mode-both duration-500" style={{ animationDelay: `${i * 60}ms` }}>
            {renderNode(stop)}
          </div>
        ))}
        {placeStops.length > 1 && (
          <div className="border-border -mx-3.5 border-t px-3.5 py-2.5">
            <Button
              size="sm"
              className="h-9 w-full rounded-full"
              disabled={adding || pending.length === 0}
              aria-busy={adding}
              onClick={() => void addAll()}
            >
              {pending.length === 0 ? (
                <>
                  <CheckIcon className="size-4" />
                  {t("Todo en tu día")}
                </>
              ) : (
                <>
                  {adding ? <LoaderCircleIcon className="size-4 animate-spin" /> : <CalendarPlusIcon className="size-4" />}
                  {t("Sumar todo a mi día")}
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </TimelineContext.Provider>
  )
}

const Weather: ComponentRenderer<Props<"Weather">> = () => {
  const { data } = useEnv()
  if (!data.weather) return null
  return (
    <span className="bg-card inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-[13px]">
      <CloudSunIcon className="text-brand size-4" />
      {data.weather}
    </span>
  )
}

/** Respaldo sin red: la voz del sistema (robótica, pero mejor que nada). */
function speakWithSystem(text: string, lang: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = lang
  utterance.rate = 0.9
  window.speechSynthesis.speak(utterance)
}

/** Audio de ElevenLabs por frase, para no pedirlo de nuevo al tocar otra vez. */
const phraseAudio = new Map<string, string>()

async function phraseAudioUrl(text: string, lang: string): Promise<string> {
  const key = `${lang}|${text}`
  const hit = phraseAudio.get(key)
  if (hit) return hit
  const res = await fetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang }),
  })
  if (!res.ok) throw new Error(`tts ${res.status}`)
  const url = URL.createObjectURL(await res.blob())
  phraseAudio.set(key, url)
  return url
}

/** Decir una frase en voz alta (ElevenLabs, o la voz del sistema si falla). */
function useSpeak() {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle")
  const play = async (text: string, lang: string) => {
    if (state !== "idle") return
    setState("loading")
    try {
      const audio = new Audio(await phraseAudioUrl(text, lang))
      audio.onended = () => setState("idle")
      audio.onerror = () => setState("idle")
      await audio.play()
      setState("playing")
    } catch {
      speakWithSystem(text, lang)
      setState("idle")
    }
  }
  return { state, play }
}

const Phrase: ComponentRenderer<Props<"Phrase">> = () => {
  const { data } = useEnv()
  const t = useT()
  const { state, play: speak } = useSpeak()
  const phrase = data.phrase
  if (!phrase) return null
  const play = () => speak(phrase.text, phrase.lang)

  return (
    <article className="bg-card flex flex-col gap-2 rounded-[22px] p-4">
      <p className="text-[22px] leading-tight font-semibold text-pretty" lang={phrase.lang}>
        {phrase.text}
      </p>
      {phrase.pronunciation && <p className="text-brand text-[15px] italic">{phrase.pronunciation}</p>}
      <p className="text-muted-foreground text-[14px]">{phrase.translation}</p>
      <Button
        size="sm"
        className="mt-1 h-10 self-start rounded-full px-4"
        onClick={() => void play()}
        aria-busy={state === "loading"}
      >
        {state === "loading" ? <LoaderCircleIcon className="size-4 animate-spin" /> : <Volume2Icon className={cn("size-4", state === "playing" && "animate-pulse")} />}
        {t("Decilo por mí")}
      </Button>
    </article>
  )
}

const Story: ComponentRenderer<Props<"Story">> = () => {
  const { data } = useEnv()
  const story = data.story
  if (!story || (story.facts.length === 0 && !story.anecdote)) return null
  return (
    <article className="bg-card flex flex-col gap-3 rounded-[22px] p-4">
      <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[12px] font-semibold tracking-wide uppercase">
        <BookOpenIcon className="size-3.5" />
        {story.subject}
      </span>
      {story.facts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {story.facts.map((fact, i) => (
            <li key={i} className="flex gap-2.5 text-[15px] leading-snug">
              <span className="bg-brand mt-[7px] size-1.5 shrink-0 rounded-full" />
              {fact}
            </li>
          ))}
        </ul>
      )}
      {story.anecdote && (
        <p className="border-brand/40 bg-muted/60 rounded-r-xl border-l-[3px] px-3 py-2 text-[14px] leading-snug italic">
          {story.anecdote}
        </p>
      )}
    </article>
  )
}

const SEEN_KIND: Record<NonNullable<GenUiData["seen"]>["kind"], string> = { lugar: "Estás frente a", obra: "Esto es", otro: "Esto es" }

const Seen: ComponentRenderer<Props<"Seen">> = () => {
  const { data, ask, addToPlan } = useEnv()
  const t = useT()
  const seen = data.seen
  const place = seen?.placeId ? (data.places[seen.placeId] ?? null) : null
  if (!seen) return null
  const photo = seen.photoUrl ?? place?.photoUrl ?? null
  return (
    <article className="bg-card overflow-hidden rounded-[22px]">
      {photo && (
        <div className="relative h-48">
          {/* La foto del viajero (blob:) o la de Google: <img> y no next/image. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="" className="absolute inset-0 size-full object-cover" />
          <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/40 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
            <CameraIcon className="size-3" />
            {t("Tu foto")}
          </span>
        </div>
      )}
      <div className="flex flex-col gap-1.5 p-3.5">
        <span className="text-muted-foreground text-[13px]">{t(SEEN_KIND[seen.kind])}</span>
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 className="text-[20px] leading-tight font-semibold">{seen.name}</h3>
            {seen.where && <span className="text-muted-foreground text-[13px]">{t("En {where}", { where: seen.where })}</span>}
            {place && <PlaceMeta place={place} walk={seen.kind !== "lugar"} />}
          </div>
          {place && <CategoryIcon category={place.category} className="size-10 shrink-0" />}
        </div>
        {seen.description && <p className="text-[14px] leading-snug">{seen.description}</p>}
        {/* Si estás frente al lugar, "Llevame" no tiene sentido: solo sumarlo al plan. */}
        {place && (
          <div className={cn("mt-1.5 grid gap-2", seen.kind === "lugar" ? "grid-cols-1" : "grid-cols-2")}>
            {seen.kind !== "lugar" && (
              <Button size="sm" className="h-9 rounded-full" onClick={() => ask(`Llevame a ${place.name}`, [place.id])}>
                <NavigationIcon className="size-3.5" />
                {t("Llevame")}
              </Button>
            )}
            <Button size="sm" variant="secondary" className="h-9 rounded-full" onClick={() => void addToPlan(place)}>
              <CalendarPlusIcon className="size-3.5" />
              {t("Al plan")}
            </Button>
          </div>
        )}
      </div>
    </article>
  )
}

/** Las etiquetas de un plato: nombre visible e ícono. */
const MENU_TAG_VIEW: Record<MenuTag, { label: string; icon: typeof LeafIcon }> = {
  vegetariano: { label: "Vegetariano", icon: LeafIcon },
  vegano: { label: "Vegano", icon: SproutIcon },
  picante: { label: "Picante", icon: FlameIcon },
  "frutos secos": { label: "Frutos secos", icon: NutIcon },
  gluten: { label: "Gluten", icon: WheatIcon },
  cerdo: { label: "Cerdo", icon: BeefIcon },
  mariscos: { label: "Mariscos", icon: ShellIcon },
  carne: { label: "Carne", icon: BeefIcon },
  pescado: { label: "Pescado", icon: FishIcon },
  alcohol: { label: "Alcohol", icon: WineIcon },
  postre: { label: "Postre", icon: CakeSliceIcon },
}

function DishRow({ dish, lang, open, onToggle }: { dish: MenuDish; lang: string; open: boolean; onToggle: () => void }) {
  const t = useT()
  const { state, play } = useSpeak()
  return (
    <li className={cn("border-border border-t first:border-t-0", dish.fit === "avoid" && "opacity-70")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="hover:bg-muted/50 flex w-full cursor-pointer items-start gap-3 px-3.5 py-2.5 text-left transition-colors"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-snug font-semibold">{dish.translation}</span>
          {dish.original !== dish.translation && (
            <span className="text-muted-foreground block text-[13px] italic" lang={lang}>
              {dish.original}
            </span>
          )}
          {(dish.tags.length > 0 || dish.why) && (
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              {dish.why && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    dish.fit === "good" ? "bg-[#34C759]/12 text-[#248A3D]" : "bg-[#FF3B30]/10 text-[#D70015]"
                  )}
                >
                  {dish.fit === "good" ? <SparklesIcon className="size-3" /> : <BanIcon className="size-3" />}
                  {dish.why}
                </span>
              )}
              {dish.tags.map((tag) => {
                const view = MENU_TAG_VIEW[tag]
                const Icon = view.icon
                return (
                  <span key={tag} className="bg-muted text-muted-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                    <Icon className="size-3" />
                    {t(view.label)}
                  </span>
                )
              })}
            </span>
          )}
        </span>
        {dish.price && <span className="shrink-0 text-[14px] font-semibold tabular-nums">{dish.price}</span>}
      </button>
      {open && (
        <div className="animate-in fade-in slide-in-from-top-1 flex flex-col gap-2 px-3.5 pb-3 duration-300">
          {dish.description && <p className="text-[14px] leading-snug">{dish.description}</p>}
          <div className="bg-muted/70 flex flex-col gap-2 rounded-2xl p-3">
            <span className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">{t("Para pedirlo")}</span>
            <p className="text-[18px] leading-tight font-semibold text-pretty" lang={lang}>
              {dish.order}
            </p>
            <Button size="sm" className="h-9 self-start rounded-full px-4" aria-busy={state === "loading"} onClick={() => void play(dish.order, lang)}>
              {state === "loading" ? (
                <LoaderCircleIcon className="size-4 animate-spin" />
              ) : (
                <Volume2Icon className={cn("size-4", state === "playing" && "animate-pulse")} />
              )}
              {t("Pedilo por mí")}
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

const Menu: ComponentRenderer<Props<"Menu">> = () => {
  const { data } = useEnv()
  const t = useT()
  const uiLang = useUiLang()
  const menu = data.menu
  // El primero de los recomendados arranca abierto: el pedido a un toque.
  const [openId, setOpenId] = useState<string | null>(() => menu?.dishes.find((d) => d.fit === "good")?.id ?? null)
  if (!menu || menu.dishes.length === 0) return null
  const picks = menu.dishes.filter((d) => d.fit === "good")
  const rest = menu.dishes.filter((d) => d.fit !== "good")
  const avoid = menu.dishes.filter((d) => d.fit === "avoid").length
  let language: string | null = null
  try {
    language = new Intl.DisplayNames([intlLocale(uiLang)], { type: "language" }).of(menu.lang.split("-")[0]) ?? null
  } catch {
    language = null
  }
  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id))
  return (
    <article className="bg-card overflow-hidden rounded-[22px]" aria-label={t("La carta")}>
      <header className="flex items-center gap-3 px-3.5 pt-3.5 pb-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#FF9500] text-white">
          <UtensilsIcon className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] leading-tight font-semibold">{menu.restaurant ?? t("La carta")}</span>
          <span className="text-muted-foreground text-[13px]">
            {[
              language && t("Traducida del {language}", { language }),
              t("{n} platos", { n: menu.dishes.length }),
              avoid > 0 && t("{n} no van con vos", { n: avoid }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      </header>
      {picks.length > 0 && (
        <section className="mx-2 mb-2 overflow-hidden rounded-[16px] bg-[#34C759]/[0.07]">
          <h4 className="flex items-center gap-1.5 px-3.5 pt-2.5 text-[12px] font-semibold tracking-wide text-[#248A3D] uppercase">
            <SparklesIcon className="size-3.5" />
            {t("Para vos")}
          </h4>
          <ul>
            {picks.map((d) => (
              <DishRow key={d.id} dish={d} lang={menu.lang} open={openId === d.id} onToggle={() => toggle(d.id)} />
            ))}
          </ul>
        </section>
      )}
      <ul className="border-border border-t">
        {rest.map((d) => (
          <DishRow key={d.id} dish={d} lang={menu.lang} open={openId === d.id} onToggle={() => toggle(d.id)} />
        ))}
      </ul>
    </article>
  )
}

const Day: ComponentRenderer<Props<"Day">> = () => {
  const { data, ask, setItemStatus } = useEnv()
  const t = useT()
  // Lo que marcó en esta pantalla, sin esperar a que vuelva a pedirla.
  const [marked, setMarked] = useState<Partial<Record<string, "planned" | "done">>>({})
  const day = data.day
  if (!day) return null
  if (day.items.length === 0)
    return (
      <div className="bg-card text-muted-foreground flex items-center gap-2 rounded-[18px] px-3.5 py-3 text-[14px]">
        <CalendarIcon className="size-4" />
        {t("Nada agendado para hoy.")}
      </div>
    )
  const statusOf = (item: GenUiDayItem): GenUiDayItem["status"] => marked[item.id] ?? item.status
  // Lo que sigue: el del server, o si ya lo marcó hecho, el próximo pendiente después de ese.
  const from = Math.max(0, day.items.findIndex((i) => i.id === day.nextId))
  const nextId = day.nextId ? (day.items.slice(from).find((i) => statusOf(i) === "planned" || statusOf(i) === "in_progress")?.id ?? null) : null
  return (
    <ol className="bg-card overflow-hidden rounded-[22px]" aria-label={t("Tu día")}>
      {day.items.map((item, i) => {
        const status = statusOf(item)
        const done = status === "done"
        const next = item.id === nextId
        const toggle = async () => {
          if (!setItemStatus) return
          const to = done ? "planned" : "done"
          setMarked((m) => ({ ...m, [item.id]: to }))
          if (!(await setItemStatus(item.id, item.title, to)))
            setMarked((m) => ({ ...m, [item.id]: undefined }))
        }
        return (
          <li
            key={item.id}
            className={cn(
              "animate-in fade-in slide-in-from-left-2 fill-mode-both flex items-start gap-3 px-3.5 py-3 duration-500",
              i > 0 && "border-border border-t",
              next && "bg-brand/[0.06]",
              status === "skipped" && "opacity-50"
            )}
            style={{ animationDelay: `${i * 50}ms` }}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={done}
              aria-label={done ? t("{title}: hecho", { title: item.title }) : t("Marcar {title} como hecho", { title: item.title })}
              disabled={!setItemStatus || status === "skipped"}
              onClick={() => void toggle()}
              className={cn(
                "mt-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition-colors",
                done ? "border-[#34C759] bg-[#34C759] text-white" : "border-muted-foreground/35 hover:border-[#34C759]"
              )}
            >
              {done && <CheckIcon className="size-3.5" strokeWidth={3} />}
            </button>
            <span className="w-11 shrink-0 pt-0.5 text-[14px] font-semibold tabular-nums">{item.time}</span>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[15px] leading-snug", done && "text-muted-foreground line-through")}>{t(item.title)}</span>
              <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                {next && <span className="text-brand font-semibold">{t("Lo que sigue")}</span>}
                {item.endTime && <span className="tabular-nums">{t("hasta las {time}", { time: item.endTime })}</span>}
                {item.locked && (
                  <span className="inline-flex items-center gap-1">
                    <LockIcon className="size-3" />
                    {t("Reserva")}
                  </span>
                )}
                {item.byPolo && (
                  <span className="text-brand inline-flex items-center gap-1">
                    <SparklesIcon className="size-3" />
                    {t("Lo sumó Polo")}
                  </span>
                )}
                {item.by && <span>{t("Lo sumó {name}", { name: item.by })}</span>}
              </span>
            </span>
            {item.placeId && (status === "planned" || status === "in_progress") && (
              <Button
                size="sm"
                variant="secondary"
                className="h-8 shrink-0 rounded-full px-3"
                aria-label={t("Llevame a {name}", { name: item.title })}
                onClick={() => ask(`Llevame a ${item.title}`, [item.placeId!])}
              >
                <NavigationIcon className="size-3.5" />
                {t("Ir")}
              </Button>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** Chips con los próximos pedidos que propone el modelo: tocar uno arma la pantalla siguiente. */
const Refine: ComponentRenderer<Props<"Refine">> = ({ props }) => {
  const { followUp } = useEnv()
  const t = useT()
  const options = [...new Set(props.options.map((o) => o.trim()).filter(Boolean))].slice(0, 3)
  if (options.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2 pt-0.5" role="group" aria-label={t("Seguir con")}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => followUp(option)}
          className="bg-card hover:bg-muted border-border inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors"
        >
          <SparklesIcon className="text-brand size-3.5" />
          {option}
        </button>
      ))}
    </div>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cada renderer tipa sus props; el registro los guarda juntos
const renderers: Record<GenUiComponentName, ComponentRenderer<any>> = {
  Screen,
  Say,
  PlaceHero,
  PlaceList,
  RouteMap,
  Compare,
  Stop,
  Timeline,
  Weather,
  Phrase,
  Story,
  Seen,
  Menu,
  Day,
  Refine,
}

/** Biblioteca del cliente: mismos nombres y esquemas que el prompt del server. */
export const genUiLibrary = buildGenUiLibrary(renderers)
