FROM node:22-bookworm-slim

ARG CLAUDE_VERSION=2.1.325
ARG TRIVY_VERSION=0.77.0

USER root

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git curl ca-certificates ripgrep less gh jq \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g @anthropic-ai/claude-code@${CLAUDE_VERSION} \
    && curl -sfL https://raw.githubusercontent.com/aquasecurity/trivy/main/contrib/install.sh \
        | sh -s -- -b /usr/local/bin "v${TRIVY_VERSION}"

RUN useradd -m -s /bin/bash agent \
    && mkdir -p /home/agent/workspace \
    && chown -R agent:agent /home/agent

# Trivy CLI on PATH for USER agent. Vulnerability DB caches under ~/.cache/trivy.
USER agent

ENV CLAUDE_CONFIG_DIR=/home/agent/.claude

COPY --chown=agent:agent agents/container-evaluator/skills/trivy /home/agent/.claude/skills/trivy
COPY --chown=agent:agent skills/message-agent /home/agent/.claude/skills/message-agent
COPY agents/container-evaluator/PROMPT.md /etc/claude-code/CLAUDE.md

RUN claude mcp add --scope user --transport http linear-server https://mcp.linear.app/mcp \
    --header 'Authorization: Bearer ${LINEAR_API_KEY}'

COPY --chown=agent:agent queue/package.json queue/package-lock.json queue/server.js /home/agent/queue/
RUN npm ci --omit=dev --prefix /home/agent/queue

ENV ROLE=container-evaluator
EXPOSE 9999

WORKDIR /home/agent/workspace
CMD ["node", "/home/agent/queue/server.js"]
