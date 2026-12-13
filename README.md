# CueRoom

Live team subtitle cues for client calls on Windows 10 & Windows 11.

During client calls on Microsoft Teams, only the lead speaks to the client. Teammates hold a button (or global hotkey) to speak an answer into CueRoom, and their speech appears as large live subtitles on everyone's screen—without ever routing audio into Teams.

## Architecture

```
Member app (Electron renderer)
  mic -> AudioWorklet (150ms chunks) -> PCM16 mono 16 kHz
      -> Binary WebSocket (/audio?token=<JWT>) -> Node server
      -> SttProvider (Deepgram nova-3 or MockSttProvider) -> interim/final text
      -> Socket.IO broadcast to all clients in the room
```

- **Monorepo (`pnpm` workspaces):**
  - `apps/desktop`: Electron + React + Vite + Tailwind CSS + `uiohook-napi`
  - `apps/server`: Node.js 20+, Fastify, Socket.IO, `ws`, Zod, JWT
  - `packages/shared`: socket event names, TypeScript types, Zod schemas

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+ (tested on Node 22.12.0)
- pnpm 10+ (`npm install -g pnpm`)

### 1. Configure Environment
Copy `.env.example` to `.env` in the repository root:

```powershell
copy .env.example .env
```

Set at minimum:
- `DEEPGRAM_API_KEY`: Your Deepgram API key (model defaults to `nova-3`, language defaults to `en` for English-only; set `en-IN` for Indian English focus).
- `JWT_SECRET`: A long random secret string for signing session JWTs.

> **Offline / Demo mode:** If `DEEPGRAM_API_KEY` is omitted in development (`NODE_ENV !== 'production'`), the server automatically falls back to `MockSttProvider` and generates an ephemeral `JWT_SECRET` so you can demo and test locally without external API keys.

### 2. Install & Run

```powershell
pnpm install
pnpm dev
```

`pnpm dev` starts both `@cueroom/server` (port `4000`) and `@cueroom/desktop` (Vite + Electron) concurrently.

### 3. Testing Multiple Clients on One Machine
While `pnpm dev` is running, you can open extra Member windows in either of two ways:
- **Desktop instance:** Run `pnpm dev:member` in a new terminal (each run opens an isolated Electron profile with its own saved name/settings, bypassing the production single-instance lock).
- **Browser tab:** Open `http://localhost:5173` in Edge or Chrome and join with the 6-character room code.

## Scripts

- `pnpm dev` — Run server and desktop app together
- `pnpm dev:member` — Launch an additional Electron Member instance during `pnpm dev`
- `pnpm build` — Build `packages/shared`, `apps/server`, and `apps/desktop`
- `pnpm typecheck` — Strict TypeScript check across all packages
- `pnpm test` — Run all Vitest unit and integration tests
- `pnpm package:win` — Build everything and create the Windows x64 NSIS installer

## Building the Windows Installer (NSIS)

```powershell
pnpm build
pnpm --filter @cueroom/desktop package:win
```

Output installer:
- `apps/desktop/release/CueRoom Setup 1.0.0.exe` (per-user NSIS installer, x64, Start Menu & Desktop shortcuts, uninstall entry, no admin elevation required).

## Deploying the Server

1. Provision a Node.js 20+ host behind a TLS reverse proxy (Caddy, Nginx, or cloud load balancer) terminating **HTTPS** and **WSS** (`/socket.io/` and `/audio` WebSocket upgrades must both be proxied).
2. Set production environment variables:
   - `NODE_ENV=production`
   - `PORT=4000`
   - `HOST=0.0.0.0`
   - `JWT_SECRET=<strong-random-secret>`
   - `STT_PROVIDER=deepgram`
   - `DEEPGRAM_API_KEY=<your-key>`
   - `DEEPGRAM_MODEL=nova-3`
   - `DEEPGRAM_LANGUAGE=en` (or `en-IN` for Indian English focus)
   - `CORS_ORIGIN=https://your-allowed-origin`
3. Build and start:

```bash
pnpm install --frozen-lockfile
pnpm --filter @cueroom/shared build
pnpm --filter @cueroom/server build
node apps/server/dist/index.js
```

4. Health check endpoint: `GET /health` returns `{ status: "ok", service: "cueroom-server", sttProvider, rooms, timestamp }`.
5. Point desktop clients to `https://your-server-domain` in **Settings -> Server URL**.

## Design Choices & Assumptions

1. **Global Hotkey (`uiohook-napi` + fallback):** Uses `uiohook-napi` for true global key-down and key-up events (so Hold-to-Talk works while Microsoft Teams is focused). If `uiohook-napi` cannot load or a custom shortcut cannot be parsed, CueRoom automatically falls back to Electron `globalShortcut` in **toggle** mode and notifies the user in Settings.
2. **Unsigned NSIS build:** `apps/desktop/electron-builder.yml` sets `win.signAndEditExecutable: false` and `npmRebuild: false` so the Windows NSIS installer builds cleanly without requiring Windows Developer Mode symlink privileges or a code-signing certificate (since `uiohook-napi` ships prebuilt N-API binaries). For signed corporate releases, supply `CSC_LINK` / `CSC_KEY_PASSWORD` and remove `signAndEditExecutable: false`.
3. **In-memory state only:** Rooms, participants, lock queues, and transcripts live in server RAM only. Rooms expire automatically after 6 hours of inactivity, and all transcripts are cleared when a room closes.
4. **Rate limiting:** Join/create requests are limited to 10/min per IP; socket control messages are limited to 40/10s per socket.
5. **Reconnection identity:** Clients store a short-lived (7h) signed session JWT in memory and automatically rejoin with exponential backoff, preserving their `userId` and `Lead`/`Member` role.

## Known Limits

- Single server instance only (in-memory room map; no multi-node Redis adapter in v1).
- Max 8 participants per room.
- Global hotkey capture on Windows may not trigger over elevated (Run as Administrator) windows unless CueRoom runs at the same privilege level.
- Unsigned installer triggers Windows SmartScreen warning until signed with an Authenticode certificate.

## Manual Test Checklist

- [ ] **Accent test:** Have 2–3 teammates with different accents speak short technical answers; verify interim subtitles appear in ~500 ms and finalize cleanly.
- [ ] **Hinglish test:** Speak mixed Hindi/English sentences (e.g., *"Haan client ko bol do Thursday morning release kar denge"*) with `DEEPGRAM_LANGUAGE=multi` and verify readability.
- [ ] **Hotkey while Teams is focused:** Open a Microsoft Teams window, focus it, hold `Ctrl+Space`, speak, release `Ctrl+Space`, and verify CueRoom acquires the lock on key-down, streams audio only while held, and releases on key-up.
- [ ] **5-client room test:** Connect 1 Lead + 4 Members on Windows 10/11 machines, trigger simultaneous lock requests, verify FIFO queue order, Lead **Force Take**, **Revoke**, **Kick**, Lead floating overlay opacity slider, and TXT transcript export.
- [ ] **Error recovery:** Deny Windows microphone access and verify the **Open Windows Mic Privacy Settings** button appears; temporarily drop network and verify automatic exponential-backoff reconnect restores the room and role.
- [ ] **30-minute stability check:** Keep a 5-client room active with periodic speaking turns for 30 minutes and verify memory, latency indicator, and reconnect stability.
# cue-room
