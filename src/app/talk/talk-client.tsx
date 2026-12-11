"use client"

import {
  CalendarClockIcon,
  CameraIcon,
  LanguagesIcon,
  MapIcon,
  MapPinIcon,
  MicIcon,
  MicOffIcon,
  PhoneOffIcon,
  SparklesIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react"
import dynamic from "next/dynamic"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { addItem, setItemStatus as saveItemStatus } from "@/app/itinerary/actions"
import { GenUiPanel } from "@/components/genui/genui-panel"

import { useT, useUiLang } from "@/components/i18n/lang-provider"
import { Joystick } from "@/components/location/joystick"
import { useLocation } from "@/components/location/location-provider"
import type { MapPlace, MapStop } from "@/components/location/map-view"
import { PlaceNotification } from "@/components/rumbo/place-notification"
import { ScrollFade } from "@/components/rumbo/scroll-fade"
import { CameraSheet } from "@/components/camera/camera-sheet"
import { TalkMenu } from "@/components/nav/talk-menu"
import { TranslatorTips, type TipScan } from "@/components/translate/translator-tips"
import { TranslatorPanel } from "@/components/translate/translator-panel"
import { MicWave } from "@/components/rumbo/mic-wave"
import { TALK_STATUS_IDLE, VoiceStage } from "@/components/rumbo/voice-stage"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Spinner } from "@/components/ui/spinner"
import { useGenUi } from "@/hooks/use-genui"
import { useMenuReader } from "@/hooks/use-menu-reader"
import { usePhotoLookup, type PhotoMatch } from "@/hooks/use-photo-lookup"
import { useRealtimeCall, type CameraMode } from "@/hooks/use-realtime-call"
import type { CallState, PlaceCard } from "@/hooks/voice-session-types"
import { clientNow, useClock } from "@/hooks/use-clock"
import type { FoundTip } from "@/app/api/translate/tips/route"
import { distanceMeters } from "@/lib/geo"
import { followUpPlaceIds } from "@/lib/genui/context"
import type { GenUiMenu, GenUiPlace, GenUiRequest } from "@/lib/genui/types"
import { addMinutesIso, zonedDateKey, zonedTimeToIso, zonedTimeValue } from "@/lib/time/zoned"
import type { LocalTipView } from "@/lib/tips/view"
import { LANGUAGES, type Lang } from "@/lib/translate/config"
import type { Utterance } from "@/lib/translate/utterances"
import { intlLocale, type T } from "@/lib/i18n/shared"
import { cn } from "@/lib/utils"

// Google Maps usa `window`: solo en el cliente.
const MapView = dynamic(() => import("@/components/location/map-view"), {
  ssr: false,
  loading: () => <div className="bg-muted size-full animate-pulse" />,
})

/** Más lejos que esto, la tarjeta no dice el nombre de un lugar cercano. */
const NEAR_PLACE_MAX_M = 600

/** Botones de arriba: blancos translúcidos con sombra, para que se lean sobre el glow azul. */
const GLASS_BUTTON =
  "size-10 rounded-full bg-white/85 text-foreground shadow-[0_2px_12px_rgba(0,0,0,0.12)] backdrop-blur-md hover:bg-white"

const STATUS_LABEL: Record<CallState, string> = {
  off: TALK_STATUS_IDLE,
  connecting: "Conectando…",
  listening: "Te escucho",
  thinking: "Pensando…",
  talking: "Hablando · podés interrumpir",
}

interface TalkClientProps {
  location: { city: string; timeZone: string; localLang: Lang }
  nextCommitment: { title: string; startsAt: string } | null
  places: PlaceCard[]
  mapPlaces: MapPlace[]
  stops: MapStop[]
}

