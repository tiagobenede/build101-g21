// E2E of the demo path, on a phone-sized browser: landing → "Try the demo" → a screen from a chip
// → "Take me" → follow-up chip → chatbot comparison → plan added → Spanish → reset. Run it against `npm run dev` (with local Supabase and the
// seed) and, without an OpenAI key, with e2e/fake-openai.mjs and OPENAI_BASE_URL pointing to it.
//   node e2e/demo.e2e.mjs [baseUrl] [screenshotsDir]
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"

// require (not import): finds a global Playwright install too (NODE_PATH), not only a local one.
const { chromium } = createRequire(import.meta.url)("playwright")

const BASE = process.argv[2] ?? "http://localhost:3000"
const OUT = process.argv[3] ?? "e2e/screenshots"
const MENU_PHOTO = new URL("./fixtures/menu.jpg", import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

let step = 0
const failures = []
async function check(name, fn) {
  step++
  try {
    await fn()
    console.log(`ok ${step} - ${name}`)
  } catch (err) {
    failures.push(name)
    console.log(`not ok ${step} - ${name}\n  ${String(err.message ?? err).split("\n")[0]}`)
  }
}

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] })
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  permissions: ["geolocation", "microphone"],
  geolocation: { latitude: 48.85895, longitude: 2.3376 },
})
const page = await context.newPage()
const errors = []
page.on("pageerror", (err) => errors.push(err.message))
const shot = async (name) => {
  // A nearby notice can pop up mid-run (the plan step adds stops close by): close it for a clean shot.
  for (const close of await page.getByRole("button", { name: "Dismiss", exact: true }).all()) await close.click().catch(() => {})
  if (name !== "07-home") await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

await check("landing is in English with a one-tap demo", async () => {
  await page.goto(`${BASE}/login`)
  await page.getByRole("button", { name: "Try the demo" }).waitFor({ timeout: 30_000 })
  await page.getByText("Or pick an account").waitFor()
  await shot("01-landing")
})

await check("Try the demo opens the voice screen as Lucas", async () => {
  await page.getByRole("button", { name: "Try the demo" }).click()
  await page.waitForURL("**/talk", { timeout: 30_000 })
  await page.getByRole("button", { name: "Talk to Polo", exact: true }).waitFor({ timeout: 30_000 })
  await page.getByText("Or try it without voice").waitFor({ timeout: 30_000 })
  await shot("02-talk")
})

await check("a chip builds a generated screen (OpenUI) with a place and next steps", async () => {
  await page.getByRole("button", { name: "What's worth seeing nearby?" }).click()
  await page.getByRole("button", { name: "Take me", exact: true }).first().waitFor({ timeout: 30_000 })
  await page.getByRole("button", { name: "Add to plan" }).first().waitFor()
  await page.getByRole("group", { name: "Keep going with" }).waitFor()
  await page.waitForTimeout(800)
  await shot("03-screen")
})

await check("the OpenUI Lang behind the screen can be shown", async () => {
  await page.getByRole("button", { name: "View OpenUI Lang" }).click()
  const code = await page.getByLabel("This screen's OpenUI Lang").innerText()
  if (!code.includes("root = Screen(")) throw new Error(`unexpected source: ${code.slice(0, 80)}`)
  await page.getByRole("button", { name: "Hide OpenUI Lang" }).click()
})

await check("Take me turns the screen into a walking map", async () => {
  await page.getByRole("button", { name: "Take me", exact: true }).first().click()
  await page.getByText("on foot").first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)
  await shot("04-route")
})

await check("a follow-up chip asks for the next screen without typing", async () => {
  await page.goto(`${BASE}/talk`)
  await page.getByRole("button", { name: "What's worth seeing nearby?" }).click()
  await page.getByRole("button", { name: "Compare them" }).click({ timeout: 30_000 })
  await page.getByRole("columnheader", { name: "Walk" }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)
  await shot("05-compare")
})

await check("the same answer as a chatbot would give it: a wall of text, no buttons", async () => {
  await page.getByRole("button", { name: "What a chatbot would say" }).click()
  const wall = page.getByLabel("What a chatbot would say")
  await wall.getByText(/words, ~\d+ s to read/).waitFor({ timeout: 10_000 })
  if ((await wall.getByRole("button").count()) > 0) throw new Error("the chatbot view should have no buttons")
  await page.waitForTimeout(400)
  await shot("05b-chatbot")
  await page.getByRole("button", { name: "Back to the screen" }).click()
  await page.getByRole("columnheader", { name: "Walk" }).waitFor()
})

