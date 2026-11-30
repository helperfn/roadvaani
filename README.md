# RoadVaani

**Speak a road problem. We report it.** A voice-first app for people in India who see potholes, broken streetlights, garbage or waterlogging while riding or driving. Say one sentence in Hindi, Kannada, Tamil, Telugu or English (or a mix). The app understands it, reads it back, and files a report with your location. No typing, no login.

Built for the WSIPR x Scalar hackathon, Round 2 (theme: public infrastructure and civic services).

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:3000**. It starts without any `.env` file and without any API keys.

To use another port: copy `.env.example` to `.env` and change `APP_PORT`.

> Use **Chrome or Edge** for the microphone. `localhost` counts as a secure page, so the mic works. Any other host needs HTTPS.

## Try it in 60 seconds

1. Tap the big mic. Allow microphone and location.
2. Say: **"Pothole, left lane, very deep."** The app answers "Pothole, severe, near your location. Say yes to send." Say **"yes"** (or stay silent for 4 seconds).
3. Try a mix: **"Silk Board ke paas bada gaddha hai."** The app replies in Hindi.
4. Try a number plate: **"violation KA zero one A B one two three four."** The app reads the plate back one character at a time.
5. Open the **List** tab and tap **Load sample data**: spots reported by several people rise to the top. The **Map** tab shows them on OpenStreetMap.

No mic? Open "No mic? Try demo phrases or type" on the first screen. Demo phrases run the same understanding, confirmation and saving steps without the microphone.

## What the one core flow does

| Step | What you say | What the app says and shows |
|---|---|---|
| 1 | Tap the mic (or say "Road Vaani" with hands-free on) | Beep, "Listening…" |
| 2 | "Pothole, left lane, very deep" | Shows what it heard |
| 3 | (nothing) | Finds your location with the browser Geolocation API |
| 4 | (nothing) | Speaks and shows: "Pothole, severe, near your location. Say yes to send." |
| 5 | "yes" / "haan" / "ಹೌದು" / "ஆம்" / "అవును", or silence for 4 s | "Reported. ID 4822. Thank you." and a pin on the map |

## When things go wrong

| Problem | What the app does |
|---|---|
| Noise (recognizer confidence below 0.6) | "Too noisy, please say it again." After two failures it shows big tap buttons (pothole, streetlight, garbage, water, broken road) |
| Accents and spelling variants | Keyword lists with many spellings plus fuzzy matching ("gaddha", "gadda", "kuzhi", "gundi", "potthole" all mean pothole) |
| Mixed languages | All five languages are matched at once. The reply uses the language you spoke most |
| Misheard | Always reads back before sending. "No" / "nahi" / "illa" reopens the mic. After three misses it shows the tap buttons |
| Unknown hazard | Asks once: "Is this a pothole, streetlight, garbage, or water?" |
| No GPS | "Can't find location. Please say the landmark." and saves the spoken landmark |
| Silence | "I didn't hear anything." and stops listening |
| Bad number plate | Checks the Indian format and state code. "That doesn't look like a valid number plate. Please repeat." |

## What is real and what is simplified in this prototype

- Real: voice in and out, five-language understanding, confirmation, number-plate parsing, on-device storage, priority list, OpenStreetMap map, optional camera photo.
- Simplified: reports are saved on the device (localStorage). There is no server and no hand-off to a city system yet. Speech recognition uses the browser's built-in service (Chrome sends audio to Google's speech servers), so it needs internet and no key. The Android app with an on-device recognizer and a rolling 10-second video buffer is the finale build.

## Dependencies and what happens if they fail

| Dependency | Used for | If it is costly or stops |
|---|---|---|
| Browser Web Speech API | Speech to text, text to speech | Tap buttons and demo phrases still work. Planned swap: on-device models (Whisper / Vosk) |
| OpenStreetMap tiles | Map background | Reports still save and list. The map shows a note |
| Browser Geolocation | Location | Asks for a spoken landmark instead |

No paid API and no secret key is used anywhere.

## Project layout

```
docker-compose.yml   one-command start (port 3000)
Dockerfile           nginx serving the static app
nginx.conf
.env.example         optional settings (APP_PORT)
web/
  index.html         single screen + Map and List tabs
  app.js             voice flow, storage, list, map
  parser.js          understanding: hazards, severity, language, yes/no, number plates
  i18n.js            spoken and on-screen replies in 5 languages
  style.css          dark, high-contrast UI
  vendor/            Leaflet (bundled, no CDN)
tests/
  parser.test.js     node tests/parser.test.js
  e2e.py             headless Chrome check with a scripted fake microphone
```

## Tests

```bash
node tests/parser.test.js                       # understanding logic, no dependencies
python3 tests/e2e.py http://localhost:3000      # full voice flow (needs Playwright + Chrome)
```