export function TalkClient({ location, nextCommitment, places, mapPlaces, stops }: TalkClientProps) {
  // La ubicación en vivo (joystick o GPS) llega a la llamada: tools y avisos de movimiento.
  const { position, heading, teleport, source } = useLocation()
  const t = useT()
  const positionRef = useRef(position)
  useEffect(() => {
    positionRef.current = position
  }, [position])
  const genui = useGenUi(useCallback(() => positionRef.current, []))
  const showScreen = genui.show
  const clearScreen = genui.clear
  // La pantalla la maneja la llamada: muestra los lugares del último tool del agente o se vacía.
  const onScreen = useCallback(
    (screen: { request: string; placeIds: string[] } | null) => (screen ? void showScreen(screen) : clearScreen()),
    [showScreen, clearScreen]
  )
  // El agente abre el traductor (open_translator): lo hace el mismo botón de "Traducir".
  const openTranslatorRef = useRef<() => void>(() => undefined)
  const onOpenTranslator = useCallback(() => openTranslatorRef.current(), [])
  // El agente abre la cámara (open_camera): para leer una carta o ver qué es algo.
  const openCameraRef = useRef<(mode: CameraMode) => void>(() => {})
  const onOpenCamera = useCallback((mode: CameraMode) => openCameraRef.current(mode), [])
  const call = useRealtimeCall(places, position, onScreen, onOpenTranslator, onOpenCamera)
  const { note, say } = call

  // Lo que el viajero toca en la pantalla también se lo contamos al agente: es uno solo.
  const ask = useCallback(
    (request: string, placeIds: string[]) => {
      void showScreen({ request, placeIds })
      note(`En la pantalla, el viajero tocó: "${request}". Ya se le está mostrando; si habla de eso, seguí desde ahí.`)
    },
    [showScreen, note]
  )
  const addToPlan = useCallback(
    async (place: GenUiPlace, time?: string, opts?: { quiet?: boolean }): Promise<boolean> => {
      // La hora de la parada (Timeline) si la pantalla propone una; si no, la próxima media hora.
      const slot = time && /^\d{2}:\d{2}$/.test(time) ? time : nextHalfHour(location.timeZone)
      const startsAt = zonedTimeToIso(zonedDateKey(clientNow(), location.timeZone), slot, location.timeZone)
      const res = await addItem({
        title: null,
        placeId: place.id,
        startsAt,
        endsAt: addMinutesIso(startsAt, place.visitMinutes),
        notes: null,
        source: "agent",
        sourceRef: null,
        locked: null,
      })
      if (!res.ok) {
        toast.error(t(res.error))
        return false
      }
      if (!opts?.quiet) toast.success(t("{name} quedó en tu plan a las {time}.", { name: place.name, time: slot }))
      note(`Desde la pantalla, el viajero agregó "${place.name}" a su plan de hoy a las ${slot}.`)
      return true
    },
    [location.timeZone, note, t]
  )

  // Sin la voz: un chip (o "probá sin micrófono") pide la pantalla con los lugares de la pantalla
  // actual y los de cerca, y el modelo elige cuáles mostrar.
  const nearbyIds = useMemo(() => places.map((p) => p.id), [places])
  const screenIdsRef = useRef<string[]>([])
  useEffect(() => {
    screenIdsRef.current = genui.screen?.data ? Object.keys(genui.screen.data.places) : []
  }, [genui.screen?.data])
  const showWithoutVoice = useCallback(
    (request: string) =>
      void (DAY_REQUEST.test(request)
        ? showScreen({ request, placeIds: [], day: true })
        : showScreen({ request, placeIds: followUpPlaceIds(screenIdsRef.current, nearbyIds, MAX_SCREEN_PLACES), candidates: true })),
    [showScreen, nearbyIds]
  )
  // Marcar hecha una actividad desde la pantalla del día: se guarda y el agente se entera.
  const setItemStatus = useCallback(
    async (id: string, title: string, status: "planned" | "done") => {
      const res = await saveItemStatus(id, status)
      if (!res.ok) {
        toast.error(t(res.error))
        return false
      }
      note(status === "done" ? `En la pantalla, el viajero marcó "${title}" como hecho.` : `En la pantalla, el viajero volvió a poner "${title}" como pendiente.`)
      return true
    },
    [note, t]
  )
  // Un chip de Refine: con la llamada abierta es como decírselo a Polo (contesta y arma la
  // pantalla, uno solo); sin llamada, la pantalla se arma igual.
  const followUp = useCallback(
    (request: string) => {
      if (!say(request)) showWithoutVoice(request)
    },
    [say, showWithoutVoice]
  )

  // Modo traductor: la charla con alguien del lugar pasa por acá, y lo que recomienda
  // se muestra en la pantalla y le llega al agente (es uno solo).
  const [translating, setTranslating] = useState(false)
  /** Lo que recomendaron las personas locales en esta pantalla (cards de B-5). */
  const [localTips, setLocalTips] = useState<LocalTipView[]>([])
  /** Si se está revisando lo que dijo la persona local, y qué salió la última vez. */
  const [tipScan, setTipScan] = useState<TipScan>({ pending: 0, last: null, lastId: 0 })
  const { micMuted, setMicMuted } = call
  const mutedForTranslatorRef = useRef(false)
  const openTranslator = useCallback(() => {
    // El agente no tiene que escuchar (ni contestar) la charla traducida.
    mutedForTranslatorRef.current = !micMuted
    if (!micMuted) setMicMuted(true)
    setTranslating(true)
  }, [micMuted, setMicMuted])
  useEffect(() => {
    openTranslatorRef.current = openTranslator
  }, [openTranslator])
  const closeTranslator = useCallback(() => {
    setTranslating(false)
    // Las recomendaciones se ven solo durante la charla: al salir del traductor se van de
    // la pantalla (quedan guardadas y siguen avisando al pasar cerca).
    setLocalTips([])
    setTipScan({ pending: 0, last: null, lastId: 0 })
    if (mutedForTranslatorRef.current) setMicMuted(false)
    mutedForTranslatorRef.current = false
  }, [setMicMuted])

  // "¿Qué estoy viendo?": la foto se muestra en pantalla y el agente queda sabiendo qué es
  // (si la llamada no está abierta, se lo cuenta al abrirla).
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraMode, setCameraMode] = useState<CameraMode>("look")
  useEffect(() => {
    openCameraRef.current = (mode) => {
      setCameraMode(mode)
      setCameraOpen(true)
    }
  }, [])
  const onPhotoMatch = useCallback(
    ({ name, kind, where, description, place, photoUrl }: PhotoMatch) => {
      void showScreen({
        request: `Lo que estás viendo: ${name}`,
        placeIds: place ? [place.id] : [],
        seen: { name, kind, where, description, placeId: place?.id ?? null, photoUrl },
      })
      const about = description ? ` (${description})` : ""
      // Le había dicho que la estaba mirando: ahora cuenta qué es, sin que se lo pregunten.
      note(
        (kind === "lugar"
          ? `Llegó el análisis de la foto que sacó el viajero con la cámara: está frente a ${name}${about}. Ya se muestra en la pantalla. ` +
              `Si pregunta dónde está, decile que está frente a ${name}; no hables de distancias ni de cuánto le queda. Si pregunta por "esto", "acá" o "lo de la foto", es ${name}. Si pide la historia o más datos, llamá a place_facts con ${name}.`
          : `El viajero le sacó una foto a ${kind === "obra" ? "una obra" : "algo"}: ${name}${about}${where ? `, en ${where}` : ""}. Ya se muestra en la pantalla. ` +
              `Si pregunta qué es o por "esto" o "lo de la foto", hablá de ${name}, no del edificio. Si pide la historia o más datos, llamá a place_facts con ${name}.`) +
          ` Ahora contale en una o dos frases cortas qué es, como quien le muestra algo, y ofrecé contarle más.`,
        { keep: true, respond: true }
      )
    },
    [note, showScreen]
  )
  const photo = usePhotoLookup(
    useCallback(() => positionRef.current, []),
    onPhotoMatch,
    useMemo(
      () => ({
        // Apenas sale la foto: el agente avisa que la está mirando (el análisis tarda unos segundos).
        onStart: () =>
          note(
            "El viajero acaba de sacar una foto con la cámara y la estoy analizando: tarda unos segundos. " +
              'Decile solo eso en una frase corta (por ejemplo "Dame un segundo, estoy mirando la foto"). Todavía no sabés qué hay: no adivines ni describas nada.',
            { respond: true }
          ),
        onFail: (reason: string) =>
          note(
            `No se pudo saber qué hay en la foto (${reason}). Decíselo en una frase y sugerí sacar otra, más de frente y con el lugar o la obra entera.`,
            { respond: true }
          ),
      }),
      [note]
    )
  )

  // La carta: la pantalla la muestra (Menu) y el agente recomienda en voz con lo mismo.
  const onMenu = useCallback(
    (menu: GenUiMenu) => {
      void showScreen({ request: "Leé la carta que fotografió", placeIds: [], menu })
      const picks = menu.dishes.filter((d) => d.fit === "good")
      const avoid = menu.dishes.filter((d) => d.fit === "avoid")
      const dish = (d: GenUiMenu["dishes"][number]) => `${d.original} (${d.translation}${d.price ? `, ${d.price}` : ""})`
      note(
        `Llegó la carta que fotografió el viajero${menu.restaurant ? ` (${menu.restaurant})` : ""}; ya se muestra en la pantalla, traducida. ` +
          `Platos: ${menu.dishes.map(dish).join("; ")}. ` +
          (picks.length ? `Le convienen: ${picks.map((d) => `${d.original} (${d.why ?? ""})`).join("; ")}. ` : "") +
          (avoid.length ? `No van con su dieta: ${avoid.map((d) => `${d.original} (${d.why ?? ""})`).join("; ")}. ` : "") +
          "Recomendale un plato en una o dos frases cortas y decile que tocando un plato en la pantalla ve cómo pedirlo y se lo dice en voz alta. Si pregunta por otro plato, usá estos datos; no inventes platos ni precios.",
        { keep: true, respond: true }
      )
    },
    [note, showScreen]
  )
  const menuReader = useMenuReader(
    useCallback(() => positionRef.current, []),
    onMenu,
    useMemo(
      () => ({
        onStart: () =>
          note("El viajero le sacó una foto a una carta y la estoy leyendo: tarda unos segundos. Decile solo eso en una frase corta.", { respond: true }),
        onFail: (reason: string) => note(`No se pudo leer la carta (${reason}). Decíselo en una frase y sugerí otra foto, de frente y con luz.`, { respond: true }),
      }),
      [note]
    )
  )

  const onTurn = useCallback(
    async (turn: Utterance, recent: Utterance[], conversationId: string, theirLang: Lang) => {
      const said = turn.translated || turn.original
      note(
        turn.speaker === "me"
          ? `Con el traductor, el viajero le dijo a una persona local: "${turn.original || said}". No respondas: estás escuchando.`
          : `Con el traductor, una persona local (en ${LANGUAGES[theirLang]}) dijo: "${said}". No respondas: estás escuchando.`
      )
      if (turn.speaker !== "them") return

      setTipScan((s) => ({ ...s, pending: s.pending + 1 }))
      const res = await fetch("/api/translate/tips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          theirLang,
          location: positionRef.current,
          turns: recent.map(({ speaker, original, translated }) => ({
            speaker,
            original,
            translated,
          })),
        }),
      }).catch(() => null)
      const body = (await res?.json().catch(() => null)) as {
        success: boolean
        data?: { tips: FoundTip[] }
      } | null
      const tips = body?.data?.tips ?? []
      const result: TipScan["last"] = !body?.success ? "error" : tips.length > 0 ? "found" : "none"
      setTipScan((s) => ({ pending: Math.max(0, s.pending - 1), last: result, lastId: s.lastId + 1 }))
      if (tips.length === 0) return

      // Cada recomendación es una card (B-5), la más nueva arriba.
      setLocalTips((prev) => [...tips.filter((t) => !prev.some((p) => p.id === t.id)).reverse(), ...prev])
      const summary = tips.map((t) => `${t.placeName} (${t.what.replace(/\.$/, "")})`).join("; ")
      note(`La persona local recomendó: ${summary}. Ya se muestra en la pantalla. Quedó guardado; si después pregunta, retomalo.`)
    },
    [note]
  )

  // Lo que el viajero hace con una recomendación también le llega al agente.
  const onTipChange = useCallback(
    (tip: LocalTipView) => {
      setLocalTips((prev) => prev.map((t) => (t.id === tip.id ? tip : t)))
      if (tip.status === "in_plan") note(`Desde la pantalla, el viajero sumó a su plan "${tip.placeName}", que le recomendó la persona local.`)
      if (tip.status === "dismissed") note(`El viajero descartó la recomendación de "${tip.placeName}": no se la vuelvas a sugerir.`)
    },
    [note]
  )
  const onTipGo = useCallback((tip: LocalTipView) => tip.placeId && ask(`Llevame a ${tip.placeName}`, [tip.placeId]), [ask])

  // Solo en desarrollo: probar la UI generativa sin micrófono (window.rumboShow("llevame al Picasso"),
  // o un pedido completo con lugares, historia, foto o frase).
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return
    const w = window as unknown as { rumboShow?: (request: string | GenUiRequest) => void }
    w.rumboShow = (request) => void showScreen(typeof request === "string" ? { request, placeIds: [] } : request)
    return () => {
      delete w.rumboShow
    }
  }, [showScreen])
  const now = useNow()
  // Arranca mínima: el mapa se abre con el botón de arriba.
  const [showMap, setShowMap] = useState(false)
  // Cuando llega una pantalla generada, el mapa se cierra para darle lugar.
  const screenId = genui.screen?.id
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- responde a una pantalla nueva que llega por streaming
    if (screenId) setShowMap(false)
  }, [screenId])
  // Next guarda esta pantalla oculta al navegar (cacheComponents). Al volver con la llamada
  // cortada arranca limpia: blob en el medio y "Tocá para empezar a hablar", no lo de la charla anterior.
  const callStateRef = useRef(call.state)
  useLayoutEffect(() => {
    callStateRef.current = call.state
  })
  const { clearPlaces } = call
  const { clear: clearGenUi } = genui
  useLayoutEffect(() => {
    if (callStateRef.current !== "off") return
    clearPlaces()
    clearGenUi()
    setShowMap(false)
  }, [clearPlaces, clearGenUi])

  const active = call.state !== "off"
  const hasPlaces = call.places.length > 0 || genui.screen !== null

  const placeName = useMemo(() => {
    const [closest] = [...mapPlaces].sort((a, b) => distanceMeters(position, a) - distanceMeters(position, b))
    return closest && distanceMeters(position, closest) <= NEAR_PLACE_MAX_M
      ? t("Cerca de {name}", { name: closest.name })
      : t("Sin lugares cargados cerca")
  }, [mapPlaces, position, t])

  return (
    <main className="relative flex h-dvh flex-col overflow-hidden">
      {/* Solo el menú y el mapa, flotando: se tienen que ver sobre el glow. */}
      <header className="animate-in fade-in absolute inset-x-0 top-0 z-30 mx-auto duration-500 flex w-full max-w-md items-center justify-between px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <TalkMenu buttonClassName={GLASS_BUTTON} />
        <Button
          variant="ghost"
          size="icon"
          className={cn(GLASS_BUTTON, showMap && "bg-foreground text-background hover:bg-foreground/90 hover:text-background")}
          aria-label={showMap ? t("Ocultar mapa") : t("Mostrar mapa")}
          aria-pressed={showMap}
          onClick={() => setShowMap(!showMap)}
        >
          <MapIcon className="size-5" />
        </Button>
      </header>

      {showMap && (
        <div className="animate-in fade-in slide-in-from-top-2 absolute inset-x-0 top-16 z-20 mx-auto w-full max-w-md px-4 duration-300">
          <div className="overflow-hidden rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
            <LocationCard
              location={location}
              placeName={placeName}
              nextCommitment={nextCommitment}
              now={now}
              map={
                <div className="relative h-44">
                  <MapView
                    position={position}
                    heading={heading}
                    places={mapPlaces}
                    stops={stops}
                    follow
                    onTeleport={teleport}
                    onUserPan={() => undefined}
                  />
                  {source === "mock" && <Joystick size={80} className="absolute right-2 bottom-2 z-[1000]" />}
                </div>
              }
            />
          </div>
        </div>
      )}

      {translating ? (
        <TranslatorPanel location={position} defaultTheirLang={location.localLang} onTurn={onTurn} onExit={closeTranslator}>
          <TranslatorTips tips={localTips} scan={tipScan} timeZone={location.timeZone} onChange={onTipChange} onGo={onTipGo} />
          {genui.screen && (
            <ScrollFade className="max-h-[45%] min-h-0 shrink-0">
              <div className="py-2">
                <GenUiPanel key={genui.screen.id} screen={genui.screen} ask={ask} addToPlan={addToPlan} followUp={followUp} setItemStatus={setItemStatus} />
              </div>
            </ScrollFade>
          )}
        </TranslatorPanel>
      ) : (
        <>
          {/* El blob: en el medio, o arriba como glow cuando hay recomendaciones. */}
          <VoiceStage
            state={call.state}
            inputVolumeRef={call.inputVolumeRef}
            outputVolumeRef={call.outputVolumeRef}
            glow={hasPlaces}
            status={STATUS_LABEL[call.state]}
            onStart={() => void call.start()}
            className="absolute inset-x-0 top-[30%] z-0"
          />

          {!hasPlaces && <div className="flex-1" />}

          {/* Sin micrófono (o para probar rápido): pedidos de ejemplo que arman la pantalla igual. */}
          {!hasPlaces && !active && nearbyIds.length > 0 && (
            <div className="animate-in fade-in relative z-10 mx-auto flex w-full max-w-md flex-col gap-2 px-4 duration-500">
              <span className="text-muted-foreground px-1 text-[12px] font-medium">{t("O probá sin voz")}</span>
              <div className="flex flex-wrap gap-2">
                {TRY_WITHOUT_VOICE.map((request) => (
                  <button
                    key={request}
                    type="button"
                    onClick={() => showWithoutVoice(t(request))}
                    className="bg-card hover:bg-muted border-border inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors"
                  >
                    <SparklesIcon className="text-brand size-3.5" />
                    {t(request)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {hasPlaces && (
            <ScrollFade className="relative z-10 mx-auto min-h-0 w-full max-w-md flex-1 px-4 pt-28">
              <div className="flex flex-col gap-2 py-2">
                {genui.screen ? (
                  <GenUiPanel key={genui.screen.id} screen={genui.screen} ask={ask} addToPlan={addToPlan} followUp={followUp} setItemStatus={setItemStatus} />
                ) : (
                  call.places.map((place) => <PlaceNotification key={place.id} place={place} now={now.getTime()} />)
                )}
              </div>
            </ScrollFade>
          )}

          <footer className="animate-in fade-in slide-in-from-bottom-2 relative z-10 mx-auto duration-500 w-full max-w-md px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {/* Con el blob arriba como glow ya no se ve reaccionar a tu voz: esta onda muestra si el audio llega. */}
            {active && hasPlaces && (
              <MicWave volumeRef={call.inputVolumeRef} muted={call.micMuted} className="animate-in fade-in mb-4 duration-500" />
            )}
            {active ? (
              <div className="flex items-center justify-center gap-4">
                <RoundToggle
                  on={call.micMuted}
                  onClick={() => call.setMicMuted(!call.micMuted)}
                  label={call.micMuted ? t("Activar micrófono") : t("Silenciar micrófono")}
                  icon={call.micMuted ? <MicOffIcon /> : <MicIcon />}
                />
                <ToolButton label={t("Sacar foto")} icon={<CameraIcon />} busy={photo.busy || menuReader.busy} onClick={() => setCameraOpen(true)} />
                <Button
                  onClick={call.end}
                  aria-label={t("Terminar")}
                  className="size-16 rounded-full bg-[#FF3B30] text-white hover:bg-[#FF3B30]/90"
                >
                  {call.state === "connecting" ? <Spinner className="size-6" /> : <PhoneOffIcon className="size-6" />}
                </Button>
                <ToolButton label={t("Traducir")} icon={<LanguagesIcon />} onClick={openTranslator} />
                <RoundToggle
                  on={call.speakerMuted}
                  onClick={() => call.setSpeakerMuted(!call.speakerMuted)}
                  label={call.speakerMuted ? t("Activar sonido") : t("Silenciar sonido")}
                  icon={call.speakerMuted ? <VolumeXIcon /> : <Volume2Icon />}
                />
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <Button onClick={() => void call.start()} size="lg" className="h-14 flex-1 rounded-full text-base">
                  <MicIcon className="size-5" />
                  {t("Hablar con Polo")}
                </Button>
                <ToolButton label={t("Sacar foto")} icon={<CameraIcon />} busy={photo.busy || menuReader.busy} onClick={() => setCameraOpen(true)} />
                <ToolButton label={t("Traducir")} icon={<LanguagesIcon />} onClick={openTranslator} />
              </div>
            )}
          </footer>
        </>
      )}
      <CameraSheet
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        mode={cameraMode}
        onModeChange={setCameraMode}
        onPhoto={(blob, mode) => void (mode === "menu" ? menuReader.read(blob) : photo.look(blob))}
      />
    </main>
  )
}

interface LocationCardProps extends Pick<TalkClientProps, "location" | "nextCommitment"> {
  placeName: string
  now: Date
  map: React.ReactNode
}

function LocationCard({ location, placeName, nextCommitment, now, map }: LocationCardProps) {
  const t = useT()
  const lang = useUiLang()
  const time = (d: Date) => new Intl.DateTimeFormat(intlLocale(lang), { hour: "2-digit", minute: "2-digit", timeZone: location.timeZone }).format(d)
  const details = [location.city, time(now)].filter(Boolean).join(" · ")

  return (
    <Card className="gap-0 overflow-hidden rounded-2xl py-0 shadow-none ring-0 [&>[data-slot=item]:not(:last-child)]:border-b-border">
      {map}
      <Item className="rounded-none px-4 py-3">
        <ItemMedia>
          <IconTile className="bg-brand">
            <MapPinIcon />
          </IconTile>
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="text-[15px]">{placeName}</ItemTitle>
          <ItemDescription className="text-[13px]" suppressHydrationWarning>
            {details}
          </ItemDescription>
        </ItemContent>
      </Item>
      {nextCommitment && (
        <Item className="rounded-none px-4 py-3">
          <ItemMedia>
            <IconTile className="bg-[#FF9500]">
              <CalendarClockIcon />
            </IconTile>
          </ItemMedia>
          <ItemContent>
            <ItemTitle className="text-[15px]">{t(nextCommitment.title)}</ItemTitle>
            <ItemDescription className="text-[13px]" suppressHydrationWarning>
              {time(new Date(nextCommitment.startsAt))} · {untilLabel(now, new Date(nextCommitment.startsAt), t)}
            </ItemDescription>
          </ItemContent>
        </Item>
      )}
    </Card>
  )
}

function IconTile({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={cn("flex size-9 items-center justify-center rounded-[10px] text-white [&_svg]:size-[18px]", className)}>
      {children}
    </span>
  )
}

function ToolButton({ label, icon, onClick, busy = false }: { label: string; icon: React.ReactNode; onClick: () => void; busy?: boolean }) {
  return (
    <Button
      variant="secondary"
      size="icon"
      onClick={onClick}
      disabled={busy}
      aria-label={label}
      className="bg-card size-12 shrink-0 rounded-full [&_svg]:size-5"
    >
      {busy ? <Spinner /> : icon}
    </Button>
  )
}

interface RoundToggleProps {
  on: boolean
  onClick: () => void
  label: string
  icon: React.ReactNode
}

function RoundToggle({ on, onClick, label, icon }: RoundToggleProps) {
  return (
    <Button
      variant="secondary"
      size="icon"
      onClick={onClick}
      aria-label={label}
      aria-pressed={on}
      className={cn("size-12 rounded-full bg-card [&_svg]:size-5", on && "bg-foreground text-background hover:bg-foreground/90")}
    >
      {icon}
    </Button>
  )
}

/** Igual que el máximo de lugares por pantalla de /api/genui. */
const MAX_SCREEN_PLACES = 6

/** Pedidos de ejemplo para probar la pantalla generada sin hablar. */
const TRY_WITHOUT_VOICE = ["¿Qué hay para ver cerca?", "¿Qué tengo hoy?", "Armame la tarde", "Compará los museos"]
/** Un pedido sin la voz que es sobre el plan de hoy (se muestra el día, no lugares). */
const DAY_REQUEST = /\b(my day|today's plan|what's next|itinerary)\b|qué tengo hoy|mi día|qué sigue|itinerario/i

const SLOT_MS = 30 * 60_000

/** Próxima media hora en la zona del viaje ("16:30"). */
function nextHalfHour(timeZone: string): string {
  const rounded = Math.ceil(clientNow().getTime() / SLOT_MS) * SLOT_MS
  return zonedTimeValue(new Date(rounded).toISOString(), timeZone)
}

function untilLabel(now: Date, target: Date, t: T): string {
  const minutes = Math.round((target.getTime() - now.getTime()) / 60_000)
  if (minutes <= 0) return t("ahora")
  if (minutes < 60) return t("en {m} min", { m: minutes })
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? t("en {h} h {m} min", { h: hours, m: rest }) : t("en {h} h", { h: hours })
}

/** Hora actual (simulada si hay), actualizada cada 30 s. */
function useNow(): Date {
  const { offsetMs } = useClock()
  const [realMs, setRealMs] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setRealMs(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return useMemo(() => new Date(realMs + offsetMs), [realMs, offsetMs])
}
