#!/usr/bin/env bash
# Starts the in-container queue, ensures swarm-redis MCP is registered, then polls on an interval.
set -euo pipefail

SWARM_REDIS_MCP_URL="${SWARM_REDIS_MCP_URL:-http://redis-mcp:9001/mcp}"
SWARM_LOOP_INTERVAL="${SWARM_LOOP_INTERVAL:-1m}"
SWARM_LOOP_SKILL="${SWARM_LOOP_SKILL:-find-event}"

loop_sleep_seconds() {
  local interval="${1:-1m}"
  if [[ "${interval}" =~ ^([0-9]+)m$ ]]; then
    echo $((BASH_REMATCH[1] * 60))
  elif [[ "${interval}" =~ ^([0-9]+)s$ ]]; then
    echo "${BASH_REMATCH[1]}"
  elif [[ "${interval}" =~ ^[0-9]+$ ]]; then
    echo "${interval}"
  else
    echo 60
  fi
}

if [[ -f /opt/swarm/queue.js ]]; then
  node /opt/swarm/queue.js &
fi

if ! claude mcp get swarm-redis &>/dev/null; then
  claude mcp add --transport http --scope user swarm-redis "${SWARM_REDIS_MCP_URL}"
fi

LOOP_SLEEP="$(loop_sleep_seconds "${SWARM_LOOP_INTERVAL}")"

while true; do
  claude --dangerously-skip-permissions -p "/${SWARM_LOOP_SKILL}" || true
  sleep "${LOOP_SLEEP}"
done