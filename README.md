# Glack

A self-hosted Discord-like communication app with persistent text chat, drop-in voice channels, and screen sharing.

## Features

- User registration and authentication
- Text channels with persistent messages
- Real-time message updates via WebSocket
- Typing indicators
- User presence (online/offline)
- Voice channels with LiveKit
- Screen sharing (via LiveKit)

## Tech Stack

| Component | Technology |
|-----------|------------|
| Frontend | React 19 + TypeScript + Tailwind CSS |
| Gateway | Erlang/OTP + Cowboy (WebSocket/REST) |
| Database | SQLite |
| Voice/Video | LiveKit (WebRTC SFU) |

---

## Installation

### Prerequisites

#### Arch Linux / Manjaro

```bash
# Install Erlang and rebar3
sudo pacman -S erlang rebar3

# Install Node.js
sudo pacman -S nodejs npm

# Install Docker (for LiveKit)
sudo pacman -S docker docker-compose
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
# Log out and back in for group changes
```

#### Ubuntu / Debian

```bash
# Install Erlang
sudo apt update
sudo apt install erlang erlang-dev

# Install rebar3
wget https://github.com/erlang/rebar3/releases/download/3.23.0/rebar3
chmod +x rebar3
sudo mv rebar3 /usr/local/bin/

# Install Node.js (via NodeSource)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install nodejs

# Install Docker
sudo apt install docker.io docker-compose
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

#### macOS

```bash
# Install Homebrew if not installed
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# Install dependencies
brew install erlang rebar3 node docker docker-compose

# Start Docker Desktop
open -a Docker
```

#### Fedora / RHEL

```bash
# Install Erlang
sudo dnf install erlang erlang-rebar3

# Install Node.js
sudo dnf install nodejs npm

# Install Docker
sudo dnf install docker docker-compose
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

---

## Quick Start

### 1. Clone and enter the directory

```bash
cd /path/to/glack
```

### 2. Start LiveKit (voice/video server)

```bash
docker-compose up -d livekit
```

Verify it's running:
```bash
docker-compose ps
# Should show livekit running on ports 7880, 7881
```

### 3. Build and start the Gateway

```bash
cd gateway

# Compile (first time downloads dependencies)
rebar3 compile

# Start the server
rebar3 shell
```

You should see:
```
Glack Gateway started on port 8080
```

The gateway is now running at http://localhost:8080

### 4. Start the Frontend

Open a new terminal:

```bash
cd frontend

# Install dependencies (first time only)
npm install

# Start development server
npm run dev
```

The frontend is now running at http://localhost:3000

### 5. Open the app

1. Open http://localhost:3000 in your browser
2. Click "Sign up" to create an account
3. Start chatting!

---

## Configuration

### Gateway Configuration

Edit `gateway/config/sys.config`:

```erlang
[
    {glack_gateway, [
        {http_port, 8080},                    % HTTP/WebSocket port
        {database_path, "./data/glack.db"},   % SQLite database location
        {session_expiry_hours, 168},          % Session lifetime (7 days)
        {livekit_host, "localhost"},          % LiveKit server host
        {livekit_port, 7880},                 % LiveKit server port
        {livekit_api_key, "devkey"},          % LiveKit API key
        {livekit_api_secret, "secret"}        % LiveKit API secret
    ]}
].
```

### LiveKit Configuration

Edit `livekit/livekit.yaml`:

```yaml
port: 7880
keys:
  devkey: secret    # Change in production!
```

### Frontend Configuration

The frontend uses Vite's proxy to connect to the gateway. For production, configure the API URL in your build process.

---

## Project Structure

```
glack/
├── frontend/                    # React frontend
│   ├── src/
│   │   ├── components/         # UI components
│   │   │   ├── auth/           # Login, Register
│   │   │   ├── channels/       # Channel list, create modal
│   │   │   ├── chat/           # Messages, input
│   │   │   ├── layout/         # App layout, sidebar
│   │   │   └── voice/          # Voice room, controls
│   │   ├── hooks/              # useWebSocket, etc.
│   │   ├── store/              # Zustand stores
│   │   ├── api/                # REST API client
│   │   └── types/              # TypeScript types
│   └── package.json
│
├── gateway/                     # Erlang backend
│   ├── apps/glack_gateway/
│   │   ├── src/
│   │   │   ├── http/           # REST handlers
│   │   │   ├── ws/             # WebSocket handler
│   │   │   ├── db/             # Database queries
│   │   │   ├── auth/           # Authentication
│   │   │   ├── presence/       # Online tracking
│   │   │   └── livekit/        # LiveKit integration
│   │   └── priv/
│   │       └── schema.sql      # Database schema
│   ├── config/
│   │   └── sys.config          # App configuration
│   └── rebar.config
│
├── livekit/
│   └── livekit.yaml            # LiveKit config
│
└── docker-compose.yml
```

