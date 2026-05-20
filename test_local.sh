#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")" && pwd)
BASE_URL=${BASE_URL:-http://localhost:8045}

# Start server in background
echo "Starting Service Errand Handler on $BASE_URL..."
cd "$ROOT"
# We still run in background, but we won't trap the EXIT signal
node app.js > /tmp/errand_test.log 2>&1 &
SERVER_PID=$!

# REMOVED: The trap that automatically kills the server on script exit
# trap cleanup EXIT

function wait_for() {
  echo "Waiting for service at $BASE_URL..."
  local i=0
  until curl -sS "$BASE_URL/api/errands" >/dev/null 2>&1 || [ $i -ge 120 ]; do
    i=$((i+1))
    if [ $((i % 5)) -eq 0 ]; then
      echo "  Still waiting... ($i seconds)"
      echo "  Server logs (last 3 lines):"
      tail -3 /tmp/errand_test.log | sed 's/^/    /'
    fi
    sleep 1
  done
  if [ $i -ge 120 ]; then
    echo "Service did not become ready in time" >&2
    echo "Server logs:" >&2
    cat /tmp/errand_test.log >&2
    exit 1
  fi
  echo "✓ Service ready after $i seconds"
}

wait_for

echo "Creating test errand..."
create_res=$(curl -s -X POST "$BASE_URL/api/errands" -H "Content-Type: application/json" -d '{"title":"Smoke Test Errand","description":"Created by test_local.sh","machineNumber":"ABC-123","partNumber":"PN-001"}')
echo "$create_res"

if [ -f "$ROOT/sample_email.eml" ]; then
  echo "Posting sample_email.eml to /webhook/email"
  curl -s -X POST "$BASE_URL/webhook/email" -H "Content-Type: text/plain" --data-binary @"$ROOT/sample_email.eml"
  echo ""
else
  echo "sample_email.eml not found; skipping webhook test"
fi

echo "Listing errands"
curl -s "$BASE_URL/api/errands"
echo ""

# Transition first errand (if exists) to Waiting
id=$(curl -s "$BASE_URL/api/errands" | grep -o '"id":[0-9]*' | head -1 | grep -o '[0-9]*')
if [ -n "$id" ]; then
  echo "Setting errand $id to Waiting for 24h"
  curl -s -X PUT "$BASE_URL/api/errands/$id" -H "Content-Type: application/json" -d '{"state":"Waiting","waitUntil":"'"$(date -u -d '+24 hour' +%Y-%m-%dT%H:%M:%SZ)"'"}' >/dev/null
  echo "Done."
fi

echo "Monitor status (best effort):"
curl -s "$BASE_URL/api/monitor/status"
echo ""

echo "✓ Smoke test complete."

# Optional: Print the PID so you know what to kill if you want to stop it later
echo "Server is still running in background (PID: $SERVER_PID). To stop manually: kill $SERVER_PID"