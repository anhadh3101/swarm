FROM node:22-bookworm-slim

ARG CLAUDE_VERSION=2.1.325

USER root

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git curl ca-certificates ripgrep less gh jq \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g @anthropic-ai/claude-code@${CLAUDE_VERSION}

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

ENV UV_PYTHON_INSTALL_DIR=/usr/local/share/uv/python \
    PATH="/opt/venv/bin:$PATH"

RUN uv python install 3.14 \
    && uv venv --python 3.14 /opt/venv \
    && python --version

RUN useradd -m -s /bin/bash agent \
    && mkdir -p /home/agent/workspace \
    && chown -R agent:agent /home/agent

# SkillEvaluator CLI (all tiers) on PATH via /opt/venv for USER agent.
RUN uv pip install --python /opt/venv/bin/python "skillevaluator[all]"

USER agent

ENV CLAUDE_CONFIG_DIR=/home/agent/.claude

RUN cd /home/agent && npx -y skills add NVIDIA/SkillEvaluator -a claude-code -g -y
COPY --chown=agent:agent skills/message-agent /home/agent/.claude/skills/message-agent
COPY agents/skill-evaluator/PROMPT.md /etc/claude-code/CLAUDE.md

RUN claude mcp add --scope user --transport http linear-server https://mcp.linear.app/mcp \
    --header 'Authorization: Bearer ${LINEAR_API_KEY}'

COPY --chown=agent:agent queue/package.json queue/package-lock.json queue/server.js /home/agent/queue/
RUN npm ci --omit=dev --prefix /home/agent/queue

ENV ROLE=skill-evaluator
EXPOSE 9999

WORKDIR /home/agent/workspace
CMD ["node", "/home/agent/queue/server.js"]