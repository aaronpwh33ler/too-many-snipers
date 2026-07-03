#!/bin/bash
# Double-click to play. Starts the game server if it isn't already running,
# then opens the game in your browser.
cd "$(dirname "$0")"

if ! curl -s -o /dev/null --max-time 1 http://localhost:8080/; then
  echo "Starting Too Many Snipers server..."
  nohup node server.js > /tmp/too-many-snipers.log 2>&1 &
  # wait for it to come up
  for i in $(seq 1 20); do
    sleep 0.25
    curl -s -o /dev/null --max-time 1 http://localhost:8080/ && break
  done
fi

open "http://localhost:8080"
echo "Game running at http://localhost:8080 — you can close this window."
