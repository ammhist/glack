# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Glack is a self-hosted Discord-like communication app with text chat, voice channels, screen sharing, and collaborative whiteboarding. It has two main components: an Erlang/OTP gateway (REST API + WebSocket) and a React frontend, connected via LiveKit for voice/video.

## Common Commands

### Frontend (from `frontend/`)
- `npm install` — install dependencies
- `npm run dev` — start Vite dev server (port 3100)
- `npm run build` — production build (TypeScript check + Vite bundle to `dist/`)

### Gateway (from `gateway/`)
- `rebar3 compile` — compile Erlang code (downloads deps on first run)
- `rebar3 shell` — start interactive development server (port 8180)
- `rebar3 release` — build production release

### Infrastructure
- `docker-compose up -d livekit` — start LiveKit voice/video server
- `./clean.sh` — remove all build artifacts, database, and node_modules
- `./start.sh` / `./stop.sh` — start/stop all services in production mode

### No test or lint tooling is configured.

## Architecture

### Frontend (`frontend/src/`)

React 19 + TypeScript + Tailwind CSS app, built with Vite 6.

- **State management:** Zustand stores in `store/` — separate stores for auth, channels, messages, presence, emoji, notifications, settings, and whiteboard state
- **API layer:** REST clients in `api/` with a shared HTTP client base (`api/client.ts`). Each domain (auth, channels, messages, voice, etc.) has its own API module.
- **Real-time:** Single shared WebSocket hook in `hooks/useWebSocket.ts` connects to `ws://localhost:8180/ws?token=<session_token>`
- **Voice/Video:** LiveKit client library (`@livekit/components-react`) in `components/voice/`
- **Whiteboard:** tldraw integration in `components/whiteboard/`
- **Routing:** React Router 7 configured in `App.tsx`
- **Vite proxy:** `/api`, `/uploads`, and `/ws` are proxied to the gateway at `http://localhost:8180` (configured in `vite.config.ts`)

### Gateway (`gateway/apps/glack_gateway/`)

Erlang/OTP application using Cowboy 2.12 for HTTP/WebSocket.

- **Route definitions:** All Cowboy routes defined in `src/glack_gateway_app.erl`
- **HTTP handlers:** `src/http/` — one handler module per resource (e.g., `glack_auth_handler`, `glack_channel_handler`, `glack_message_handler`)
- **WebSocket:** `src/ws/glack_ws_handler.erl` — handles all real-time events (channel subscribe/unsubscribe, message send, typing indicators, voice state)
- **Database:** `src/db/` — SQLite via esqlite with poolboy connection pooling. Schema defined in `priv/schema.sql`, migrations in `priv/migrations/`. One module per table (e.g., `glack_db_user`, `glack_db_channel`, `glack_db_message`).
- **Auth:** `src/auth/` — JWT session tokens via JOSE library, password hashing in `glack_password.erl`
- **Presence:** `src/presence/glack_presence_server.erl` — gen_server tracking online users and broadcasting status changes
- **LiveKit integration:** `src/livekit/glack_livekit.erl` — generates LiveKit access tokens for voice channels
- **CORS:** Custom middleware in `glack_cors_middleware.erl`
- **Supervisor tree:** `glack_gateway_sup.erl` supervises the DB pool and presence server
- **Config:** `config/sys.config` (ports, DB path, LiveKit credentials), `config/vm.args` (Erlang VM settings)

### Data Storage

- **SQLite database:** `data/glack.db` (created automatically on first run)
- **File uploads:** `data/uploads/emoji/` and `data/uploads/media/`, served as static files via Cowboy

### WebSocket Protocol

Client-to-server events: `channel_subscribe`, `channel_unsubscribe`, `message_send`, `typing_start`, `typing_stop`, `voice_join`, `voice_leave`, `ping`

Server-to-client events: `ready`, `message_create`, `message_update`, `message_delete`, `channel_create`, `channel_update`, `channel_delete`, `presence_update`, `typing_start`, `voice_state_update`, `pong`

### REST API

All endpoints return JSON. Authenticated endpoints require `Authorization: Bearer <token>` header. Auth is validated in each handler by calling `glack_auth:authenticate(Req)`. Routes are prefixed with `/api/` — see `glack_gateway_app.erl` for the complete route table.

## Development Ports

| Service  | Port |
|----------|------|
| Frontend | 3100 |
| Gateway  | 8180 |
| LiveKit  | 7980 (host) → 7880 (container) |
