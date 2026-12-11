import { describe, expect, it } from "vitest"

import { chatbotVersion, readingCost } from "./chatbot"
import { SAMPLE_MENU } from "@/lib/menu/sample"

import type { GenUiData, GenUiPlace } from "./types"

const place = (id: string, name: string, extra: Partial<GenUiPlace> = {}): GenUiPlace => ({
  id,
  name,
  category: "Museo",
  tags: [],
  description: `${name} is lovely.`,
  rating: 4.6,
  walkMinutes: 5,
  visitMinutes: 90,
  lat: 0,
  lng: 0,
  photoUrl: null,
  openNow: null,
  hoursToday: null,
  closesAt: null,
  closesInMinutes: null,
  ...extra,
})

const data: GenUiData = {
  origin: { lat: 0, lng: 0 },
  places: { louvre: place("louvre", "Louvre"), orsay: place("orsay", "Musée d'Orsay", { walkMinutes: 12 }) },
  weather: null,
  itineraryTitles: ["Dinner"],
  story: null,
  seen: null,
  phrase: null,
  menu: null,
  day: null,
}

describe("chatbotVersion", () => {
  it("turns a recommendation screen into a list of paragraphs, in screen order", () => {
    const text = chatbotVersion(
      `root = Screen([say, hero, alts])\nsay = Say("The \\"Louvre\\" is your best bet.")\nhero = PlaceHero("louvre", "x")\nalts = PlaceList(["orsay"])`,
      data,
      "en"
    )
    expect(text).toContain('The "Louvre" is your best bet.')
    expect(text.indexOf("1. **Louvre**")).toBeLessThan(text.indexOf("2. **Musée d'Orsay**"))
    expect(text).toContain("about 12 minutes")
    expect(text).toContain("**Louvre** (Museum)")
    expect(text).toContain("I can't actually add items")
  })

  it("describes a route in words instead of a map", () => {
    const text = chatbotVersion(`root = Screen([map])\nmap = RouteMap("orsay")`, data, "es")
    expect(text).toContain("Para llegar a Musée d'Orsay")
    expect(text).not.toContain("1. **")
  })

  it("lists timeline stops, fixed ones included", () => {
    const text = chatbotVersion(
      `root = Screen([plan])\nplan = Timeline([s1, s2])\ns1 = Stop("16:15", "louvre", null)\ns2 = Stop("19:30", null, "Dinner")`,
      data,
      "en"
    )
    expect(text).toContain("- **16:15**: Louvre")
    expect(text).toContain("- **19:30**: Dinner")
  })

  it("ignores ids that are not in the screen data", () => {
    const text = chatbotVersion(`hero = PlaceHero("made-up", "x")`, data, "en")
    expect(text).not.toContain("made-up")
  })
})

describe("chatbotVersion with a menu", () => {
  it("dumps every dish as text, with no picks or ordering help", () => {
    const text = chatbotVersion(`root = Screen([m])\nm = Menu()`, { ...data, menu: SAMPLE_MENU }, "en")
    expect(text).toContain("1. **Soupe à l'oignon gratinée** – French onion soup (9 €)")
    expect(text).toContain("7. **Crème brûlée**")
    expect(text).not.toContain("Je voudrais")
  })
})

describe("readingCost", () => {
  it("counts words, not symbols", () => {
    expect(readingCost("Hello there — **friend** 😊").words).toBe(3)
    expect(readingCost("word ".repeat(230)).seconds).toBe(60)
  })
})
