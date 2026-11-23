#!/usr/bin/env bash
# Stop and remove a swarm worker container by Docker container name.
# Usage: ./scripts/remove-container.sh <container_name>
# Example: ./scripts/remove-container.sh coder-a1b2c3d4
set -euo pipefail

if [[ $# -lt 1 ]] || [[ -z "${1:-}" ]]; then
  echo "Usage: $0 <container_name>" >&2
  exit 1
fi

name="$1"

if ! docker container inspect "${name}" &>/dev/null; then
  echo "No container named '${name}'" >&2
  exit 1
fi

docker rm -f "${name}"
echo "Removed container ${name}"