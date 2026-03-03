# Glack Deployment Guide

## Quick Deployment

### 1. Prepare Configuration (on your current machine)

```bash
# Run deployment script with your server's IP address
./deploy.sh 192.168.1.100

# This will update all configuration files with the server IP
```

### 2. Copy Files to Server

```bash
# Using rsync
rsync -avz --exclude 'node_modules' --exclude '_build' --exclude '.git' \
  /path/to/glack/ user@server:/opt/glack/

# Or using scp
tar czf glack.tar.gz glack/
scp glack.tar.gz user@server:/opt/
ssh user@server "cd /opt && tar xzf glack.tar.gz"
```

### 3. Setup on Server

```bash
ssh user@server
cd /opt/glack
chmod +x *.sh
./server-setup.sh
```

### 4. Start Services

```bash
./start.sh
```

Access Glack at: `http://SERVER_IP:3000`

---

## Manual Deployment Steps

### Prerequisites

Install on the target server:

**Ubuntu/Debian:**
```bash
sudo apt update
sudo apt install erlang erlang-dev nodejs npm docker.io docker-compose
wget https://github.com/erlang/rebar3/releases/download/3.23.0/rebar3
chmod +x rebar3
sudo mv rebar3 /usr/local/bin/
```

**Arch Linux:**
```bash
sudo pacman -S erlang rebar3 nodejs npm docker docker-compose
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

### Configuration

1. **Update Gateway Config** (`gateway/config/sys.config`):
   ```erlang
   {livekit_host, "YOUR_SERVER_IP"},
   ```

2. **Update Frontend Proxy** (`frontend/vite.config.ts`):
   ```typescript
   target: 'http://YOUR_SERVER_IP:8080',
   ```

3. **Update LiveKit Config** (`livekit/livekit.yaml`):
   ```yaml
   use_external_ip: true
   ```

### Firewall Configuration

Open required ports:

```bash
# TCP ports
sudo ufw allow 3000/tcp  # Frontend
sudo ufw allow 8080/tcp  # Gateway
sudo ufw allow 7880/tcp  # LiveKit
sudo ufw allow 7881/tcp  # LiveKit TCP
sudo ufw allow 7981/tcp  # LiveKit RTC TCP fallback
sudo ufw allow 3478/udp  # TURN

# UDP ports for WebRTC
sudo ufw allow 50000:50020/udp  # LiveKit RTC
sudo ufw allow 30000:30020/udp  # TURN relay
```

### Starting Services

```bash
# Start LiveKit
docker-compose up -d livekit

# Start Gateway
cd gateway
rebar3 shell

# Start Frontend (new terminal)
cd frontend
npm run dev
```

---

## Production Deployment

For production, consider:

### 1. Build Frontend for Production

```bash
cd frontend
npm run build
```

Serve the `dist/` folder with nginx or another web server.

### 2. Use systemd for Services

Create `/etc/systemd/system/glack-gateway.service`:

```ini
[Unit]
Description=Glack Gateway
After=network.target

[Service]
Type=simple
User=glack
WorkingDirectory=/opt/glack/gateway
ExecStart=/usr/local/bin/rebar3 shell
Restart=always

[Install]
WantedBy=multi-tier.target
```

### 3. Use nginx for Frontend

```nginx
server {
    listen 80;
    server_name your-domain.com;
    
    root /opt/glack/frontend/dist;
    index index.html;
    
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    location /api {
        proxy_pass http://localhost:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
    
    location /ws {
        proxy_pass http://localhost:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "Upgrade";
        proxy_set_header Host $host;
    }

    # LiveKit signaling/WebSocket
    location /rtc {
      proxy_pass http://localhost:7880;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "Upgrade";
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-Proto $scheme;
      proxy_set_header X-Forwarded-Host $host;
    }
}
```

### 4. Change LiveKit Keys

Update `livekit/livekit.yaml`:
```yaml
keys:
  YOUR_RANDOM_KEY: YOUR_RANDOM_SECRET
```

Update `gateway/config/sys.config`:
```erlang
{livekit_api_key, "YOUR_RANDOM_KEY"},
{livekit_api_secret, "YOUR_RANDOM_SECRET"}
```

### 5. Setup SSL/HTTPS

Use certbot for Let's Encrypt:

```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

---

## Troubleshooting

### Services won't start
- Check logs: `docker-compose logs livekit`
- Verify ports are not in use: `sudo ss -tlnp | grep -E "3000|8080|7880"`

### Can't connect from other devices
- Verify firewall allows connections
- Check that services bind to 0.0.0.0, not 127.0.0.1
- Test connectivity: `curl http://SERVER_IP:8080/api/channels`

### Voice/Video not working
- Ensure UDP ports 50000-60000 are open
- Verify LiveKit is using external IP
- Check LiveKit logs for WebRTC errors

---

## Backup

Important files to backup:
- `gateway/data/glack.db` - All messages and user data
- `gateway/config/sys.config` - Gateway configuration
- `livekit/livekit.yaml` - LiveKit configuration

```bash
# Backup script
tar czf glack-backup-$(date +%Y%m%d).tar.gz \
  gateway/data/glack.db \
  gateway/config/sys.config \
  livekit/livekit.yaml
```
