# Demo video

A 60-second, 60 fps demo of Polo with a live voice call, recorded from the real app.

- **Voice:** OpenAI Realtime is played by a second page in the same browser (`PEER` in `record.mjs`). It answers the WebRTC offer, sends the realtime events (speech started/stopped, tool calls, audio buffer started/stopped) and streams the lines in `audio/` (ElevenLabs). The app's own code runs the call: aura, tools, screens. The traveler's lines go into the mic.
- **Smooth:** the page runs 5× slower while it's captured (timers, animations and audio), then the frames are sped back up. Without a GPU the blurred glow behind the screens only draws ~10 fps in real time.
- **Stage:** only the phone is captured; `stage.mjs` renders the background and captions and `build.py` composes them with ffmpeg.

It's a scripted stand-in: for the submission, record the real thing with the OpenAI key.

```bash
# app on :3000 with local Supabase, and the fake OpenAI (OPENAI_BASE_URL=http://127.0.0.1:4010/v1)
node e2e/fake-openai.mjs &
mkdir -p /tmp/polo-video
node e2e/demo-video/record.mjs http://localhost:3000 /tmp/polo-video
node e2e/demo-video/stage.mjs /tmp/polo-video
(cd /tmp/polo-video && python3 -I "$OLDPWD/e2e/demo-video/build.py")
```
