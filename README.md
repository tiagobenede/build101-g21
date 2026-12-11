# Polo: a voice travel guide that answers with screens, not chat

Polo is a travel companion you talk to. It knows where you are, what you like, what is nearby and what is
on your itinerary today. When it answers, you don't get a chat bubble: you get **the right screen for that
answer**, generated on the fly with [OpenUI](https://www.openui.com/) and drawn with our own components.
You tap and pick from it, and the next screen follows.

> Spanish docs (full setup, push notifications, cost notes): [docs/README.es.md](docs/README.es.md).

**Live demo:** https://build101-g21.vercel.app. Pick a demo account (Lucas or Nicolas) and open the voice
screen. Press **Hablar con Polo** (talk to Polo), or, with no microphone, tap one of the chips under
**O probá sin voz** (try it without voice). The app and the voice are in Spanish (Rioplatense).

## What it does

- **Talk, don't type.** Full-duplex voice with OpenAI Realtime over WebRTC: interrupt it any time.
- **Every answer is a screen.** "What can I see in an hour?" becomes a featured place with photo, opening hours
  and walking minutes, plus alternatives. "Take me there" becomes a live walking map. "Plan my afternoon"
  becomes a timeline that respects your fixed plans. "How do I ask for the bill?" becomes a phrase card that
  speaks for you. A photo of a building becomes "you're standing in front of…" with its story.
- **Tap to keep going.** Each screen ends with 2–3 next steps the model proposes ("Compare them",
  "Something outdoors", "Plan my afternoon"). Comparison rows have **Ir** (go), timeline stops have **+** to add them to your
  plan at that time, and every tap tells the voice agent what happened, so voice and screen stay one assistant.

## How OpenUI is used

```
voice agent (OpenAI Realtime) ──tool result: place ids──▶ POST /api/genui
                                                          │ 1. builds real data: places, walk minutes,
                                                          │    opening hours, weather, today's itinerary
                                                          │ 2. small text model writes OpenUI Lang
                                                          ▼
                     DATA:{json}\n  +  streamed OpenUI Lang
                                                          │
                                                          ▼
                     <Renderer library={genUiLibrary}>  ──▶ our React components
```

- **One library, two sides.** [`src/lib/genui/library.ts`](src/lib/genui/library.ts) defines every component
  once (name, zod schema, description) with `defineComponent` / `createLibrary` from `@openuidev/lang-core`.
  The server builds it with no renderers, only to generate the system prompt; the client builds it with React
  components ([`src/components/genui/genui-library.tsx`](src/components/genui/genui-library.tsx)).
- **Components:** `Screen`, `Say`, `PlaceHero`, `PlaceList`, `RouteMap`, `Compare`, `Timeline`/`Stop`,
  `Weather`, `Phrase`, `Story`, `Seen`, `Refine`.
- **The model composes, it can't invent facts.** Components take place **ids**; names, ratings, walking minutes,
  photos and opening hours are looked up from the `DATA` line the server sends first. A made-up id renders nothing.
- **Streaming.** `@openuidev/react-lang`'s `<Renderer>` draws the screen while the OpenUI Lang arrives
  ([`src/components/genui/genui-panel.tsx`](src/components/genui/genui-panel.tsx)). Tap **Ver OpenUI Lang**
  under any screen to watch the code the model wrote.
- **One assistant.** The screen shows exactly the places returned by the voice agent's last place tool, in its
  order ([`src/lib/genui/screen-from-tool.ts`](src/lib/genui/screen-from-tool.ts)). Without voice (a chip), the
  request is marked `candidates: true` and the model picks 1–3 of the nearby places itself.
- **Fast and cheap.** Default model `gpt-6-luna` with no reasoning: ~0.9 s to the first line, ~1.3 s for a full
  screen, about US$0.0002 per screen. `GENUI_MODEL` changes it; with `GROQ_API_KEY` it runs on Groq.
- **Checked.** [`src/lib/genui/library.test.ts`](src/lib/genui/library.test.ts) parses every prompt example with
  OpenUI's own parser, so the prompt and the schemas can't drift apart.
- **Component gallery:** `/dev/genui` (development only) renders every component with sample data.

## Run it locally

Requirements: Node 20.9+ and Docker running.

```bash
npm install
cp .env.example .env.local   # add OPENAI_API_KEY; Google keys are optional
npx supabase start           # local Postgres + Auth (first run downloads images)
npm run dev                  # http://localhost:3000
```

Log in with a demo account (they live in `supabase/seed.sql`): Lucas starts by the Seine near the Louvre,
Nicolas in Union Square, New York. Use Chrome with headphones for voice.

| Command | What it does |
|---|---|
| `npx vitest run` | Unit tests |
| `npx eslint .` | Lint |
| `npx supabase db reset` | Rebuild the local DB from migrations and seed |

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · Tailwind 4 + shadcn/ui · Supabase (Postgres with RLS, Auth)
· OpenAI Realtime · OpenUI (`@openuidev/react-lang`, `@openuidev/lang-core`) · Google Places and Maps · ElevenLabs TTS.

## Deploy

- **App:** Vercel, with the variables from `.env.example`.
- **Database:** Supabase Cloud. `npx supabase link --project-ref <ref>` then `npx supabase db push`; on an empty
  database, `npx supabase db push --include-seed` also creates the demo accounts.
- **Keep-alive:** Supabase's free plan pauses a project after 7 days without activity. `vercel.json` calls
  `/api/health` once a day, which runs one small query. Set `CRON_SECRET` in Vercel to make it answer only the cron.

Built in one day at build101, and polished for Thesys' Burn the Chat.
