---
name: docker-manager
description: >-
  Starts and stops swarm agent Docker containers via the swarm-docker MCP server.
  Uses create_container for coder or reviewer workers and remove_container by
  container name. Use when the user asks to start an agent container, stop a
  worker, spin up a coder/reviewer, or manage swarm Docker workers from the
  orchestrator.
---

# Docker manager

Manage swarm **worker** containers through the **swarm-docker** MCP server (`mcp-servers/swarm-docker/app/server.py`). Do not use shell `docker run` for workers when this MCP server is available.

This skill is for **infrastructure** (start/stop containers). It does not publish swarm jobs; use the `swarm` skill for `/swarm` and `publish_event`.

## Before you act

1. Discover the MCP namespace and tool schemas with **GetDynamicTools** (search `swarm-docker` or `create_container`).
2. Confirm Docker is reachable. The server exposes `GET /health` on the MCP host (default port `9002`) if you need a sanity check.
3. Workers need images `swarm-coder` and `swarm-reviewer`, Docker network `swarm`, and repo-root `.env` (same assumptions as `create_container` in the server).

## Start a container

**Trigger:** User wants to start, run, or deploy an agent container.

1. **Role.** `create_container` accepts only `coder` or `reviewer` (case-insensitive).
   - If the user did not say which role, ask: "Should I start a **coder** or **reviewer** container?"
   - Do not call the tool until the role is explicit.

2. **Call** `create_container` with `role` set to `coder` or `reviewer`.

3. **Reply** with the fields the tool returns, especially:
   - `container_id` — Docker name to use later for stop (e.g. `coder-a1b2c3d4`)
   - `role`, `image`, `status`, `deployed_at` if present

Example user phrases: "start a coder", "bring up a reviewer worker".

## Stop a container

**Trigger:** User wants to stop, kill, or remove a swarm worker container.

1. **Container name is required.** `remove_container` takes `container_id`: the **Docker `--name`**, not the full image hash unless the user explicitly gave that name.

2. **If the user did not give a container name, ask before calling the tool:**
   - "Which container should I stop? Give the name (for example `coder-a1b2c3d4`)."
   - Optionally suggest they run `docker ps --filter label=swarm.managed=true` locally to list managed workers. Do not guess a name.

3. **Call** `remove_container` with `container_id` set to the exact name they provided (trim whitespace).

4. **Reply** with `container_id` and `status` from the tool, or explain the error (unknown name, missing script, Docker failure).

Do not stop containers the user did not name unless they clearly said "stop **that** one" and you already returned a `container_id` in the same conversation.

## Errors

| Symptom | Likely cause |
|---------|----------------|
| Unknown role | Role not `coder` or `reviewer` |
| Missing env file | No repo `.env` at `SWARM_ENV_FILE` / repo root |
| No container named … | Wrong or stale name; list with `docker ps` |
| MCP / docker failures | Server down, Docker not running, or image/network missing |

Keep error text from the tool; do not paste secrets from `.env`.

## Examples

**Start (role given):** User: "Start a reviewer container." → `create_container(role="reviewer")` → report `container_id`.

**Start (role missing):** User: "Start an agent." → ask coder vs reviewer → then `create_container`.

**Stop (name given):** User: "Stop coder-a1b2c3d4." → `remove_container(container_id="coder-a1b2c3d4")`.

**Stop (name missing):** User: "Stop the worker." → ask for container name → then `remove_container`.