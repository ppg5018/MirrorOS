# MirrorOS — CLAUDE.md

Complete context for AI-assisted development. Read this before touching any file.

> After completing a task your code will be reviewed by codex — work accordingly. Prefer accuracy, follow the conventions below, and keep the mirror resilient (a stray throw must never take the whole display down).

---

## What This Is

MirrorOS (product name **Mira**) is an AI-powered smart mirror running on a **Raspberry Pi 4** (target hardware, 1GB RAM) in **Pune, India**. It runs fullscreen in a Chromium kiosk. A Node.js + Express backend serves a vanilla JS frontend. The user interacts by voice (wake word, default "jarvis") or via a companion app on their phone.

The mirror owner's name is **Arjun**. Timezone is **Asia/Kolkata (IST)**. Responses may be English, Hindi, or Hinglish.

The Pi runs three PM2 processes: the Node backend, the Python voice loop, and the Python PIR sensor loop (see Deployment).

---

## Tech Stack

| Layer | Tech |
|---|---|
| Backend | Node.js (**20+**, required by Baileys and `open`), Express 4, Socket.io 4 |
| Frontend | Vanilla JS — no React, no Vue, no bundler, no build step |
| AI | Anthropic Claude (`claude-haiku-4-5`) via `@anthropic-ai/sdk` |
| Wake word | **openWakeWord** (Python, `server/voice/wakeword.py`) — open-source, no cloud, no access key. Default keyword `jarvis`; supports custom `.onnx` models |
| Speech-to-text | **Sarvam Saarika** only (cloud, Hinglish-aware; `server/voice/transcribe.py`) — **`SARVAM_API_KEY` is required**; without it the mirror cannot hear commands. Offline STT (Whisper) was removed deliberately: it pulls in PyTorch (~1.5 GB installed, ~800 MB resident) on a 2 GB Pi and took 30–60 s per utterance. Don't re-add a local STT engine |
| Text-to-speech | **Sarvam Bulbul** (cloud) if `SARVAM_API_KEY` set, else **Piper** neural offline, else `pyttsx3` (`server/voice/speak.py`) |
| Music | Spotify Web API (control) + Raspotify/librespot Connect device on the Pi (audio) — **no** Web Playback SDK |
| WhatsApp | **Baileys** (`@whiskeysockets/baileys`) — QR-linked, message reading |
| Calendar/Gmail | Google APIs via OAuth2 (`googleapis`) |
| Fitness data | ExerciseDB API |
| Weather | OpenWeatherMap API |
| Lyrics | LRCLIB (free, no key needed) |
| HTTP (server) | `node-fetch` v2 — **never axios** |
| Process mgr | PM2 (`ecosystem.config.js`) |
| Logging | `pino` (`server/logger.js`) |
| Hardware | PIR motion sensor + WS2812B LED strip + INMP441 I2S mic (Python, GPIO) |

The `open` npm package is ESM-only (v11) — use `await import('open')`, never `require('open')`.

---

## Design System

- **Background:** `#000000` pure black — always
- **Accent / teal:** `#4af0c4`
- **Fonts:** `Space Mono` (headings, active elements, mono data), `DM Sans` (body), `Inter` (dashboard UI)
- **No gradients** on text, no rounded cards, no shadows — minimal and dark
- Accent used for: current lyric, active states, progress fills, glow effects
- All animations use `transform` and `opacity` only — never layout-triggering properties

---

## Project Structure

