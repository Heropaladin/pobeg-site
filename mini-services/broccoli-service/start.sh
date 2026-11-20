#!/bin/sh
# Супервизор broccoli-service: перезапускает bun --hot, если процесс упал,
# и пишет причину в dev.log.
cd "$(dirname "$0")" || exit 1
while true; do
  bun --hot index.ts >> dev.log 2>&1
  code=$?
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] broccoli-service exited with code=$code, restarting in 1s..." >> dev.log
  sleep 1
done
