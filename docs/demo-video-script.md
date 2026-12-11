# Polo: 60-second demo video script

The story in one line: **a chatbot answers you; Polo walks with you.** Every answer is a screen
generated with OpenUI. You can tap it, it takes you somewhere, and it changes your day.

## Before recording

1. Use the deployed app with the real OpenAI key (voice and screens), deployed from the `burn-the-chat` branch. The local stand-in is for tests only.
2. Profile → **Reset demo**, so Lucas starts on Rue de Rivoli, ~3 min from the Louvre, with his 19:30 meeting.
3. Record the phone screen (or a 390×844 browser window) with sound on. Speak clearly, one request at a time.
4. Run through it once off camera: the first voice connection is the slowest.
5. Keep the EN switch on English (login page, top right).

## Shot list

| Time | On screen | What you do / say | Voiceover or caption |
|---|---|---|---|
| 0:00–0:05 | Login page | Tap **Try the demo** | *"Ask a chatbot where to go in Paris and you get paragraphs. Meet Polo."* |
| 0:05–0:15 | Talk screen; the blob listens | Say: **"What's worth seeing around here?"** Polo answers by voice while the screen streams in | Caption: *Every answer is a screen, generated with OpenUI* |
| 0:15–0:22 | Place card with photo, walk time, open hours | Tap **Take me** → walking map. Move the joystick a bit: the minutes drop | *"Tap and it takes you there."* |
| 0:22–0:27 | Compare table | Tap the chip **Compare them** | *"No typing: the next step is a tap."* |
| 0:27–0:37 | Afternoon plan | Say: **"Plan my afternoon."** The plan keeps the 19:30 meeting (lock icon). Tap **Add all to my day** | *"It plans around what you already have and puts it in your day."* |
| 0:37–0:42 | Your day | Say: **"What's my day?"** Polo draws the day: stops marked **Added by Polo**, the 19:30 meeting, **Up next** highlighted. Tick one off | *"No tabs, no home screen. You ask, it draws."* |
| 0:42–0:50 | Back on the plan screen | Tap **What a chatbot would say**, scroll the wall of text, pause on the line under it ("N words, ~N s to read and not a single button"). Tap **Back to the screen** | *"Same answer from a chatbot: hundreds of words and nothing to tap."* |
| 0:50–0:55 | Same screen | Tap **View OpenUI Lang** | *"Under the hood: OpenUI Lang streamed by the model, drawn with our own components."* |
| 0:55–1:00 | End card | Polo icon + "Polo — the guide that walks with you" + "Built with OpenUI · @openuidev" | *"Burn the chat."* |

If you have 10 more seconds, use them on the translator (the button next to the camera, then "They speak" / "I speak") or the
camera (photo of the Louvre pyramid → "You're in front of the Louvre" + its story) after 0:42.
Both are strong but optional.

## Tips

- Cut the dead air while the voice connects (0:05) and while screens stream if it takes >2 s.
- The real model picks its own follow-up chips. If **Compare them** isn't offered, just say "Compare them".
- Captions matter: many people watch muted. Put the italic lines on screen.
- Don't show a map error. If Google Maps fails in the deployment, skip **Take me** and go straight to Compare.
- The 19:30 meeting only shows if the demo clock is before it. Reset the demo right before recording.

## Post draft (X / LinkedIn)

> Chatbots answer travel questions with paragraphs. We built the opposite.
>
> Polo is a voice travel guide: you talk, and every answer is a screen generated with @openuidev's OpenUI. Tap to walk there, compare places, or add the whole afternoon to your day.
>
> Flip any screen to "what a chatbot would say" to see the wall-of-text version. 🔥
>
> Try it: https://build101-g21.vercel.app · #BurnTheChat
