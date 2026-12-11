import type { LatLng } from "@/lib/geo"

/** Lugar con todo lo que necesitan los componentes generativos (lo calcula el server). */
export type GenUiPlace = {
  id: string
  name: string
  category: string
  tags: string[]
  description: string | null
  rating: number | null
  walkMinutes: number
  visitMinutes: number
  lat: number
  lng: number
  /** Foto principal de Google (vía /api/places/photo), o null. */
  photoUrl: string | null
  /** De Google Place Details; null si no se sabe (lugares sin id de Google). */
  openNow: boolean | null
  hoursToday: string | null
  /** Hora de cierre del tramo de ahora ("18:00") y cuánto falta. null si no abre o no se sabe. */
  closesAt: string | null
  closesInMinutes: number | null
}

/** Datos de guía de place_facts, para contarlos también en pantalla. */
export type GenUiStory = { subject: string; facts: string[]; anecdote: string | null }

/** Lo que reconoció la cámara. */
export type GenUiSeen = {
  name: string
  kind: "lugar" | "obra" | "otro"
  where: string | null
  description: string | null
  /** El lugar de `places`, si se pudo ubicar (para "Al plan" y "Llevame"). */
  placeId: string | null
  /** La foto que sacó el viajero (blob: del navegador; nunca va al server). */
  photoUrl?: string | null
}

/** Una frase para decirle a alguien del lugar. */
export type GenUiPhrase = {
  /** En el idioma local: "Bonjour, un croissant s'il vous plaît." */
  text: string
  translation: string
  /** Cómo se lee, para un hispanohablante: "bonyúr, an cruasán sil vu plé". */
  pronunciation: string | null
  /** BCP 47, para leerla en voz alta: "fr-FR". */
  lang: string
}

/** Etiquetas de un plato de la carta (las dibuja el componente Menu). */
export const MENU_TAGS = ["vegetariano", "vegano", "picante", "frutos secos", "gluten", "cerdo", "mariscos", "carne", "pescado", "alcohol", "postre"] as const
export type MenuTag = (typeof MENU_TAGS)[number]

/** Un plato de la carta leída con la cámara. */
export type MenuDish = {
  id: string
  /** Como está escrito en la carta: "Soupe à l'oignon". */
  original: string
  /** En el idioma del viajero: "French onion soup". */
  translation: string
  /** Qué es, en una línea (null si el nombre ya lo dice). */
  description: string | null
  /** Como figura en la carta: "12 €". */
  price: string | null
  tags: MenuTag[]
  /** good: Polo lo recomienda para este viajero; avoid: choca con su dieta o lo que evita. */
  fit: "good" | "avoid" | null
  /** Por qué es good o avoid, en pocas palabras. */
  why: string | null
  /** La frase para pedirlo, en el idioma de la carta: "Je voudrais la soupe à l'oignon, s'il vous plaît." */
  order: string
}

/** La carta que leyó la cámara. */
export type GenUiMenu = {
  restaurant: string | null
  /** BCP 47 de la carta, para leer el pedido en voz alta: "fr-FR". */
  lang: string
  dishes: MenuDish[]
}

/** Una actividad del plan de hoy (componente Day). */
export type GenUiDayItem = {
  id: string
  /** HH:MM local. */
  time: string
  endTime: string | null
  title: string
  /** Lugar de `places` (para "Llevame"), si la actividad es en un lugar conocido. */
  placeId: string | null
  status: "planned" | "in_progress" | "done" | "skipped"
  /** Una reserva: el agente no la mueve. */
  locked: boolean
  /** La sumó Polo (desde la voz o la pantalla). */
  byPolo: boolean
  /** La sumó otra persona del viaje compartido (su nombre). */
  by: string | null
}

/** El plan de hoy y qué sigue. */
export type GenUiDay = { items: GenUiDayItem[]; nextId: string | null }

/** Datos que acompañan a una pantalla generada: los componentes buscan acá por id. */
export type GenUiData = {
  origin: LatLng
  places: Record<string, GenUiPlace>
  weather: string | null
  /** Títulos del itinerario de hoy (para marcar paradas fijas en un Timeline). */
  itineraryTitles: string[]
  story: GenUiStory | null
  seen: GenUiSeen | null
  phrase: GenUiPhrase | null
  menu: GenUiMenu | null
  day: GenUiDay | null
}

/** Lo que pide la llamada de voz (tool show_ui o resultado de una recomendación). */
export type GenUiRequest = {
  /** Qué mostrar, en palabras del agente: "ruta al Picasso", "compará estos cafés". */
  request: string
  placeIds: string[]
  /**
   * Sin la voz (chips o "probá sin micrófono"): `placeIds` son lugares cerca para elegir,
   * no la elección del agente. La pantalla muestra solo los que responden el pedido.
   */
  candidates?: boolean
  story?: GenUiStory | null
  seen?: GenUiSeen | null
  phrase?: GenUiPhrase | null
  menu?: GenUiMenu | null
  /** El plan de hoy (componente Day): "¿qué tengo hoy?" o después de cambiar el plan. */
  day?: boolean
}

/** Primera línea del stream: los datos; después, OpenUI Lang. */
export const GENUI_DATA_PREFIX = "DATA:"
