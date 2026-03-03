#!/bin/bash

# Glack Deployment Script
# Usage: ./deploy.sh [SERVER_IP]

set -e

SERVER_IP="${1:-localhost}"

echo "====================================="
echo "Glack Deployment Configuration"
echo "====================================="
echo "Server IP: $SERVER_IP"
echo ""

# Update configuration files with server IP
echo "Updating configuration files..."

# Update Gateway config
cat > gateway/config/sys.config << EOF
[
    {glack_gateway, [
        {http_port, 8080},
        {database_path, "./data/glack.db"},
        {session_expiry_hours, 168},
        {livekit_host, "$SERVER_IP"},
        {livekit_port, 7880},
        {livekit_api_key, "devkey"},
        {livekit_api_secret, "secret"}
    ]}
].
EOF

# Update Frontend Vite config
cat > frontend/vite.config.ts << EOF
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://$SERVER_IP:8080',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://$SERVER_IP:8080',
        ws: true,
      },
    },
  },
});
EOF

# Update LiveKit config
cat > livekit/livekit.yaml << EOF
port: 7880

rtc:
  port_range_start: 50000
  port_range_end: 60000
  tcp_port: 7881
  use_external_ip: true

keys:
  devkey: secret

logging:
  level: info
  pion_level: error

room:
  empty_timeout: 300
  max_participants: 50

turn:
  enabled: true
  domain: $SERVER_IP
  udp_port: 3478
EOF

echo "✓ Configuration files updated"
echo ""
echo "====================================="
echo "Next Steps:"
echo "====================================="
echo "1. Copy this entire directory to your server"
echo "2. On the server, run: ./server-setup.sh"
echo "3. Start services with: ./start.sh"
echo ""