```
MirrorOS/                         ← on the Pi: /home/mira/Desktop/MirrorOs (lowercase "s"; Linux paths are case-sensitive)
├── server/
│   ├── index.js                  ← Express app, Socket.io, auth wiring, route registration, boot sequence
│   ├── logger.js                 ← pino logger + request middleware
│   ├── scheduler.js              ← Morning briefing cron + PIR-triggered briefing + midnight habit rollover
│   ├── google-auth.js            ← Google OAuth helper
│   ├── alarms.js                 ← Wall-clock alarms — load, 15s checker, ring/snooze/stop (config/alarms.json)
│   ├── reminders.js              ← One-shot spoken reminders, persisted + rescheduled on boot (config/reminders.json)
│   ├── speech.js                 ← speakText(): queued speak.py calls for reminders + briefings (never rejects)
│   ├── pairing.js                ← /pair page: 6-digit code shown on the mirror → phone gets the key cookie
│   ├── user-config.js            ← Reads config/user.json: owner's name, city, weight, briefing time
│   ├── wakeword.js               ← Active wake phrase + phrases that have a model (mirrors wakeword.py's resolution)
│   ├── ai/
│   │   ├── claude.js             ← Claude calls, tool schemas, SYSTEM_PROMPT, conversation memory, TOOL_TO_WIDGET
│   │   └── functions.js          ← Tool implementations (call internal API via get()/post()) + widget normalization
│   ├── middleware/
│   │   └── auth.js               ← Shared-secret guard: corsOptions, socketAuth, requireAuth, setKeyCookie
│   ├── routes/                   ← One Express router per feature (see API Routes)
│   ├── helpers/
│   │   └── spotify-auth.js       ← Spotify token load/refresh from config/spotify-token.json
│   ├── fitness/
│   │   ├── workout-engine.js     ← Singleton, passed io, manages workout state + timers
│   │   ├── exercise-library.js
│   │   ├── calorie-calculator.js
│   │   └── history-tracker.js    ← Appends to data/workout-history.ndjson
│   ├── utils/
│   │   ├── bounded-cache.js      ← LRU + TTL cache (caps memory on the Pi)
│   │   ├── percent.js            ← percent(value, fallback) — clamps to 0–100, keeps a real 0
│   │   ├── next-cron.js          ← Next time a cron expression matches, in IST
│   │   ├── safe-error.js         ← safeError(err) — strips API keys/paths from URLs before logging
│   │   ├── system-status.js      ← Real CPU temp, memory, disk, Wi-Fi for /api/status (null when unavailable)
│   │   ├── network.js            ← getLanIP(), getMirrorBaseURL(), getGoogleRedirectURI()
│   │   └── safe-path.js          ← isValidWorkoutId(), safeWorkoutPath() — path-traversal guard
│   ├── whatsapp/
│   │   ├── client.js             ← Baileys connect, QR, in-memory messageStore (LRU, ~40 contacts)
│   │   └── contacts.js           ← Saved contact names (config/whatsapp-contacts.json)
│   ├── voice/
│   │   ├── wakeword.py           ← openWakeWord always-listening loop; records → transcribe → /api/voice → speak
│   │   ├── transcribe.py         ← Sarvam Saarika only; exit 3 = STT unavailable (no key / Sarvam down)
│   │   ├── speak.py              ← Sarvam Bulbul, Piper, or pyttsx3
│   │   ├── mic.py                ← Picks the recording device (MIC_DEVICE → "mirror_mic" → default; PM2 sets mirror_raw)
│   │   └── piper-voices/         ← en_US-amy-medium.onnx (downloaded once)
│   ├── sensors/
│   │   └── pir.py                ← HC-SR501 on GPIO; screen on/off; POST /api/sensors/motion
│   └── led/
│       └── controller.py         ← WS2812B strip; python3 controller.py <mode> [brightness]
├── public/                       ← Served static; all frontend lives here (no build step)
│   ├── index.html                ← Main dashboard (fullscreen mirror UI)
│   ├── companion/index.html      ← Phone companion app
│   ├── karaoke.html              ← Karaoke mode (separate page)
│   ├── karaoke-remote.html       ← Phone companion for karaoke
│   ├── fitness.html              ← Fitness mode
│   ├── fitness-history.html
│   ├── setup.html                ← Phone onboarding wizard
│   ├── setup-guide.html
│   ├── css/                      ← mirror.css, overlays.css (alarm, pairing code, live messages — shared), karaoke.css, karaoke-remote.css, fitness.css, fitness-history.css, screensaver.css
│   ├── js/
│   │   ├── main.js               ← Dashboard boot, clock, weather, calendar, tasks, notifications, wallpaper
│   │   ├── viewport.js           ← Canvas scale + rotation, shared by the dashboard and the workout page
│   │   ├── pair-overlay.js       ← Shows the pairing code on the mirror
│   │   ├── mirror-live.js        ← Alarms, replies, reminders and voice status on the workout page
│   │   ├── companion-controls.js ← Phone app: Spotify card, workout builder, slideshow settings
│   │   ├── companion-live.js     ← Phone app: real device, workout and memory data ([data-live] elements)
│   │   ├── socket.js             ← Socket.io client — all dashboard socket listeners
│   │   ├── spotify-player.js     ← Spotify Connect control (no SDK); polls /devices for the Mira speaker
│   │   ├── music-widget.js       ← Now Playing widget
│   │   ├── slideshow.js          ← Photo gallery panel: rotation, voice control, settings
│   │   ├── screensaver.js        ← Screensaver / video wallpaper mode
│   │   ├── alarm-widget.js
│   │   ├── news-ticker.js
│   │   ├── backlight.js
│   │   ├── weather-icons.js
│   │   ├── media.js
│   │   ├── fitness-widget.js / fitness-ui.js / fitness-history.js
│   │   ├── karaoke-page.js       ← Full karaoke page logic
│   │   ├── karaoke-remote.js     ← Phone remote logic
│   │   └── modes/karaoke.js      ← Dashboard listener — redirects to /karaoke on mode:karaoke
│   ├── fonts/ + css/fonts.css    ← All fonts and icons, served locally — never link Google Fonts or a CDN
│   ├── vendor/                   ← lucide, qrcode (local copies; pages must work without internet)
│   ├── uploads/photos/           ← Slideshow photos (served at /uploads)
│   └── screensaver/              ← Uploaded videos + thumbnails (served at /screensaver)
├── config/                       ← Runtime state + secrets (gitignored)
│   ├── api-key                   ← Auto-generated shared secret (0600) if MIRROR_API_KEY unset
│   ├── spotify-token.json        ← Spotify OAuth token
│   ├── google-token.json         ← Google OAuth token
│   ├── user.json                 ← Owner profile + setupComplete flag
│   ├── alarms.json / reminders.json
│   ├── wakeword.json             ← Optional custom wake-word model pointer
│   ├── screensaver.json / wifi.json / setup-complete.json
│   └── whatsapp-auth/            ← Baileys multi-file auth state
├── data/
│   ├── workouts/                 ← Workout JSON definitions
│   ├── gifs/                     ← Exercise animation GIFs (served at /data/gifs)
│   ├── tasks.json                ← Task list when Google Tasks isn't linked
│   ├── habits.json               ← Habits + per-day history
│   ├── exercises.json
│   └── workout-history.ndjson    ← Append-only workout log
├── scripts/                      ← Setup + ops (spotify-auth.js, google-auth.js, setup-*.sh, health-check.sh, update.sh…)
├── src/                          ← ⚠️ Unused React/shadcn design export — NOT wired into the running mirror (see Dead / Separate Code)
├── landing/                      ← ⚠️ Separate marketing/SEO site (Mira) — NOT served by the Node backend
├── ecosystem.config.js           ← PM2: backend + voice + pir processes
├── requirements.txt              ← Python deps (openWakeWord, piper-tts, pyaudio, soundfile…)
└── .env                          ← All secrets (see Environment Variables)
```

