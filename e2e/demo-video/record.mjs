// Records Polo with a live voice call. A second page in the same browser plays OpenAI Realtime:
// it answers the WebRTC offer, sends the realtime events (speech started/stopped, tool calls,
// audio buffer started/stopped) and streams Polo's lines as real audio, so the app's own code
// drives the aura, the tools and the screens. The traveler's lines go into the mic.
// Only the phone is captured (CDP screencast, ~60 fps); the stage is composed later (build.py).
//   node e2e/demo-video/record.mjs <baseUrl> <workDir>   (then stage.mjs and build.py, see README.md)
import { mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
const HERE = fileURLToPath(new URL(".", import.meta.url))

const BASE = process.argv[2] ?? "http://localhost:3000"
const OUT = process.argv[3]
const FRAMES = `${OUT}/frames`
mkdirSync(FRAMES, { recursive: true })
const LINES = Object.fromEntries(JSON.parse(readFileSync(`${HERE}/lines.json`, "utf8")).lines.map(([k, , t]) => [k, t]))
const DUR = {}
for (const k of Object.keys(LINES))
  DUR[k] = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${HERE}/audio/${k}.mp3`]).toString())
const MENU_PHOTO = fileURLToPath(new URL("../fixtures/menu.jpg", import.meta.url))
const CALLS_URL = "https://api.openai.com/v1/realtime/calls"
// Slow motion: the page runs K times real speed while we capture, then the video is sped back up.
const K = 0.2

const PEER = `<!doctype html><meta charset="utf-8"><script>
const K = ${K}
const ctx = new AudioContext()
const dest = ctx.createMediaStreamDestination()
let pc, dc, rid = 0
const queue = []
window.spoken = []
window.clientEvents = []
let busy = Promise.resolve()
window.answer = async (offer) => {
  pc = new RTCPeerConnection()
  pc.addTrack(dest.stream.getAudioTracks()[0], dest.stream)
  pc.ondatachannel = (e) => { dc = e.channel; dc.onmessage = (m) => onClient(JSON.parse(m.data)) }
  await pc.setRemoteDescription({ type: "offer", sdp: offer })
  await pc.setLocalDescription(await pc.createAnswer())
  await new Promise((r) => { if (pc.iceGatheringState === "complete") r(); pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && r(); setTimeout(r, 3000) })
  return pc.localDescription.sdp
}
const send = (ev) => dc && dc.readyState === "open" && dc.send(JSON.stringify(ev))
function onClient(ev) {
  clientEvents.push(ev.type)
  if (ev.type === "response.create") busy = busy.then(respond)
}
async function play(key) {
  const buf = await ctx.decodeAudioData(await (await fetch("/__audio/" + key + ".mp3")).arrayBuffer())
  const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = K; src.connect(dest)
  const done = new Promise((r) => (src.onended = r))
  spoken.push({ key, t: Date.now() }); src.start()
  await done
}
async function respond() {
  const id = "resp_" + ++rid
  const line = queue.shift()
  if (line && line.tool) {
    // A tapped chip reaches the model as a user message: it answers with the tool, then speaks.
    send({ type: "response.created", response: { id } })
    send({ type: "response.function_call_arguments.done", response_id: id, call_id: "call_" + rid, name: line.tool[0], arguments: JSON.stringify(line.tool[1]) })
    await new Promise((r) => setTimeout(r, 120 / K))
    send({ type: "response.done", response: { id, status: "completed", output: [], usage: null } })
    return
  }
  send({ type: "response.created", response: { id } })
  if (line) {
    send({ type: "output_audio_buffer.started", response_id: id })
    send({ type: "response.output_audio_transcript.delta", response_id: id, delta: line.text })
    await play(line.key)
    await new Promise((r) => setTimeout(r, 250 / K))
    send({ type: "output_audio_buffer.stopped", response_id: id })
  }
  send({ type: "response.done", response: { id, status: "completed", output: [], usage: null } })
}
window.queueLine = (key, text) => queue.push({ key, text })
window.queueTool = (name, args) => queue.push({ tool: [name, args] })
window.idle = () => busy.then(() => queue.length)
window.speech = (on) => send({ type: on ? "input_audio_buffer.speech_started" : "input_audio_buffer.speech_stopped" })
window.toolCall = (name, args) => { busy = busy.then(async () => {
  const id = "resp_" + ++rid
  send({ type: "response.created", response: { id } })
  send({ type: "response.function_call_arguments.done", response_id: id, call_id: "call_" + rid, name, arguments: JSON.stringify(args) })
  await new Promise((r) => setTimeout(r, 120 / K))
  send({ type: "response.done", response: { id, status: "completed", output: [], usage: null } })
}) }
</script>`

const browser = await chromium.launch({
  args: [
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
  ],
})
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  permissions: ["geolocation", "microphone", "camera"],
  geolocation: { latitude: 48.85895, longitude: 2.3376 },
})
await context.route(`${BASE}/__audio/*`, (r) =>
  r.fulfill({ contentType: "audio/mpeg", body: readFileSync(`${HERE}/audio/${new URL(r.request().url()).pathname.split("/").pop()}`) })
)
await context.route(`${BASE}/__peer`, (r) => r.fulfill({ contentType: "text/html", body: PEER }))
const peer = await context.newPage()
await peer.goto(`${BASE}/__peer`)

const app = await context.newPage()
// No Next.js dev badge; the mic is an audio graph the script talks into.
await app.addInitScript((K) => {
  const pnow = performance.now.bind(performance)
  const p0 = pnow()
  performance.now = () => p0 + (pnow() - p0) * K
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb) => raf(() => cb(performance.now()))
  const st = window.setTimeout.bind(window)
  window.setTimeout = (fn, ms, ...a) => st(fn, (Number(ms) || 0) / K, ...a)
  const si = window.setInterval.bind(window)
  window.setInterval = (fn, ms, ...a) => si(fn, (Number(ms) || 0) / K, ...a)
  const RealDate = Date
  const d0 = RealDate.now()
  const vnow = () => d0 + (RealDate.now() - d0) * K
  class VDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(vnow()); else super(...a) }
    static now() { return vnow() }
  }
  window.Date = VDate
  addEventListener("DOMContentLoaded", () => {
    const st = document.createElement("style")
    st.textContent = "nextjs-portal{display:none!important}"
    document.head.append(st)
  })
  const ctx = new AudioContext()
  const dest = ctx.createMediaStreamDestination()
  navigator.mediaDevices.getUserMedia = async () => new MediaStream(dest.stream.getAudioTracks().map((t) => t.clone()))
  window.__said = []
  window.__say = async (key) => {
    await ctx.resume()
    const buf = await ctx.decodeAudioData(await (await fetch(`/__audio/${key}.mp3`)).arrayBuffer())
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = K
    src.connect(dest)
    const done = new Promise((r) => (src.onended = r))
    window.__said.push({ key, t: RealDate.now() })
    src.start()
    await done
  }
}, K)
await app.route(CALLS_URL, async (r) => {
  const sdp = await peer.evaluate((offer) => window.answer(offer), r.request().postData())
  await r.fulfill({ status: 201, contentType: "application/sdp", body: sdp })
})
app.setDefaultTimeout(200_000)
const errors = []
app.on("pageerror", (e) => errors.push(e.message))
await app.bringToFront()

// Fresh demo at 17:40 Paris time (the 19:30 meeting is still ahead).
await app.goto(`${BASE}/login`)
await app.getByRole("button", { name: "Try the demo" }).click({ timeout: 200_000 })
await app.getByRole("button", { name: "Menu", exact: true }).click({ timeout: 200_000 })
await app.waitForLoadState("networkidle")
app.once("dialog", (d) => d.accept())
await app.getByRole("menu", { name: "Menu" }).getByRole("button", { name: /Reset demo/ }).click()
await app.waitForURL("**/login", { timeout: 200_000 })
const paris = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date())
const [h, m] = paris.split(":").map(Number)
await context.addCookies([{ name: "rumbo_clock", value: String((17 * 60 + 40 - (h * 60 + m)) * 60_000), url: BASE }])
await app.goto(`${BASE}/login`)
await app.getByRole("button", { name: "Try the demo" }).waitFor({ timeout: 200_000 })
await app.waitForTimeout(1200)

