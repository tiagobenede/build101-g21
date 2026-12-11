import { createParser } from "@openuidev/lang-core"
import { describe, expect, it } from "vitest"

import { buildGenUiLibrary, GENUI_COMPONENTS, GENUI_EXAMPLES, GENUI_EXAMPLES_EN } from "./library"

const library = buildGenUiLibrary(
  Object.fromEntries(GENUI_COMPONENTS.map((name) => [name, null])) as Record<(typeof GENUI_COMPONENTS)[number], null>
)
const parser = createParser(library.toJSONSchema())

describe("biblioteca OpenUI", () => {
  it.each([...GENUI_EXAMPLES, ...GENUI_EXAMPLES_EN].map((lang, i) => [i + 1, lang]))("el ejemplo %i del prompt se parsea sin errores", (_, lang) => {
    const result = parser.parse(lang)
    expect(result.root).not.toBeNull()
    expect(result.meta.errors).toEqual([])
    expect(result.meta.unresolved).toEqual([])
    expect(result.meta.orphaned).toEqual([])
  })

  it("Refine va dentro de Screen, con los próximos pedidos", () => {
    const result = parser.parse(`root = Screen([s, r])\ns = Say("Hola")\nr = Refine(["Más cerca", "Armame la tarde"])`)
    expect(result.meta.errors).toEqual([])
    expect(JSON.stringify(result.root)).toContain("Armame la tarde")
  })

  it("el prompt describe Refine", () => {
    expect(library.prompt({ examples: GENUI_EXAMPLES })).toContain("Refine")
  })
})
