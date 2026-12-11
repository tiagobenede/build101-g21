// Fake OpenAI for e2e tests: answers /v1/chat/completions (stream) with OpenUI Lang built from
// the request, so the whole screen pipeline (DATA line, streaming, Renderer, components) runs
// without a real key. Start it, then run the app with OPENAI_BASE_URL=http://127.0.0.1:4010/v1.
import { createServer } from "node:http"

const PORT = Number(process.env.FAKE_OPENAI_PORT ?? 4010)

/** The genui route sends a JSON line after the instruction: the request, places, itinerary. */
function parseUserMessage(text) {
  const start = text.indexOf("{")
  try {
    return JSON.parse(text.slice(start))
  } catch {
    return { request: text, places: [] }
  }
}

const has = (s, ...words) => words.some((w) => s.includes(w))

export function screenFor({ request = "", places = [], itinerary_today = [], local_time = "16:00", story, seen, phrase, menu, day }) {
  const r = request.toLowerCase()
  const ids = places.map((p) => p.id)
  const [first, ...rest] = ids
  const q = (s) => JSON.stringify(s)
  if (day) {
    // Itinerary titles come in Spanish (demo seed); a real model translates them in Say.
    const next = day.next ? "Here's your day, and what's next." : "Nothing else today."
    return ["root = Screen([say, day, next])", `say = Say(${q(next)})`, "day = Day()", `next = Refine(${q(["Plan my afternoon", "What's nearby?"])})`]
  }
  if (menu) {
    const pick = menu.picks?.[0]?.name ?? "the first dish"
    return ["root = Screen([say, menu])", `say = Say(${q(`Go for the ${pick}: it's the classic here.`)})`, "menu = Menu()"]
  }
  if (seen) return ["root = Screen([seen, story])", "seen = Seen()", "story = Story()"]
  if (phrase) return ["root = Screen([say, phrase])", `say = Say(${q("Here's how to say it:")})`, "phrase = Phrase()"]
  if (story) return ["root = Screen([say, story])", `say = Say(${q("A bit of history.")})`, "story = Story()"]
  if (!first) return ["root = Screen([say])", `say = Say(${q("Nothing nearby for that.")})`]
  if (has(r, "take me", "llevame", "how do i get", "cómo llego")) {
    return ["root = Screen([say, map])", `say = Say(${q(`Let's go to ${places[0].name}.`)})`, `map = RouteMap(${q(first)})`]
  }
  if (has(r, "compar") && ids.length >= 2) {
    return [
      "root = Screen([say, cmp, next])",
      `say = Say(${q("Here they are side by side.")})`,
      `cmp = Compare(${q(ids.slice(0, 3))})`,
      `next = Refine(${q(["Take me to the closest", "Plan my afternoon"])})`,
    ]
  }
  if (has(r, "plan", "tarde", "afternoon", "armame", "minutos libres")) {
    const [h, m] = local_time.split(":").map(Number)
    const at = (mins) => {
      const t = h * 60 + m + mins
      return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`
    }
    // Two stops spread before the fixed plan (or over the next hours), then the fixed plan itself.
    const shown = new Set(places.map((p) => p.name))
    const lock = itinerary_today.find((i) => i.time > local_time && !shown.has(i.title))
    const minsTo = (time) => {
      const [lh, lm] = time.split(":").map(Number)
      return lh * 60 + lm - (h * 60 + m)
    }
    const gap = lock ? minsTo(lock.time) : 150
    const stops = ids.slice(0, 2).map((id, i) => `s${i + 1} = Stop(${q(at(Math.max(1, Math.round((gap * (i + 1)) / 3))))}, ${q(id)}, null)`)
    const fixed = lock ? [`s3 = Stop(${q(lock.time)}, null, ${q(lock.title)})`] : []
    const names = [...stops, ...fixed].map((l) => l.split(" =")[0])
    return [
      "root = Screen([say, plan, next])",
      `say = Say(${q("Here's your afternoon.")})`,
      `plan = Timeline([${names.join(", ")}])`,
      ...stops,
      ...fixed,
      `next = Refine(${q(["Something calmer", "Add a coffee"])})`,
    ]
  }
  return [
    `root = Screen([say, hero${rest.length ? ", alts" : ""}, next])`,
    `say = Say(${q(`${places[0].name} is your best bet right now.`)})`,
    `hero = PlaceHero(${q(first)}, ${q("Close by and it fits what you like")})`,
    ...(rest.length ? [`alts = PlaceList(${q(rest.slice(0, 2))})`] : []),
    `next = Refine(${q(["Compare them", "Take me there", "Plan my afternoon"])})`,
  ]
}

/** What the menu reader (Responses API, schema "menu") reads from any photo: a Paris bistro. */
const MENU = {
  is_menu: true,
  restaurant: "Le Petit Rivoli",
  lang: "fr-FR",
  dishes: [
    ["Soupe à l'oignon gratinée", "French onion soup", "Onion broth under melted Comté and toast", "9 €", ["vegetariano"], "good", "The Paris classic, and light before dinner", "Je voudrais la soupe à l'oignon, s'il vous plaît."],
    ["Escargots de Bourgogne (6)", "Burgundy snails (6)", "Baked in garlic and parsley butter", "12 €", [], null, null, "Je voudrais les escargots, s'il vous plaît."],
    ["Croque-monsieur", "Ham and cheese toastie", "Grilled with béchamel and Gruyère", "11 €", ["cerdo"], null, null, "Je voudrais un croque-monsieur, s'il vous plaît."],
    ["Bœuf bourguignon", "Beef bourguignon", "Beef slow-cooked in red wine", "19 €", ["carne", "alcohol"], null, null, "Je voudrais le bœuf bourguignon, s'il vous plaît."],
    ["Ratatouille niçoise", "Ratatouille", "Stewed summer vegetables from Nice", "14 €", ["vegano"], null, null, "Je voudrais la ratatouille, s'il vous plaît."],
    ["Tarte Tatin, crème fraîche", "Upside-down apple tart", "Caramelized apples, served warm", "8 €", ["postre"], "good", "Invented in France, made in-house", "Je voudrais une tarte Tatin, s'il vous plaît."],
    ["Crème brûlée", "Crème brûlée", null, "8 €", ["postre"], null, null, "Je voudrais une crème brûlée, s'il vous plaît."],
  ].map(([original, translation, description, price, tags, fit, why, order]) => ({ original, translation, description, price, tags, fit, why, order })),
}

const server = createServer(async (req, res) => {
  // Voice: the ephemeral key. The WebRTC side is played by e2e/fake-realtime (in the browser).
  if (req.method === "POST" && req.url.endsWith("/realtime/client_secrets")) {
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ value: "ek_fake" }))
    return
  }
  if (req.method === "POST" && req.url.endsWith("/responses")) {
    let body = ""
    for await (const chunk of req) body += chunk
    const name = JSON.parse(body || "{}").text?.format?.name
    if (name !== "menu") {
      res.writeHead(400).end()
      return
    }
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify(MENU) }] }] }))
    return
  }
  if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) {
    res.writeHead(404).end()
    return
  }
  let body = ""
  for await (const chunk of req) body += chunk
  const { messages = [] } = JSON.parse(body || "{}")
  const user = messages.findLast((m) => m.role === "user")?.content ?? ""
  const lines = screenFor(parseUserMessage(user))
  res.writeHead(200, { "Content-Type": "text/event-stream" })
  // Line by line with a small pause: the client sees the screen build up as with a real model.
  for (const line of lines) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: line + "\n" } }] })}\n\n`)
    await new Promise((r) => setTimeout(r, 60))
  }
  res.end("data: [DONE]\n\n")
})

server.listen(PORT, "127.0.0.1", () => console.log(`fake OpenAI on http://127.0.0.1:${PORT}/v1`))