// Screencast of the phone
const cdp = await context.newCDPSession(app)
await cdp.send("Animation.enable")
await cdp.send("Animation.setPlaybackRate", { playbackRate: K })
const frames = []
cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
  const file = `${FRAMES}/${String(frames.length).padStart(5, "0")}.jpg`
  writeFileSync(file, Buffer.from(data, "base64"))
  frames.push({ file, t: metadata.timestamp })
  await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
})
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 780, maxHeight: 1688 })
const t0 = Date.now() / 1000
const scenes = []
const narration = []
const wait = (ms) => app.waitForTimeout(ms / K)
const now = () => t0 + (Date.now() / 1000 - t0) * K

const dismiss = async () => {
  for (const b of await app.getByRole("button", { name: "Dismiss", exact: true }).all()) await b.click().catch(() => {})
}
async function scene(caption, tag, { narrate, minS = 0 } = {}, actions) {
  const start = now()
  scenes.push({ start: start - t0, caption, tag })
  if (narrate) narration.push({ key: narrate, t: start + 0.3 })
  await actions()
  const left = Math.max(minS, narrate ? DUR[narrate] + 0.8 : 0) - (now() - start)
  if (left > 0) await wait(left * 1000)
}
/** The traveler says a line (into the mic) and the "model" hears it; then optionally calls a tool. */
async function userSays(key, tool) {
  await peer.evaluate(() => window.speech(true))
  await app.evaluate((k) => window.__say(k), key)
  await wait(350)
  await peer.evaluate(() => window.speech(false))
  await wait(700)
  if (tool) await peer.evaluate(([n, a]) => window.toolCall(n, a), tool)
}
const queueLine = (key) => peer.evaluate(([k, t]) => window.queueLine(k, t), [key, LINES[key]])
const poloDone = async () => {
  for (let i = 0; i < 120; i++) {
    const pending = await peer.evaluate(() => window.idle())
    if (pending === 0) return
    await wait(250)
  }
}
const wheel = async (dy, steps = 8) => {
  await app.mouse.move(195, 500)
  for (let i = 0; i < steps; i++) { await app.mouse.wheel(0, dy / steps); await wait(90) }
}