---

## Pages / URL Routes

| URL | File | Purpose |
|---|---|---|
| `/` | `public/index.html` | Main dashboard — fullscreen mirror |
| `/companion` | `public/companion/index.html` | Phone companion app |
| `/karaoke` | `public/karaoke.html` | Karaoke mode (full page takeover) |
| `/karaoke/remote` | `public/karaoke-remote.html` | Phone remote for karaoke |
| `/fitness` | `public/fitness.html` | Active workout mode |
| `/fitness/history` | `public/fitness-history.html` | Workout history |
| `/pair` | inline HTML in `server/pairing.js` | Enter the code shown on the mirror (only page open to unpaired devices) |
| `/setup` | `public/setup.html` | Phone onboarding wizard |
| `/setup-guide` | `public/setup-guide.html` | Setup help page |
| `/reconnect` | inline HTML in `server/index.js` | Quick re-auth launcher (redirects to `/setup`) |
| `/auth/google/callback` | inline in `server/index.js` | Google OAuth callback (localhost redirect on the Pi) |
| `/auth/callback` | inline in `server/index.js` | Legacy alias → `/auth/google/callback` |

Static mounts: `/uploads` (photos, 1d cache), `/data/gifs` (7d immutable), `/screensaver` (videos/thumbs, 7d), plus `public/` (1h cache).

---

## Auth Model

Every page, static file, `/api/*` route and the Socket.io handshake are protected by a single shared secret (`server/middleware/auth.js`). **Never hand the key to a device that hasn't paired** — being on the Wi-Fi is not proof of ownership.

- **Secret source (priority):** `MIRROR_API_KEY` env → `config/api-key` file (mode `0600`) → auto-generated on first run. Generated keys start with `v2_`; an older file is replaced once, so phones paired before the change pair again.
- **Loopback is exempt.** Requests from `127.0.0.1` / `::1` skip auth — this is how the kiosk browser, `wakeword.py`, the scheduler, and internal `functions.js` `get()/post()` calls work without a key. The mirror's own LAN address counts too, so a kiosk opened at `mira.local` works.
- **Phones and other browsers** pair once (`server/pairing.js`): an unpaired page request redirects to `/pair`, the mirror shows a 6-digit code (`pair:show`, sent only to loopback sockets in room `kiosk`), and the right code sets the httpOnly `mirror_key` cookie. Codes last 5 minutes; 5 wrong tries lock pairing for 60 s.
- **First-run setup QR** carries a 15-minute `?pair=<token>` so the setup phone needs no code. `/api/setup/qr-data` returns it only to loopback and only until setup is complete.
- **Programmatic clients** may pass the key as `X-API-Key` header, `?key=` query param, or Socket.io handshake `auth.key` / `query.key`.
- **CORS** (`auth.corsOptions`) allows localhost + private LAN ranges (`10.*`, `192.168.*`, `172.16–31.*`) with credentials.

When adding routes, mount them under `/api/*` so the guard applies. Internal server-to-server calls hit `http://localhost:PORT` and are auto-trusted by the loopback exemption.

---

## API Routes

Registered in `server/index.js`. All under `/api/*` (guarded except loopback).

| Prefix | Router | Notes |
|---|---|---|
| `/api/weather` | `routes/weather.js` | OpenWeatherMap |
| `/api/calendar` | `routes/calendar.js` | Google Calendar |
| `/api/gmail` | `routes/gmail.js` | Gmail preview + name |
| `/api/whatsapp` | `routes/whatsapp.js` | Messages, unread count, `GET /qr` for pairing, `POST /read {id}` (dismiss) |
| `/api/tasks` | `routes/tasks.js` | `GET` / `POST` / `DELETE {text}` / `PATCH {text}` (complete) |
| `/api/habits` | `routes/habits.js` | `GET`, `POST`, `PATCH /check`, `PATCH /uncheck`, `DELETE` — streaks derived, not stored |
| `/api/alarm` | `routes/alarm.js` | `GET` / `POST` / `PATCH` (enable/disable) / `DELETE`; `POST /snooze`, `POST /stop` |
| `/api/backlight` | `routes/backlight.js` | `{ mode?, brightness? }` — fire-and-forget; leaving out `mode` keeps the current colour |
| `/api/voice` | `routes/voice.js` | **Main AI entry** — `POST { text }` → Claude → tool → `{ reply, tool }`; also `POST /state`, `POST /volume` |
| `/api/status` | `routes/status.js` | Real device readings (`system`) + which services are connected (`integrations`) |
| `/api/auth-status` | `routes/auth-status.js` | Which services are connected |
| `/api/briefing` | `routes/briefing.js` | Morning briefing (also `GET /api/briefing/status-full` inline in index.js) |
| `/api/media` | `routes/media.js` | `POST /pause`, `POST /resume` (used by voice loop to duck audio) |
| `/api/music` | `routes/music.js` | Music helpers |
| `/api/news` | `routes/news.js` | Headlines (NewsAPI) — also used by the `get_news` tool |
| `/api/spotify` | `routes/spotify.js` | See Spotify table below |
| `/api/quote` | `routes/quote.js` | `GET` current, `POST /refresh`; exports `{ router, setupQuoteCron }` |
| `/api/photos` | `routes/photos.js` | Slideshow photo CRUD |
| `/api/fitness` | `routes/fitness.js` | `GET /workouts`, `GET /state`, `POST /start`, `POST /action` (`pause` / `resume` / `skip` = one set / `next_exercise` / `stop`), `POST /workouts` (custom) |
| `/api/karaoke` | `routes/karaoke.js` | `GET /lyrics?artist=&track=&album=` — LRCLIB fetch + parse, 24h cache |
| `/api/screensaver` | `routes/screensaver.js` | Upload/list/delete videos, settings, `POST /trigger` |
| `/api/setup` | `routes/setup.js` | Onboarding: status, user-profile, `GET /wakeword` (active phrase + options), Google/Spotify auth URLs + paste-url, WhatsApp QR, complete |
| `/api/sensors/motion` | inline in `index.js` | PIR → emits `motion` + may trigger briefing |

