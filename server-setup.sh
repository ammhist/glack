#!/bin/bash

# Server Setup Script
# Run this on the target server after copying files

set -e

echo "====================================="
echo "Glack Server Setup"
echo "====================================="
echo ""

# Check for required dependencies
echo "Checking dependencies..."

if ! command -v docker &> /dev/null; then
    echo "✗ Docker not found. Please install Docker first."
    exit 1
fi

if ! command -v docker-compose &> /dev/null; then
    echo "✗ docker-compose not found. Please install docker-compose first."
    exit 1
fi

if ! command -v erl &> /dev/null; then
    echo "✗ Erlang not found. Please install Erlang/OTP first."
    exit 1
fi

if ! command -v rebar3 &> /dev/null; then
    echo "✗ rebar3 not found. Please install rebar3 first."
    exit 1
fi

if ! command -v node &> /dev/null; then
    echo "✗ Node.js not found. Please install Node.js first."
    exit 1
fi

echo "✓ All dependencies found"
echo ""

# Create data directories
echo "Creating data directories..."
mkdir -p data
mkdir -p gateway/data
echo "✓ Data directories created"
echo ""

# Compile Gateway
echo "Compiling Gateway..."
cd gateway
rebar3 compile
cd ..
echo "✓ Gateway compiled"
echo ""

# Install Frontend dependencies
echo "Installing Frontend dependencies..."
cd frontend
npm install
cd ..
echo "✓ Frontend dependencies installed"
echo ""

# Configure firewall (if ufw is available)
if command -v ufw &> /dev/null; then
    echo "Configuring firewall..."
    sudo ufw allow 3000/tcp comment "Glack Frontend"
    sudo ufw allow 8080/tcp comment "Glack Gateway"
    sudo ufw allow 7880/tcp comment "LiveKit"
    sudo ufw allow 7881/tcp comment "LiveKit TCP"
    sudo ufw allow 50000:60000/udp comment "LiveKit RTC"
    echo "✓ Firewall configured"
else
    echo "⚠ UFW not found - please manually configure firewall:"
    echo "  - Allow TCP: 3000, 8080, 7880, 7881"
    echo "  - Allow UDP: 50000-60000"
fi
echo ""

echo "====================================="
echo "Setup Complete!"
echo "====================================="
echo ""
echo "To start Glack, run: ./start.sh"
echo ""