await scene("A chatbot answers with paragraphs. Polo answers with screens.", "", { narrate: "n1" }, async () => {
  await wait(2200)
  await app.getByRole("button", { name: "Try the demo" }).click()
  await app.getByRole("button", { name: "Talk to Polo", exact: true }).waitFor({ timeout: 200_000 })
})

await scene("You talk. Polo listens, thinks and answers out loud.", "🎙  Live voice", { minS: 2 }, async () => {
  await queueLine("p0")
  await wait(600)
  await app.getByRole("button", { name: "Talk to Polo", exact: true }).click()
  await wait(1500)
  await poloDone()
  await wait(500)
})

await scene("Every answer is a screen, generated with OpenUI.", "🎙  “What’s worth seeing around here?”", {}, async () => {
  await queueLine("p1")
  await userSays("u1", ["recommend_nearby", { available_minutes: null, interest: null, max_walk_minutes: null }])
  await app.getByRole("button", { name: "Take me", exact: true }).first().waitFor({ timeout: 200_000 })
  await poloDone()
  await wait(400)
})

await scene("No typing: the next step is a tap. One more puts it in your day.", "👆  Plan my afternoon", {}, async () => {
  await dismiss()
  await peer.evaluate(() => window.queueTool("recommend_nearby", { available_minutes: 105, interest: null, max_walk_minutes: null }))
  await queueLine("p2")
  await app.getByRole("button", { name: "Plan my afternoon" }).first().click()
  await app.getByText("From your itinerary").waitFor({ timeout: 200_000 })
  await poloDone()
  await dismiss()
  await app.getByRole("button", { name: /^Add .* at \d\d:\d\d$/ }).first().click()
  await app.getByRole("button", { name: /already in your plan/ }).first().waitFor({ timeout: 200_000 })
  await wait(1500)
})