### No invented data
Weather, calendar, news and tasks never return samples. When a source is missing or failing they return `connected: false` with `reason: 'not_configured' | 'not_connected' | 'error'`; weather and news may serve the last real reading with `stale: true` for a few hours. Every client (dashboard, companion, setup, Claude tools) must show that state rather than an empty or made-up one.

### Spotify — `/api/spotify/`
| Endpoint | Purpose |
|---|---|
| `GET /status` | Connection status |
| `GET /search?q=` | Search tracks |
| `GET /now-playing` | Currently playing track |
| `GET /position` | Position ms + track — **500ms cache** — used by karaoke sync |
| `GET /analysis?track_id=` | Beat timestamps for visualizer — **cached permanently** |
| `POST /play` | Play by URI |
| `POST /control` | pause/resume/next/prev/volume/shuffle |
| `GET /recently-played` | Last 10 tracks |
| `GET /top-tracks` | Top tracks (short term) |
| `GET /liked-songs` | Liked songs (20) |
| `GET /playlists` | User playlists |
| `GET /devices` | Connect devices + which one is Mira's speaker (`isTarget`) |

`/position` returns `track: null` without a Spotify token. Set `SPOTIFY_MOCK=true` to get a pretend song ("Tum Hi Ho") for working on karaoke.

### Spotify audio routing — how music reaches the mirror

Two separate connections. **Control** is the Web API (OAuth token in
`config/spotify-token.json`). **Audio** is a Raspotify/librespot Spotify Connect
device running on the Pi, named `Mira` — the backend only *targets* it, it never
streams audio itself.

`resolveDevice()` in `server/routes/spotify.js` looks up that device by name and
**refuses to play if it is missing** rather than falling back to whatever phone
or TV happens to be active — a silent fallback hijacks the owner's other devices
and hides the fact that librespot is down. `/play` and `/control` then return
**409 `{ code: 'no_target_device' }`**, which `playOnMira()` in `functions.js`
turns into a spoken explanation. Set `SPOTIFY_ALLOW_FALLBACK_DEVICE=true` to
restore the old any-device behaviour.

librespot only appears in `/me/player/devices` **after** the owner selects it
once from the Spotify app on the same Wi-Fi (zeroconf linking; Premium required).
Its device id changes on every restart, so `withFreshDevice()` re-resolves and
retries once on a 404.

Diagnose with `npm run spotify:devices`.

### Karaoke lyrics
`GET /api/karaoke/lyrics?artist=&track=&album=` → LRCLIB fetch, parse LRC (standard + Enhanced), add estimated word timings — 24h cache. Returns `{ synced, lines: [{ time, text, words:[{time,text}] }] }` or `{ error: 'not_found' }`.

---

## AI Tools (Claude function calls)

Model: **`claude-haiku-4-5`**. Schemas live in `server/ai/claude.js` (`tools[]`), implementations in `server/ai/functions.js` (`functions{}`). The system prompt caps replies at 2–3 spoken sentences, no markdown.

| Tool | What it does |
|---|---|
| `get_weather` | Fetch weather (optional `days`) |
| `get_calendar_events` | Today's calendar |
| `get_whatsapp_messages` | Unread messages, or `contact`-scoped; reads from Baileys `messageStore` |
| `get_tasks` | Task list |
| `add_task` | Add task (`priority` high/medium/low) |
| `complete_task` | Mark task done (checkmark) — used for any "finish/remove/done" intent |
| `delete_task` | Permanently delete a task |
| `manage_habits` | add / check / uncheck / remove / list habits with streaks |
| `set_backlight` | Change LED strip mode/colour/brightness |
| `play_music` | Spotify: search_and_play, play_liked/recent/top, play_playlist, pause/resume/next/prev, volume(_up/_down), shuffle |
| `set_reminder` | One-shot spoken reminder at `HH:MM` (persisted) |
| `alarm_control` | set / list / delete / enable / disable / snooze / stop wall-clock alarms |
| `control_slideshow` | Photo slideshow: next/prev/pause/resume/show/hide |
| `get_quote` | Get (`refresh:false`) or generate (`refresh:true`) the daily quote |
| `get_news` | Headlines from `/api/news` |
| `morning_briefing` | Aggregates weather + calendar + tasks + WhatsApp |
| `fitness_control` | start / pause / resume / skip (one set) / next_exercise / stop / status / list_workouts |
| `karaoke_control` | open / close / fetch_lyrics / play |
| `screensaver_control` | enter / exit |
| `control_widget` | show / hide / highlight any panel (or `all`); normalizes spoken synonyms |
| `control_display` | dim / brighten / set_brightness — the screen overlay, NOT the LED strip |