await check("plan my afternoon gives a timeline that keeps the fixed plan", async () => {
  await page.goto(`${BASE}/talk`)
  await page.getByRole("button", { name: "Plan my afternoon" }).click()
  await page.getByText("From your itinerary").waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)
  await shot("06-timeline")
})

await check("one tap adds the whole afternoon to today's plan", async () => {
  await page.getByRole("button", { name: "Add all to my day" }).click()
  await page.getByRole("button", { name: "All in your day" }).waitFor({ timeout: 30_000 })
  await page.getByText(/Added \d stops to your day/).waitFor()
  await page.waitForTimeout(400)
  await shot("06b-plan-added")
})

await check("the camera reads a menu: dishes translated, picks for you on top", async () => {
  await page.goto(`${BASE}/talk`)
  await page.getByRole("button", { name: "Take a photo" }).first().click()
  const camera = page.getByRole("dialog")
  await camera.getByRole("radio", { name: "Menu" }).click()
  await camera.getByText("Read the menu").waitFor()
  await page.waitForTimeout(300)
  await shot("10a-camera-menu")
  await camera.locator('input[type="file"]').setInputFiles(MENU_PHOTO)
  const menu = page.getByLabel("The menu")
  await menu.getByText("French onion soup").waitFor({ timeout: 30_000 })
  await menu.getByText("Translated from French").waitFor()
  await menu.getByText("For you").waitFor()
  // The first pick opens with the sentence to order it, in French.
  await menu.getByText("Je voudrais la soupe à l'oignon, s'il vous plaît.").waitFor()
  await page.waitForTimeout(800)
  await shot("10b-menu")
})

await check("tapping another dish shows how to order it", async () => {
  await page.getByRole("button", { name: /Beef bourguignon/ }).click()
  await page.getByText("Je voudrais le bœuf bourguignon, s'il vous plaît.").waitFor()
  await page.getByRole("button", { name: "Order it for me" }).waitFor()
  await page.waitForTimeout(400)
  await shot("10c-menu-order")
})

await check("the chatbot version of the menu is just a list", async () => {
  await page.getByRole("button", { name: "What a chatbot would say" }).click()
  await page.getByLabel("What a chatbot would say").getByText(/Burgundy snails/).first().waitFor()
  await page.waitForTimeout(400)
  await shot("10d-menu-chatbot")
  await page.getByRole("button", { name: "Back to the screen" }).click()
})

await check("home shows today's plan and nearby places in English", async () => {
  await page.goto(`${BASE}/`)
  await page.getByRole("heading", { name: "Today" }).waitFor({ timeout: 30_000 })
  await page.getByText("Meeting friends at the Jardin du Luxembourg").waitFor()
  await page.getByText(/places nearby/).waitFor()
  await page.waitForTimeout(1200)
  await shot("07-home")
})

await check("switching to Spanish turns the app (and Polo) to Spanish", async () => {
  await context.addCookies([{ name: "polo-lang", value: "es", url: BASE }])
  await page.goto(`${BASE}/talk`)
  await page.getByRole("button", { name: "Hablar con Polo", exact: true }).waitFor({ timeout: 30_000 })
  await page.getByText("O probá sin voz").first().waitFor()
  await shot("08-talk-es")
  await context.addCookies([{ name: "polo-lang", value: "en", url: BASE }])
})

await check("reset demo puts the accounts back as they start", async () => {
  await page.goto(`${BASE}/profile`)
  await page.waitForLoadState("networkidle")
  page.once("dialog", (d) => d.accept())
  await page.getByRole("button", { name: /Reset demo/ }).click()
  await page.waitForURL("**/login", { timeout: 30_000 })
})

await check("no uncaught errors in the page", async () => {
  if (errors.length) throw new Error(errors.join(" | "))
})

await browser.close()
console.log(failures.length ? `\n${failures.length} failed` : "\nall passed")
process.exit(failures.length ? 1 : 0)
