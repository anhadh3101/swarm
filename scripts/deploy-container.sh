#!/usr/bin/env bash
# Start coder or reviewer Claude Code containers (interactive).
# Usage: ./scripts/deploy-container.sh coder
#        ./scripts/deploy-container.sh reviewer
# Run each role in its own terminal. Requires repo-root .env and swarm images
# built from repo root, e.g. docker build -f templates/coder/Dockerfile -t swarm-coder .
# Each image ships role instructions in ~/.claude/CLAUDE.md (loaded automatically).
# Injects SWARM_CONTAINER_ID per run (e.g. coder-a1b2c3d4); do not set it in .env.
#
# Current behaviour (supersedes the lines above where they differ):
# Usage: ./scripts/deploy-container.sh {reviewer|container-evaluator|skill-evaluator}
# Starts image swarm-<role> detached, in a container named exactly <role>, running
# the image's default command (the queue server on port 9999).
# Build first: docker build -f agents/<role>/Dockerfile -t swarm-<role> .
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

role="${1:-}"

case "${role}" in
  reviewer | container-evaluator | skill-evaluator) ;;
  *)
    echo "Usage: $0 {reviewer|container-evaluator|skill-evaluator}" >&2
    exit 1
    ;;
esac

if docker container inspect "${role}" &>/dev/null; then
  echo "A container named '${role}' already exists (running or stopped). Nothing was started." >&2
  echo "Remove it first with: ./scripts/remove-container.sh ${role}" >&2
  exit 1
fi

# 127.0.0.1::9999 publishes the queue on a random host port, on loopback only.
# host-gateway lets the agent reach the host's queue at http://orchestrator:9999.
docker run -d \
  --name "${role}" \
  --network swarm \
  --env-file .env \
  -p 127.0.0.1::9999 \
  --add-host orchestrator:host-gateway \
  "swarm-${role}"

echo "Started ${role} on $(docker port "${role}" 9999)"