**`control_widget` vs `set_backlight` vs `control_display`:** widgets = on-screen panels; `set_backlight` = the physical LED strip (warm/party/red…); `control_display` = the screen dimming overlay. Keep these distinct.

**Adding a new tool:**
1. Add the schema to the `tools[]` array in `server/ai/claude.js`.
2. Add the implementation to the `functions` object in `server/ai/functions.js` (use the `get()` / `post()` helpers — they hit `http://localhost:PORT`).
3. Add intent mapping to `SYSTEM_PROMPT` in `server/ai/claude.js`.
4. Add to `TOOL_TO_WIDGET` in `claude.js` if it should highlight a widget (and mirror any widget name in `functions.js` `WIDGET_NAMES` / `WIDGET_ALIASES`).

The tool loop is agentic: one assistant turn may contain multiple `tool_use` blocks (e.g. "change X to Y" → `complete_task` + `add_task`), capped at `MAX_TOOL_ITERATIONS = 5`. Every `tool_use` must get a matching `tool_result` back or the API 400s.

---

## Socket.io Events

### Server → clients
| Event | Payload | Meaning |
|---|---|---|
| `ai-response` | `{ text, highlightWidget, historyDepth, isReminder? }` | Claude / reminder / alarm reply to speak + show |
| `voice-state` | `{ state, text }` | listening / transcribing / idle |
| `tasks-updated` | `{ tasks }` | Task list changed |
| `habits-updated` | — | Habits changed or midnight rollover |
| `music-update` | — | Spotify state changed — refetch |
| `spotify-play` | `{ uri }` | Nudge for dashboards to refresh Now Playing — the song is already playing, so clients must **not** call `/api/spotify/play` |
| `spotify-control` | `{ action, value }` | Control Spotify player |
| `media-pause` / `media-resume` | — | Duck/unduck audio (voice loop) |
| `mode:karaoke` | `{ track? }` | Go to karaoke page |
| `mode:dashboard` | — | Return to dashboard |
| `karaoke:line_change` | `{ lineIndex, text }` | Current lyric line changed |
| `karaoke:cmd` | `{ action }` | Remote command (offset_plus/minus, skip, exit) |
| `slideshow-control` | `{ action }` | Slideshow command |
| `slideshow-settings` | `{…}` | Slideshow config changed |
| `photos-updated` | — | Photo library changed |
| `screensaver:enter` / `screensaver:exit` | — | Screensaver toggle |
| `screensaver:library-updated` | — | Screensaver videos changed |
| `motion` | `{ motion, screenOn }` | PIR sensor event |
| `announcement` | `{ text }` | Text announcement |
| `notification` | `{…}` | Notification push |
| `widget-toggle` | `{ widget, visible }` | Show/hide widget |
| `widget-highlight` | `{ widget }` | Briefly highlight a widget |
| `display-brightness` | `{ action, level? }` | Screen dim overlay |
| `quote-update` | `{ text, author }` | New quote |
| `backlight-change` | `{ mode, brightness }` | LED strip updated |
| `alarms-updated` | — | Alarm list changed |
| `alarm:ring` / `alarm:stop` | `{…}` | Alarm fired / dismissed |
| `briefing:starting` / `briefing:complete` | `{ source, text? }` | Morning briefing lifecycle |
| `fitness:state` | `{ state }` | Workout state changed |
| `fitness:redirect` | `{ url }` | Navigate to fitness page |
| `fitness:next_exercise` / `fitness:rest_start` / `fitness:timer_tick` / `fitness:complete` | `{…}` | Workout progression |
| `whatsapp:qr` | `{ qr }` | Pairing QR string |
| `whatsapp:status` | `{ connected }` | WhatsApp connection state |
| `whatsapp:message` | `{ id, from, text, … }` | Incoming message |
| `whatsapp:read` | `{ id }` | Chat dismissed on one screen |
| `profile-updated` | `{ name }` | Name / city / briefing time saved in setup |
| `wakeword-changed` | `{ phrase }` | Wake phrase chosen in setup |
| `pair:show` / `pair:hide` | `{ code, expiresAt }` | Pairing code — **kiosk (loopback) sockets only** |
| `setup:step-complete` / `setup:complete` | `{ step, success }` | Onboarding progress |

### Client → server
| Event | Meaning |
|---|---|
| `announcement` | Push announcement text (rebroadcast) |
| `widget-toggle` | Toggle widget visibility (rebroadcast) |
| `karaoke:open` / `karaoke:close` | Enter/exit karaoke (triggers `mode:karaoke` / `mode:dashboard`) |
| `karaoke:line_change` | Current lyric line — server rebroadcasts to remote |
| `karaoke:cmd` | Remote control command — rebroadcast; `exit` also broadcasts `mode:dashboard` |

---

## Voice Pipeline

```
wakeword.py (openWakeWord — default keyword "jarvis", custom .onnx supported)
  → POST /api/media/pause                        ← duck Spotify
  → POST /api/voice/state { event: 'listening' } ← UI glows teal
  → records ~8s to /tmp (stops on silence)
  → transcribe.py  (Sarvam Saarika — no offline fallback; exit 3 → speaks "can't reach the speech service")
  → POST /api/voice/state { event: 'transcribing' }
  → POST /api/voice { text }
      → server/routes/voice.js
          → server/ai/claude.js processQuery()
              → Claude (claude-haiku-4-5) with tools + cached system prompt
              → functions.execute(toolName, input, io)   (agentic loop, ≤5 iterations)
              → io.emit('ai-response', { text, highlightWidget, historyDepth })
          → returns { reply, tool }
  → speak.py  (Sarvam Bulbul → Piper → pyttsx3)
  → POST /api/media/resume · POST /api/voice/state { event: 'idle' }
```

