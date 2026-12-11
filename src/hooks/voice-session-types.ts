import type { RefObject } from "react"

export type CallState = "off" | "connecting" | "listening" | "thinking" | "talking"

export type PlaceCard = {
  id: string
  name: string
  category: string
  description: string | null
  walkMinutes: number
  stayMinutes: number
}

/** Lugar que el agente nombró durante la llamada. */
export type MentionedPlace = PlaceCard & { mentionedAt: number }

/** Llamada de voz en tiempo real que consume la UI. */
export interface VoiceCall {
  state: CallState
  /** Lugares que el agente fue nombrando, el más reciente primero. */
  places: MentionedPlace[]
  micMuted: boolean
  setMicMuted: (muted: boolean) => void
  speakerMuted: boolean
  setSpeakerMuted: (muted: boolean) => void
  inputVolumeRef: RefObject<number>
  outputVolumeRef: RefObject<number>
  /** Costo estimado en USD de la llamada. */
  costUsd: number
  start: () => Promise<void>
  /** Vacía los lugares de la charla anterior (volver a la pantalla con la llamada cortada). */
  clearPlaces: () => void
  end: () => void
  /**
   * Le cuenta al agente algo que pasó en la pantalla. Con `keep`, si la llamada no está
   * abierta se manda al abrirla; con `respond`, además le pide que hable.
   */
  note: (text: string, options?: { keep?: boolean; respond?: boolean }) => void
  /** Un pedido tocado en la pantalla, como si el viajero lo dijera. false si no hay llamada. */
  say: (text: string) => boolean
}
