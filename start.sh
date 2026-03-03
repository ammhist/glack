#!/bin/bash

set -e

echo "====================================="
echo "Starting Glack Services"
echo "====================================="
echo ""

docker-compose up -d --build

echo ""
echo "====================================="
echo "Glack is Running!"
echo "====================================="
echo ""
echo "Services:"
echo "  - LiveKit:  Running in Docker"
echo "  - Gateway:  http://localhost:8180"
echo "  - Frontend: https://localhost:3100"
echo ""
NETWORK_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
if [ -z "$NETWORK_IP" ]; then
	NETWORK_IP="$(hostname -i 2>/dev/null | awk '{print $1}')"
fi
if [ -n "$NETWORK_IP" ]; then
	echo "Network access: https://$NETWORK_IP:3100"
else
	echo "Network access: https://<host-ip>:3100"
fi
echo ""
echo "To stop all services, run: ./stop.sh"
echo "To view logs:             docker-compose logs -f"
echo ""