The dashboard's AI test input bar (`initTestInput()` in `main.js`) bypasses the wake word and calls `POST /api/voice` directly.

**Conversation memory** (`server/ai/claude.js`): last 5 exchanges (10 messages), 10-minute TTL. History is always plain `{role, content:string}` — never raw `tool_use` blocks. `lastToolContext` is injected into the next user message so follow-ups like "play that again" resolve. Reset phrases ("start over", "nevermind", "reset"…) clear it only when they are the **whole** sentence. Every user message ends with the current date and time (`nowNote()`), because the model has no clock; it stays out of the cached system prompt. The system prompt is sent with `cache_control: ephemeral`.

---

## Hardware & Scheduling

**PIR sensor** (`server/sensors/pir.py`, HC-SR501): controls screen power (`vcgencmd` / `xrandr`), turns the display off after `SCREEN_TIMEOUT` seconds of no motion, and POSTs `/api/sensors/motion`. Falls back to a no-GPIO simulation on dev machines.

**LED strip** (`server/led/controller.py`, WS2812B): invoked as `python3 controller.py <mode> [brightness]` from `/api/backlight`. Modes: warm, cool, focus, night, party, music_sync, red, green, blue, off. Strip not wired yet. Note `LED_PIN = 18` (pin 12) is now the mic's I2S clock — pick another pin when the strip is added.

