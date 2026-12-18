# NOVA — Unified Operating System Environment

NOVA is a working operating-system environment that runs in the browser. It is a real product:
a Node/Express backend with authentication, encrypted secrets, a per-profile filesystem and
persistent storage, and a React client that implements the desktop shell and a suite of
functional applications.

## Run

```bash
npm install
npm run build      # builds the client into dist/
npm start          # serves client + API on 0.0.0.0:$PORT (default 3000)
npm test           # end-to-end API smoke test (boots the server on a temp data dir)
```

Environment variables:

| Name | Required | Meaning |
| --- | --- | --- |
| `PORT` | platform | HTTP port (server always listens on `0.0.0.0`) |
| `NOVA_ACCESS_CODE` | optional | Seeds the initial secret calculator code (otherwise set it in the first-run screen) |
| `NOVA_DATA_DIR` | optional | Data directory (default `./data`); on AppJet hosting this is the app's container filesystem |
| `NOVA_SECRET` | optional | Master key used to encrypt AI / SMTP credentials at rest |
| `OPENAI_API_KEY` or `AI_API_KEY` | optional | Server-side AI provider key (users can also connect their own key in AI → Connect) |
| `OPENAI_BASE_URL` | optional | OpenAI-compatible provider base URL |
| `AI_MODEL` | optional | Default model name |

## Secret calculator login

The first screen is a fully working calculator (all standard operations, keyboard and touch).
Typing the configured secret code clears the display and opens the NOVA sign-in prompt.
The access code is stored only as a scrypt hash with a random salt in the server data store and is
never shipped in client code. Sessions are HttpOnly cookies; mutations require a custom header
and same-origin origin check (CSRF guard); failed attempts are rate-limited.

## What is implemented and real

- **Shell**: desktop/home screen, taskbar, dock, Start menu, app launcher, desktop icons,
  resizable/movable/minimize/maximize/restore/close windows, multitasking, multiple windows,
  notifications, quick settings, control center, wallpapers, themes, light/dark mode,
  user profiles, lock screen, system-wide search (apps, files, settings, content),
  touch gestures and full mouse/keyboard support, responsive phone/tablet/desktop layouts.
- **Applications (33)**: Browser (server-side proxied page reader with tabs, bookmarks, history,
  downloads, search-engine choice, back/forward/refresh, reader mode, fullscreen),
  AI Assistant (real provider call with SSE streaming, file upload, document analysis),
  Calculator, Calendar, Clock/Alarms/Timer/Stopwatch, Notes (markdown), Files (full CRUD,
  upload, download, search, preview, permissions-free server storage), Photos (filters/crop/rotate,
  save to Files), Videos, Music, Camera (getUserMedia where supported), Draw, Design Studio (SVG
  poster editor + PNG export), Docs / Sheets / Slides (formula engine, CSV + HTML export),
  School (subjects, timetable, homework, planner, notes, AI explain), Books (reader over /Books),
  Mail (real SMTP sending with connection test, encrypted config), Messaging (real-time between
  NOVA profiles via SSE), Contacts (vCard export), Maps (OpenStreetMap / Nominatim),
  Weather (Open-Meteo live forecast), Store (official web-app launchers + custom URL launchers),
  Downloads (server-side fetch into /Downloads), Cloud (profile backup/restore and file upload),
  Code (projects in /Projects with sandboxed HTML/JS preview), Terminal (real filesystem shell),
  Games (five genuinely playable implementations plus platform launchers),
  Media (PDF viewer, text/PDF export), Security Center, System Monitor, Settings.
- **Backend**: Express API, scrypt access-code auth, session management, audit log,
  per-profile filesystem `/api/fs/*`, key/value store, messages, downloads, proxied web page
  extraction (`/api/proxy/page`, `/asset`, `/reader`), AI and SMTP routes with AES-GCM encrypted
  credentials, JSON backup/restore.

## Known limitations (honest)

- **Native applications**: a web app cannot launch arbitrary installed iOS/iPadOS/Android/desktop
  apps, cannot integrate App Store / Play Store / Steam, and cannot run native executables.
  NOVA does not fake this. The Store offers *official web applications* (launched inside NOVA
  Browser or as external links) and custom URL launchers as the closest legitimate alternative.
  Camera/microphone use the browser's own permission prompt; iOS Safari/PWA cannot be distributed
  as a store binary from here.
- **Embedded websites**: sites that send `X-Frame-Options`/CSP frame-ancestors cannot be embedded
  by any browser. NOVA's Browser uses a server-side reader/proxy that extracts readable content,
  text and links so pages open inside NOVA; pages whose content cannot be extracted fall back to
  an external open link.
- **AI assistant**: requires a real provider key (the user's own via Settings/Connect, or
  `OPENAI_API_KEY` in environment). With no key the assistant reports that it is not configured
  instead of inventing answers.
- **Mail**: requires the user's SMTP credentials (host/port/secure/user/password). Stored encrypted
  server-side. If SMTP port 25 is requested it may be blocked by hosting egress policy; ports
  587/465 are typically available.
- **Cloud sync across devices**: NOVA keeps each profile's files, KV data, app state and progress
  on the server, so any browser signed in to the same deployment/profile sees the same data.
  Third-party cloud providers (Drive/Dropbox/GitHub) are not integrated. On AppJet hosting the
  filesystem is the container layer and is not a durable multi-device backup; use
  Cloud → Download backup to keep a portable archive.
- **Platform compatibility**: verified in Chromium desktop; responsive layouts target iPad/iPhone,
  Android phones/tablets and desktop browsers. Not every platform has been physically tested, so
  no blanket compatibility claim is made.
- **Terminal** operates on the profile filesystem, not a host OS shell. It does not spawn system
  processes (a web service must not offer host shell access).
- **Games** are genuine playable implementations inside NOVA; external gaming platforms are
  launched, not embedded, where their terms forbid embedding.
- **Persistence on hosting**: the Free plan has no persistent disk; container storage resets on
  recreation. Backups are the portable path.

## Architecture

- `server/` — Express API (`index.js`), auth (`auth.js`), storage (`store.js`), filesystem
  (`files.js`), web proxy/reader (`proxy.js`), AI (`ai.js`), mail (`mail.js`).
- `src/os/` — shell: `OS.jsx`, `Window.jsx`, `Calculator.jsx`, `Gate.jsx`, `prefs.js`.
- `src/apps/` — app registry and all application components.
- `src/lib/` — API helpers, UI kit, per-profile key/value hook.
- `src/styles.css`, `src/appstyles.css` — shell and app styling.
- `scripts/smoke.mjs` — API smoke test used by `npm test`.
