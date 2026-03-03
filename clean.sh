#!/bin/bash

# Glack Clean Script
# Removes all build files and compiled artifacts within the glack folder only

# Get the directory where this script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

echo "====================================="
echo "Cleaning Glack Build Files"
echo "====================================="
echo "Working directory: $SCRIPT_DIR"
echo ""

# Stop all running services first
echo "Stopping services..."
pkill -f "node.*vite" 2>/dev/null || true
pkill -f "beam.smp" 2>/dev/null || true
docker-compose down 2>/dev/null || true
sleep 2
echo "✓ Services stopped"
echo ""

# Clean Frontend (only within glack folder)
echo "Cleaning Frontend..."
rm -rf "$SCRIPT_DIR/frontend/node_modules"
rm -rf "$SCRIPT_DIR/frontend/dist"
rm -f "$SCRIPT_DIR/frontend/package-lock.json"
echo "✓ Frontend cleaned"

# Clean Gateway (only within glack folder)
echo "Cleaning Gateway..."
rm -rf "$SCRIPT_DIR/gateway/_build"
rm -rf "$SCRIPT_DIR/gateway/data/*.db"
rm -rf "$SCRIPT_DIR/gateway/data/*.db-*"
rm -rf "$SCRIPT_DIR/gateway/rebar.lock"
echo "✓ Gateway cleaned"

# Clean data directory (only within glack folder)
echo "Cleaning data directory..."
rm -rf "$SCRIPT_DIR/data"/*
echo "✓ Data directory cleaned"

# Clean Docker volumes (optional)
read -p "Remove Docker volumes? (y/N) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    docker-compose down -v 2>/dev/null || true
    echo "✓ Docker volumes removed"
fi

echo ""
echo "====================================="
echo "Clean Complete!"
echo "====================================="
echo ""

# Start Glack
echo "Starting Glack services..."
./start.sh
