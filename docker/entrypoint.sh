#!/bin/sh

# Start Chromium in the background on port 9223
chromium \
  --headless \
  --remote-debugging-port=9223 \
  --remote-allow-origins=* \
  --no-sandbox \
  --disable-gpu \
  --disable-software-rasterizer \
  --disable-dev-shm-usage \
  --window-size=1280,720 &

# Give Chromium a moment to start up and bind to 127.0.0.1:9223
sleep 2

# Expose the local 127.0.0.1:9223 port to all interfaces on port 9222 using socat
exec socat TCP-LISTEN:9222,fork,reuseaddr TCP:127.0.0.1:9223
