// Renders the stage layers as PNGs: background, phone mask, bezel, one caption layer per scene, end card.
import { readFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
const OUT = process.argv[2]
mkdirSync(`${OUT}/layers`, { recursive: true })
const { scenes } = JSON.parse(readFileSync(`${OUT}/timeline.json`, "utf8"))
const PHONE = { x: 1222, y: 33, w: 468, h: 1013, r: 56 }
const css = `* { box-sizing: border-box; margin: 0 } body { width: 1920px; height: 1080px; overflow: hidden; font-family: Inter, sans-serif; color: #fff; background: transparent }`
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } })
const shot = async (html, file, transparent = true) => {
  await p.setContent(`<!doctype html><meta charset="utf-8"><style>${css}</style>${html}`)
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: `${OUT}/layers/${file}`, omitBackground: transparent })
}
await shot(`<div style="position:absolute;inset:0;background:radial-gradient(1100px 800px at 76% 45%, #3b2a1e 0%, #17120f 60%, #0e0b09 100%)"></div>`, "bg.png", false)
await shot(`<div style="position:absolute;left:${PHONE.x}px;top:${PHONE.y}px;width:${PHONE.w}px;height:${PHONE.h}px;border-radius:${PHONE.r}px;
  box-shadow:0 0 0 9px #050403, 0 0 0 11px #3a3330, 0 40px 120px rgba(0,0,0,.55)"></div>`, "bezel.png")
// Phone mask, at the phone's size.
await p.setViewportSize({ width: PHONE.w, height: PHONE.h })
await p.setContent(`<body style="margin:0;background:#000"><div style="width:${PHONE.w}px;height:${PHONE.h}px;border-radius:${PHONE.r}px;background:#fff"></div>`)
await p.screenshot({ path: `${OUT}/layers/mask.png` })
await p.setViewportSize({ width: 1920, height: 1080 })
for (const [i, s] of scenes.entries()) {
  if (s.caption === "END") {
    await shot(`<div style="position:absolute;inset:0;background:#0e0b09;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px">
      <div style="font-size:160px;font-weight:800;letter-spacing:-.04em;color:#ff9a5a">Polo</div>
      <div style="font-size:46px;opacity:.9">The guide that walks with you.</div>
      <div style="font-size:30px;opacity:.6;margin-top:18px">Voice in, OpenUI out · Built with OpenUI · @openuidev · #BurnTheChat</div></div>`, `scene${i}.png`, false)
    continue
  }
  await shot(`<div style="position:absolute;left:150px;top:0;bottom:0;width:920px;display:flex;flex-direction:column;justify-content:center;gap:34px">
    <div style="font-size:30px;font-weight:600;opacity:.7"><b style="color:#ff9a5a">Polo</b> · a voice travel guide</div>
    ${s.tag ? `<div style="align-self:flex-start;font-size:28px;font-weight:600;padding:10px 24px;border-radius:999px;background:rgba(255,154,90,.16);color:#ffc29b">${s.tag.replace(/</g, "&lt;")}</div>` : ""}
    <div style="font-size:66px;line-height:1.1;font-weight:700;letter-spacing:-.02em">${s.caption}</div></div>`, `scene${i}.png`)
}
await b.close()
