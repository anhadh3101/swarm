#!/usr/bin/env bash
# Starts the in-container queue, ensures swarm-redis MCP is registered, then polls on an interval.
set -euo pipefail

SWARM_REDIS_MCP_URL="${SWARM_REDIS_MCP_URL:-http://redis-mcp:9001/mcp}"
SWARM_LOOP_INTERVAL="${SWARM_LOOP_INTERVAL:-1m}"
SWARM_LOOP_SKILL="${SWARM_LOOP_SKILL:-find-event}"

# Start the queue script to receive the messages from other agents
if [[ -f /opt/swarm/queue.js ]]; then
  node /opt/swarm/queue.js &
fi

# If the Redis MCP is not added to the claude code in the container, add it.
if ! claude mcp get swarm-redis &>/dev/null; then
  claude mcp add --transport http --scope user swarm-redis "${SWARM_REDIS_MCP_URL}"
fi

# Start the claude code process with dangerously skip permissions and give it a loop command to use the find event skill and work on it.
while true; do
  claude --dangerously-skip-permissions -p \
    "/${SWARM_LOOP_SKILL} Find an available swarm task or issue and work on it." \
    || true
  sleep 60
done