await scene("The same answer from a chatbot: a wall of words, nothing to tap.", "What a chatbot would say", { narrate: "n3" }, async () => {
  await dismiss()
  await app.getByRole("button", { name: "What a chatbot would say" }).click()
  await app.getByLabel("What a chatbot would say").getByText(/words, ~\d+ s to read/).waitFor({ timeout: 100_000 })
  await wait(900)
  await wheel(600, 14)
  await wait(1600)
  await app.getByRole("button", { name: "Back to the screen" }).click()
})

await scene("No tabs, no home screen. You ask, it draws.", "🎙  “What’s my day looking like?”", {}, async () => {
  await dismiss()
  await queueLine("p3")
  await userSays("u3", ["show_day", {}])
  const day = app.getByLabel("Your day")
  await day.getByText("Up next").waitFor({ timeout: 200_000 })
  await poloDone()
  await dismiss()
  await day.getByRole("checkbox", { name: /^Mark .* as done$/ }).first().click()
  await wait(1500)
})

await scene("Point the camera at a menu: translated, picks for you, and your order in French.", "🎙  “Can you read this menu for me?”", {}, async () => {
  await dismiss()
  await queueLine("p4")
  await queueLine("p5")
  await userSays("u4", ["open_camera", { mode: "menu" }])
  const camera = app.getByRole("dialog")
  await camera.getByText("Read the menu").waitFor({ timeout: 200_000 })
  await wait(1200)
  await camera.locator('input[type="file"]').setInputFiles(MENU_PHOTO)
  await app.getByLabel("The menu").getByText("For you").waitFor({ timeout: 200_000 })
  await poloDone()
  await dismiss()
  await app.getByRole("button", { name: /Beef bourguignon/ }).click()
  await wait(1800)
})

await scene("Under the hood: OpenUI Lang, streamed by the model, drawn with our own components.", "</>  View OpenUI Lang", { narrate: "n4" }, async () => {
  await dismiss()
  await app.getByRole("button", { name: "View OpenUI Lang" }).click()
  await wait(500)
  await app.getByLabel("This screen's OpenUI Lang").evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }))
})

await scene("END", "", { narrate: "n5" }, async () => {})
await wait(400)
const tEnd = now()
await cdp.send("Page.stopScreencast")

const audio = [
  ...narration.map((n) => ({ key: n.key, t: n.t - t0 })),
  ...(await app.evaluate(() => window.__said)).map((s) => ({ key: s.key, t: (s.t / 1000 - t0) * K })),
  ...(await peer.evaluate(() => window.spoken)).map((s) => ({ key: s.key, t: (s.t / 1000 - t0) * K })),
]
const clientEvents = await peer.evaluate(() => window.clientEvents)
await browser.close()

writeFileSync(`${OUT}/timeline.json`, JSON.stringify({ t0, tEnd, scenes, audio, frames: frames.map((f) => ({ file: f.file, t: t0 + (f.t - t0) * K })) }, null, 1))
console.log(`frames ${frames.length}, ${(tEnd - t0).toFixed(1)}s, ${(frames.length / (tEnd - t0)).toFixed(0)} fps avg`)
console.log("audio", audio.map((a) => `${a.key}@${a.t.toFixed(1)}`).join(" "))
console.log("client events", [...new Set(clientEvents)].join(", "))
if (errors.length) console.log("page errors", errors)
