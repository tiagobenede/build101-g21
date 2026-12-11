import "server-only"

import { cookies } from "next/headers"

import { makeT, parseUiLang, UI_LANG_COOKIE, type T, type UiLang } from "./shared"

/** Idioma elegido (cookie). Lee datos del pedido: usar dentro de un <Suspense> o en una ruta. */
export async function getUiLang(): Promise<UiLang> {
  return parseUiLang((await cookies()).get(UI_LANG_COOKIE)?.value)
}

export async function getT(): Promise<T> {
  return makeT(await getUiLang())
}