---

## API Reference

### REST Endpoints

All endpoints return JSON. Authentication via `Authorization: Bearer <token>` header.

#### Authentication

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/api/auth/register` | Create account | No |
| POST | `/api/auth/login` | Login | No |
| POST | `/api/auth/logout` | Logout | Yes |
| GET | `/api/auth/me` | Get current user | Yes |

**Register/Login Request:**
```json
{
  "username": "john",
  "password": "secret123",
  "display_name": "John Doe"  // optional, register only
}
```

**Response:**
```json
{
  "user": {"id": "...", "username": "john", "display_name": "John Doe"},
  "session_token": "abc123...",
  "expires_at": "2025-01-14 12:00:00"
}
```

#### Channels

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/channels` | List all channels | No |
| POST | `/api/channels` | Create channel | Yes |
| GET | `/api/channels/:id` | Get channel | No |
| PATCH | `/api/channels/:id` | Update channel | Yes |
| DELETE | `/api/channels/:id` | Delete channel | Yes |

**Create Channel:**
```json
{
  "name": "general",
  "type": "text",  // or "voice"
  "description": "General discussion"
}
```

#### Messages

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/channels/:id/messages` | Get messages | No |
| POST | `/api/channels/:id/messages` | Send message | Yes |

Query params: `?limit=50&before=<message_id>`

**Send Message:**
```json
{
  "content": "Hello, world!"
}
```

#### Voice

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/api/voice/:channel_id/token` | Get LiveKit token | Yes |

**Response:**
```json
{
  "token": "eyJ...",
  "server_url": "ws://localhost:7880"
}
```

### WebSocket API

Connect to: `ws://localhost:8080/ws?token=<session_token>`

#### Client → Server Events

```json
{"type": "channel_subscribe", "channel_id": "..."}
{"type": "channel_unsubscribe", "channel_id": "..."}
{"type": "message_send", "channel_id": "...", "content": "Hello!"}
{"type": "typing_start", "channel_id": "..."}
{"type": "typing_stop", "channel_id": "..."}
{"type": "voice_join", "channel_id": "..."}
{"type": "voice_leave"}
{"type": "ping"}
```

#### Server → Client Events

```json
{"type": "ready", "user": {...}}
{"type": "message_create", "message": {...}}
{"type": "channel_create", "channel": {...}}
{"type": "channel_delete", "channel_id": "..."}
{"type": "presence_update", "user_id": "...", "status": "online"}
{"type": "typing_start", "channel_id": "...", "user_id": "...", "user": {...}}
{"type": "voice_state_update", "user_id": "...", "channel_id": "..."}
{"type": "pong"}
```

---

## Troubleshooting

### Gateway won't start

**Error: `econnrefused` or database errors**
```bash
# Ensure data directory exists
mkdir -p gateway/data

# Check file permissions
ls -la gateway/data/
```

**Error: Module not found**
```bash
cd gateway
rm -rf _build
rebar3 compile
```

### Frontend can't connect

**WebSocket connection failed**
- Ensure gateway is running on port 8080
- Check browser console for CORS errors
- Verify proxy settings in `vite.config.ts`

### Voice not working

**LiveKit connection failed**
```bash
# Check if LiveKit is running
docker-compose ps

# View LiveKit logs
docker-compose logs livekit

# Restart LiveKit
docker-compose restart livekit
```

### Reset everything

```bash
# Stop all services
docker-compose down

# Clear database
rm -f gateway/data/glack.db

# Clear build artifacts
rm -rf gateway/_build
rm -rf frontend/node_modules frontend/dist

# Start fresh
docker-compose up -d livekit
cd gateway && rebar3 compile && rebar3 shell &
cd frontend && npm install && npm run dev
```

---

## Production Deployment

For production:

1. **Change LiveKit keys** in `livekit/livekit.yaml`
2. **Update gateway config** with production LiveKit keys
3. **Build frontend** for production: `npm run build`
4. **Use a reverse proxy** (nginx/caddy) for HTTPS
5. **Set up process supervision** (systemd) for the gateway

---

## License

MIT
