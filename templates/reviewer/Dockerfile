# Reviewer worker: Claude Code CLI. Auth at runtime from repo-root .env:
#   ANTHROPIC_API_KEY  — Anthropic API
#   GH_TOKEN           — GitHub (git/gh)
# Role ships as ~/.claude/CLAUDE.md; skills under ~/.claude/skills/.
# Example: docker run --rm -it --env-file .env swarm-reviewer
#   bash -lc 'claude --dangerously-skip-permissions'
# Build from repo root: docker build -f templates/reviewer/Dockerfile -t swarm-reviewer .
FROM node:22-bookworm-slim

ARG CLAUDE_VERSION=2.1.325

USER root

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git curl ca-certificates ripgrep less gh \
        python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g @anthropic-ai/claude-code@${CLAUDE_VERSION}

ENV DISABLE_AUTOUPDATER=1

RUN useradd -m -s /bin/bash agent \
    && mkdir -p /home/agent/.claude /workspace \
    && chown -R agent:agent /home/agent/.claude /workspace

COPY templates/reviewer/prompt.md /home/agent/.claude/CLAUDE.md
COPY templates/reviewer/skills/ /home/agent/.claude/skills/
COPY queue/server.js /opt/swarm/queue.js
COPY scripts/swarm-agent-entrypoint.sh /opt/swarm/entrypoint.sh
COPY templates/swarm-redis-mcp.json /opt/swarm/swarm-redis-mcp.json
RUN chown agent:agent /home/agent/.claude/CLAUDE.md \
    && chown -R agent:agent /home/agent/.claude/skills \
    && chmod +x /opt/swarm/entrypoint.sh \
    && chown -R agent:agent /opt/swarm

USER agent

ENV CLAUDE_CONFIG_DIR=/home/agent/.claude
ENV SWARM_REDIS_MCP_URL=http://redis-mcp:9001/mcp

WORKDIR /workspace

CMD ["/opt/swarm/entrypoint.sh"]