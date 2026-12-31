# Swarm agent containers — initialization

Run these from the repository root. Requires Docker, network `swarm`, images built from `agents/*/Dockerfile`, and a `.env` file (for example `ANTHROPIC_API_KEY`, `GH_TOKEN`, `LINEAR_API_KEY`).

Do not bind-mount the host repo on `/home/agent/workspace`; agents clone into that path inside the container.

## Build images

```bash
docker build -f agents/skill-evaluator/Dockerfile -t swarm-skill-evaluator .
docker build -f agents/reviewer/Dockerfile -t swarm-reviewer .
docker build -f agents/container-evaluator/Dockerfile -t swarm-container-evaluator .
```

## Network and volumes (one-time)

```bash
docker network create swarm 2>/dev/null || true

docker volume create vol-skill-evaluator
docker volume create vol-reviewer
docker volume create vol-container-evaluator
```

On first start, Docker copies each image’s `/home/agent/.claude` tree into the matching empty volume. After that, rebuilding images or recreating containers does **not** overwrite volume data.

Role prompts live at `/etc/claude-code/CLAUDE.md` in the image and update on rebuild; training, skills, and Claude config stay under the volume mount.

## Start containers (training / interactive)

Uses `sleep infinity` so nothing runs the queue server until you are ready.

```bash
docker run -d --init --name skill-evaluator --network swarm --env-file .env \
  -v vol-skill-evaluator:/home/agent/.claude \
  swarm-skill-evaluator sleep infinity

docker run -d --init --name reviewer --network swarm --env-file .env \
  -v vol-reviewer:/home/agent/.claude \
  swarm-reviewer sleep infinity

docker run -d --init --name container-evaluator --network swarm --env-file .env \
  -v vol-container-evaluator:/home/agent/.claude \
  swarm-container-evaluator sleep infinity
```

## Step into Claude Code

```bash
docker exec -it skill-evaluator claude
docker exec -it reviewer claude
docker exec -it container-evaluator claude
```

Save personal skills under `/home/agent/.claude/skills` so they persist on the volume.

## Start containers (queue worker)

Replace `sleep infinity` with the image default command when the Redis queue should process jobs:

```bash
docker run -d --init --name skill-evaluator --network swarm --env-file .env \
  -v vol-skill-evaluator:/home/agent/.claude \
  swarm-skill-evaluator
```

Same pattern for `swarm-reviewer` / `vol-reviewer` and `swarm-container-evaluator` / `vol-container-evaluator`.

## After rebuilding an image

Recreate the container; keep the same volume name:

```bash
docker rm -f skill-evaluator
docker run -d --init --name skill-evaluator --network swarm --env-file .env \
  -v vol-skill-evaluator:/home/agent/.claude \
  swarm-skill-evaluator sleep infinity
```

Work under `/home/agent/workspace` is not on the volume; push to git before removing a container if you need to keep it.
