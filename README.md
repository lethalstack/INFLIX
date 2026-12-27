# INFLIX

INFLIX combines synchronized watch rooms, INFLIX World connections and IZO chat. The web client and Node services share one npm package at the repository root. Android uses its own Gradle build.

## Where to make a change

| Area | Start here | Responsibility |
| --- | --- | --- |
| Web client | [main.tsx](frontend/src/main.tsx) → [App.tsx](frontend/src/App.tsx) | Startup, landing pages, sign-in and room recovery |
| Watch room | [WatchRoom.tsx](frontend/src/WatchRoom.tsx) · [Player.tsx](frontend/src/Player.tsx) | Room panels, media controls and playback |
| INFLIX World | [Web UI](frontend/src/world/) · [Server](backend/src/world/) | Discovery, requests, connections and presence |
| IZO | [InflixAI.tsx](frontend/src/InflixAI.tsx) · [AI services](backend/src/ai/) | Chat, attachments, providers and streaming |
| Accounts | [Auth](backend/src/auth/) | Account actions, sessions, cookies and rate limits |
| Database | [Database guide](backend/src/database/README.md) | Shared SQL client, schema history and migration process |
| Room protocol | [rooms.js](backend/src/rooms.js) · [redisRooms.js](backend/src/redisRooms.js) | In-memory and Redis implementations of room events |
| Shared data | [shared/](shared/) | Public reaction, theme and reconnect settings used by both clients and servers |
| Web Push | [Alerts.tsx](frontend/src/Alerts.tsx) · [push.js](backend/src/push.js) · [service worker](frontend/public/stream-sw.js) | Device registration, queued alerts and background delivery |
| Public URLs | [frontend/public/](frontend/public/) | Manifest, icons, Android website association, media and wallpapers |
| Android | [android/app/src/main/](android/app/src/main/) | Trusted Web Activity, launcher, notification delegation and native resources |
| Serverless routes | [api/](api/) | Vercel entry points. Keep reusable logic under backend/src |
| Tests | [tests/](tests/) · [browser tests](tests/browser/) | Node checks, browser flows, fixtures and test servers |

## Run locally

Use Node 22.9 or newer. Run these commands from the repository root.

1. Run `npm ci` to install the locked dependencies.
2. For account or World work, use [the environment template](.env.example) to configure a private local `.env`. Keep any existing file. Use a separate local database and a fresh token pepper.
3. For HTTPS development, supply a trusted local certificate at `certs/lan.pem` and its key at `certs/lan-key.pem`, then run `npm run dev`. Vite listens on port 5173 and proxies API and socket traffic to 3001.
4. For a local smoke test without certificates, run `npm run build` followed by `npm start`. Open http://localhost:3001.

The web build writes to `dist/`. Edit the sources in `frontend/`. Keep secrets out of the frontend, shared JSON, tracked files and test output.

## Runtime entry points

- [index.js](backend/src/index.js) serves the built web app and in-memory rooms. Both `npm start` and the [Dockerfile](Dockerfile) use it.
- [production.js](backend/src/production.js) runs the Redis-backed service through `npm run start:production`. It requires `REDIS_URL`. Check the host's start command when diagnosing production behavior.
- [vercel.json](vercel.json) and [vite.config.ts](vite.config.ts) configure the web build, routes and socket origin. Keep the root `api/` directory in place. Both AI session route names intentionally serve the same handler.

## File playback and screen sharing

[File sharing](frontend/src/fileShare.ts) serves local files over WebRTC through the [stream worker](frontend/public/stream-sw.js). The original device needs to keep the file available. [Screen sharing](frontend/src/ScreenShare.tsx) uses a separate connection for each viewer. Both use [the same connection settings](frontend/src/rtcConfig.ts).

If a direct route stalls, the [room relay](backend/src/mediaRelay.js) can forward encrypted file ranges or a low-frame-rate, silent screen preview. It checks current room membership and the active source for each pull. The relay does not store files. Both devices must remain online. The server routes ephemeral keys, so clients rely on it for peer identity. Budget for server egress of up to about 2 MiB/s per fallback viewer. Monitor bandwidth before a wider rollout.

For full WebRTC video and audio on networks that block direct connections, configure `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_API_TOKEN` on the service answering the web origin’s [`/api/ice`](api/ice.js). [The server](backend/src/ice.js) also accepts `ICE_SERVERS_JSON`. Keep provider secrets server-side. Check that the response includes a `turn:` or `turns:` URL without logging credentials.

Before release, put one phone on cellular and one laptop on Wi-Fi. Queue a different local file on each, let the first finish, seek in the second, then share the laptop screen and join from the phone. Confirm advancing frames on the receiver and check the selected WebRTC candidate pair for a relay on a network where direct connections fail.

## Verify a change

| Command | Coverage |
| --- | --- |
| `npm run build` | TypeScript and production web bundle |
| `npm test` | Node tests including database naming and serverless route imports |
| `npm run test:e2e` | Playwright browser flows. Install browsers first with `npx playwright install` |
| `cd android && ./gradlew :app:assembleDebug` | Android debug package using a local JDK and Android SDK |

Use isolated test services. Browser tests can start a server that reads `.env`. The upload test can use real Blob storage if configured. The World pair test requires a disposable file database and `WORLD_TEST_DB=1`.

When changing room events, check both room implementations and their tests. Keep mobile and desktop layouts covered. Keep public asset paths stable for installed clients. The Android density variants and separate maskable icon URL are intentional.

## Operations

[Notifications](docs/notifications.md) · [AI production guide](docs/INFLIX-AI-PRODUCTION.md) · [Android release plan](docs/PLAY-STORE-PLAN.md)