**Microphone** (INMP441, I2S): VDD→pin 1, GND→pin 6, L/R→pin 9 (GND), SCK→pin 12 (GPIO18), WS→pin 35 (GPIO19), SD→pin 38 (GPIO20). `sudo bash scripts/setup-mic.sh` (run, reboot, run again) enables `dtoverlay=googlevoicehat-soundcard` and writes two ALSA devices to `/etc/asound.conf`. **`mirror_raw`** is the untouched hardware stream (48 kHz/S32 stereo; the mic is on ch0, ch1 is silent) — `wakeword.py` opens it (`MIC_DEVICE=mirror_raw`) and runs its own DSP in `MicDSP`: 100 Hz HPF + 7.2 kHz anti-alias LPF (one stateful SOS filter) → decimate ×3 to 16 kHz → fixed gain `MIC_DSP_GAIN_DB` (+13 dB: -35.5 dBFS speech → -22.5, openWakeWord's trained level) → soft clip → int16. **Not adaptive on purpose**: SNR is only ~11.6 dB, so an RMS-tracking AGC tracks the noise; if distance variation ever matters, use a slow peak-tracker bounded to ~[6, 15] dB, not an RMS loop. **Filter before gain**: ~97% of the mic's noise is below 50 Hz, and gaining it first (the old ALSA chain) clipped the speech away. `MicCapture.read()` is the only place audio is read. **`mirror_mic`** is the same stream with an ALSA softvol gain `MIC_GAIN_DB` (default 12; does not apply to `mirror_raw`) converted to any rate/format, used by `test-mic.py` and `test-voice.sh`. Check the DSP offline against a raw capture with `python3 scripts/check-mic-dsp.py /tmp/speech.wav`. The card is opened exclusively — stop `mirroros-voice` before running other mic tools. The overlay also claims GPIO16 (pin 36); keep it free.

**Scheduler** (`server/scheduler.js`):
- Fixed briefing at the time chosen in the setup wizard (`config/user.json`), else `BRIEFING_CRON` (default `0 7 * * *` IST). `reschedule()` applies a new time at once. It is skipped if one was given within the cooldown (e.g. triggered by motion).
- PIR auto-briefing: fires once when motion is seen inside the morning window (`BRIEFING_WINDOW_START`..`END:END_MIN`), respecting `BRIEFING_COOLDOWN_HOURS` and `BRIEFING_PIR_DELAY_MS`. Disable with `BRIEFING_PIR_TRIGGER=false`.
- Also schedules midnight habit rollover.
- Exports: `start(io)`, `stop()`, `reschedule()`, `briefingCron()`, `triggerScheduledBriefing(io)`, `triggerBriefing(io)`, `triggerBriefingFromPIR(io)`, `getBriefingStatus()`, `getNextBriefingTime()`.

**Persistence subsystems** — all init'd in `index.js` boot after `server.listen`:
- `alarms.init(io)` — loads `config/alarms.json`, runs a checker every ~15s; one-shot alarms self-remove, recurring repeat. An unanswered alarm stops after `ALARM_RING_MINUTES` (default 5); alarms due meanwhile queue and ring next.
- `reminders.init(io)` — reloads `config/reminders.json`, reschedules pending, fires any that came due while offline (within 2h).
- `quote.setupQuoteCron(io)`.
- WhatsApp connects 3s after boot (non-fatal if it fails — the mirror runs without it).

---

## Coding Conventions

### HTTP in server-side code
Always use the `get()` / `post()` helpers in `functions.js` (they hit `http://localhost:PORT`, trusted via loopback exemption). Never axios. Use `node-fetch` v2 elsewhere in the server.

```js
// CORRECT — in functions.js
const data   = await get('/api/spotify/position')
const result = await post('/api/tasks', { task: 'Buy milk', priority: 'low' })

// WRONG
const axios = require('axios')            // never
const { default: open } = require('open') // crashes — open is ESM-only; use await import('open')
```

### Route pattern
Spotify routes use the `safe()` wrapper for consistent error handling:
```js
router.get('/endpoint', safe(async (req, res) => {
  const data = await spotify('GET', '/me/...')
  res.json(data)
}))
```

### Caching
- Lyrics: 24h TTL, key `"artist::track".toLowerCase()`.
- Spotify position: 500ms TTL. Spotify analysis: permanent per `track_id`. Search: 30min TTL.
- Prefer `server/utils/bounded-cache.js` (`new BoundedCache({ max, ttl })`) for any new in-memory cache — the Pi has ~1GB RAM shared with Chromium + Python.

### Resilience
- `index.js` installs `uncaughtException` / `unhandledRejection` handlers — a stray throw in a timer must never crash the mirror. New background work should catch its own errors.
- Node old-space is capped at 256MB in PM2 (`--max-old-space-size=256`); avoid unbounded arrays/maps.

### Security
- Mount new routes under `/api/*` so the shared-secret guard applies.
- Any user-supplied path/id (e.g. workout IDs, filenames) must go through `server/utils/safe-path.js` or equivalent validation — never interpolate into `fs` paths directly.

### Frontend — no build step
All JS loads as plain `<script>` tags in order; globals are shared via `window.*`. Scripts at the end of `<body>` run after DOM is ready — **do not wrap socket bindings in `DOMContentLoaded`**, it has already fired.

### Canvas
Include the `roundRect` polyfill for Pi 3 B+ / Chromium < 99:
```js
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h) {
    this.rect(x, y, w, h); return this
  }
}
```

### Backlight calls
Always fire-and-forget — never `await`:
```js
fetch('/api/backlight', { method: 'POST', ... }).catch(() => {})
```

### Viewport scaling
The dashboard is **portrait** (810×1440 canvas) on a monitor that is physically turned on its side while the Pi still outputs landscape. `viewport.js` applies one `transform` (translate + rotate + scale) to `<body>` to fit and rotate the canvas. Rotation comes from `?rotate=90|-90|0` (saved in `localStorage` as `mira_rotate`; default `90` = content turned clockwise). Because body is transformed, it is the containing block for `position: fixed` overlays — size them to the 810×1440 canvas, not `100vw/100vh`. The workout page uses the same code with a 1080×1920 portrait layout (`body.portrait`); on a landscape browser with `?rotate=0` it keeps the 1920×1080 layout.

---

## Environment Variables

Required / common in `.env` (see `.env.example`):
```
CLAUDE_API_KEY=           # Anthropic — required, server won't start without it
OPENWEATHER_API_KEY=      # OpenWeatherMap
OPENWEATHER_CITY=Pune
PORT=3000
NODE_ENV=production

MIRROR_API_KEY=           # Optional shared secret; auto-generated to config/api-key if blank

SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_DEVICE_NAME=Mira          # Connect device name the Web API targets
SPOTIFY_ALLOW_FALLBACK_DEVICE=false  # true = play on any device when Mira is offline
GOOGLE_CLIENT_ID=         # Calendar + Gmail
GOOGLE_CLIENT_SECRET=
NEWSAPI_KEY=
EXERCISEDB_API_KEY=

ALARM_RING_MINUTES=5      # Unanswered alarm goes quiet after this

# Morning briefing
BRIEFING_CRON=0 7 * * *
BRIEFING_PIR_TRIGGER=true
BRIEFING_WINDOW_START=6
BRIEFING_WINDOW_END=9
BRIEFING_WINDOW_END_MIN=30
BRIEFING_COOLDOWN_HOURS=2
BRIEFING_PIR_DELAY_MS=3000
```

Voice-process env (set in `ecosystem.config.js`, not `.env`) — these are the names `wakeword.py` actually reads:

| Var | Default | Purpose |
|---|---|---|
| `MIC_DEVICE` | `mirror_raw` | PortAudio input name (exact, else substring). Unset → `mirror_mic` if present, else default input. Missing → warning + default |
| `MIC_HPF_HZ` / `MIC_DSP_GAIN_DB` | `100` / `13.0` | Mic DSP in `wakeword.py`: high-pass cutoff and the fixed post-filter gain |
| `WAKE_DENOISE` | `0` | `1` = openWakeWord Speex noise suppression; needs `speexdsp-ns` (not in requirements.txt), warns and continues if missing |
| `WAKE_MODEL` | `hey_jarvis` | Bundled openWakeWord model (`hey_jarvis`, `hey_mycroft`, `hey_rhasspy`, `alexa`) |
| `WAKE_WORD_PATH` | — | Absolute path to a custom `.onnx`/`.tflite` model (overrides `WAKE_MODEL`) |
| `WAKE_FRAMEWORK` | inferred | `onnx` or `tflite`. Use `onnx` on the Pi — `tflite-runtime` has no wheels for Python 3.12+ |
| `WAKE_THRESHOLD` | `0.35` | Detection cutoff. Genuine speech measures 0.93–0.99; ambient <0.01 |
| `WAKE_COOLDOWN` | `1.5` | Deaf window after replying so the mirror can't hear its own voice |
| `WAKE_DEBUG` | off | Log mic level + score every ~2s |
| `RECORD_SECONDS` | `8` | Max utterance length |
| `SILENCE_SECONDS` / `SILENCE_THRESHOLD` / `PRESPEECH_TIMEOUT` | `0.7` / `1200` / `3.0` | Endpointing. Threshold is int16 RMS of the post-gain signal (noise ~646, speech ~2460) |

`SARVAM_API_KEY` (+ `SARVAM_STT_*` / `SARVAM_TTS_*`) lives in `.env`; it is **required** for STT (the only engine) and enables Sarvam TTS (else Piper → pyttsx3); **`SARVAM_TTS_MODEL` must be `bulbul:v3`** — Sarvam retired `bulbul:v2` and it now 400s on every request. Legacy v2 speaker names are auto-remapped in `speak.py`.

`WAKE_KEYWORD`, `KEYWORD_PATH` and `PORCUPINE_ACCESS_KEY` are dead names from the old Porcupine engine — nothing reads them. Don't add them back.

The setup wizard writes `config/wakeword.json`; `wakeword.py` notices within ~5 s and restarts itself. `server/wakeword.js` resolves the same file for the UI — change both together. Only phrases with a model may be offered or shown.

**Wake word resolution order:** `config/wakeword.json` (`{"builtin": "hey_jarvis"}` or `{"file": "custom.onnx"}` loaded from `server/voice/wakewords/`) → `WAKE_WORD_PATH` → `WAKE_MODEL`. A config naming a `file` that doesn't exist falls back to the built-in and logs a loud warning — that mismatch means the mirror listens for a different phrase than the config advertises.

### Auth setup commands
```bash
npm run setup:spotify        # Spotify OAuth → config/spotify-token.json
node scripts/google-auth.js  # Google OAuth → config/google-token.json
```
Or use the phone wizard at `/setup`. Spotify tokens auto-refresh within 2 min of expiry (`server/helpers/spotify-auth.js`); Google tokens refresh via `googleapis`.

---

## Running & Deployment

On the Pi (user `mira`) the project lives at **`/home/mira/Desktop/MirrorOs`** — note the lowercase "s". Scripts in `scripts/` locate the project from their own path (`$(dirname "$0")/..`), so never hardcode a project path in new scripts.

```bash
cd ~/Desktop/MirrorOs
npm start          # or: npm run dev — node server/index.js
npm run pm2:start  # start all three PM2 processes (ecosystem.config.js)
npm run pm2:logs   # tail logs
npm run health     # scripts/health-check.sh
```

PM2 runs three apps (`ecosystem.config.js`): `mirroros-backend` (Node), `mirroros-voice` (`wakeword.py`), and `mirroros-pir` (`pir.py`). Python deps: `bash scripts/setup-voice.sh` — it runs `pip3 install -r requirements.txt` **plus** `pip3 install --no-deps openwakeword` (openwakeword hard-requires `tflite-runtime` on Linux, which has no wheels for Python 3.12+; the Pi runs 3.13), adding `--break-system-packages` on PEP 668 systems. Never put `openwakeword` back into requirements.txt. Piper voice download: `python3 -m piper.download_voices en_US-amy-medium --download-dir server/voice/piper-voices`.

**Testing:** there is no automated test runner or `*.test.js` suite. Verification is manual via the scripts (`test:mic`, `test:voice`, `test:tts`, `health`). When adding logic that codex will review, prefer small, testable functions and verify behavior by exercising the relevant `/api/*` route or tool path.

---

## Modes / Page Navigation

| Mode | Entered by | Exited by | Page |
|---|---|---|---|
| Dashboard | Default | — | `/` |
| Fitness | Voice / companion | workout complete / voice stop | `/fitness` |
| Karaoke | Voice "karaoke mode" or `mode:karaoke` | Voice "go back" / exit button / remote exit | `/karaoke` |
| Screensaver | Voice "sleep mode" / idle | Voice "wake up" / motion | overlay on `/` |

Navigation between separate pages (fitness, karaoke) uses `window.location.href`.

---

## Key Patterns to Know

**Karaoke word sync:** `parseLrc()` in `server/routes/karaoke.js` handles standard and Enhanced LRC. Every line gets a `words[]` array — real timestamps (`<mm:ss.xx>`) or estimated (evenly distributed). Frontend highlights word-by-word.

**Karaoke song changes:** `karaoke-page.js` polls `/api/spotify/position` and calls `loadTrack()` whenever the song differs from the one on screen, so skips and song ends need no extra events.

**Beat visualizer:** `GET /api/spotify/analysis` returns `beats[]` with `ms` timestamps. In `karaoke-page.js`, `beatPulse` (0–1) is set per beat and decays ×0.88/frame; a Gaussian bell makes center bars spike harder than edges.

**Widget naming:** `functions.js` holds the canonical `WIDGET_NAMES`, the `ALL_WIDGETS` subset (content panels only — clock and AI bar stay visible), and `WIDGET_ALIASES` for spoken synonyms (messages→notifications, schedule→calendar, spotify→music, slideshow→wallpaper…). Keep these in sync with `public/js/socket.js`.

**WorkoutEngine:** singleton created in `index.js`, passed `io`; routes reach it via `req.app.get('workoutEngine')`. It owns timers, exercise progression, and emits `fitness:*` events.

**WhatsApp store:** in-memory only, LRU-capped at ~40 contacts / 10 messages each to bound memory. Auth state persists in `config/whatsapp-auth/`. Reading is via `getMessages()` / `getMessagesFromContact()` / `getConnectionStatus()`.

---

## Dead / Separate Code (do not assume these run)

- **`src/`** — a React + shadcn/ui component export (fitness UI in `src/app/App.tsx`, 30+ `components/ui/*.tsx`). There is **no** Vite/Webpack config, no entry point, and no build script; the live mirror serves hand-written static HTML from `public/`. Treat `src/` as an unused design reference unless a real build pipeline is added.
- **`landing/`** — the standalone Mira marketing/SEO site (canonical `https://www.getmira.co.in/`). It is **not** served by the Node backend and is deployed separately.
- **`*.pre-mira.bak` files** in `public/` — pre-rebrand backups; ignore.
