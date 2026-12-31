# TODO

## Template skills & worker workflow (bugs)

### Goal

Fix gaps between coder/reviewer skills, container setup, and `swarm-redis` that cause incomplete workflows (for example: edit committed locally but branch never pushed, or reviewer handoff never consumed).

Work through these in order when possible: items 1–4 are the most likely causes of “coder stopped before push”; 5–7 break the reviewer round-trip.

| # | Area | Fix (summary) |
|---|------|----------------|
| 1 | `templates/coder/Dockerfile` | Git author/committer identity for `git commit` |
| 2 | `templates/*/skills/find-event/SKILL.md` | Explicit path to `workflow` skill |
| 3 | `templates/coder/prompt.md` | Repos with no checks: note under Verification, do not block |
| 4 | `find-event` + `scripts/entrypoint.sh` | Resume from `/opt/swarm/state.json` when trace not `COMPLETE` |
| 5 | `mcp-servers/swarm-redis` + `find-event` | Consume `event:coder` / `event:reviewer` (no replay of first entry) |
| 6 | `templates/coder/skills/workflow/SKILL.md` | Checkout `origin/$WORKING_BRANCH` on rework |
| 7 | `templates/coder/skills/find-event/SKILL.md` | Approval status for `event:coder` stream jobs |
| 8 | `templates/coder/skills/check-queue/SKILL.md` | Remove or isolate stale duplicate skill |
| 9 | `templates/coder/prompt.md` vs workflow | Single rule for existing `/workspace` checkout |
| 10 | `templates/coder/skills/find-event/SKILL.md` | `complete_event` API vs skill wording |
| 11 | `scripts/entrypoint.sh` | Verbose Claude logging for failed commit/push |
| 12 | Ops / `.env` | Document and verify `GH_TOKEN` PAT scopes (no secrets in repo) |

### Checklist

- [ ] 1. [ANH-12 — Coder image: git author identity for commits](https://linear.app/anhadhs-personal-workspace/issue/ANH-12/coder-image-git-author-identity-for-commits)
- [x] 2. [ANH-14 — Coder find-event: explicit workflow skill path](https://linear.app/anhadhs-personal-workspace/issue/ANH-14/coder-find-event-explicit-workflow-skill-path)
- [ ] 3. [ANH-13 — Coder prompt: repos with no checks still count as done](https://linear.app/anhadhs-personal-workspace/issue/ANH-13/coder-prompt-repos-with-no-checks-still-count-as-done)
- [ ] 4. [ANH-15 — find-event: resume in-progress jobs from state.json](https://linear.app/anhadhs-personal-workspace/issue/ANH-15/find-event-resume-in-progress-jobs-from-statejson)
- [ ] 5. [ANH-16 — Redis streams: consume coder/reviewer tasks (no replay)](https://linear.app/anhadhs-personal-workspace/issue/ANH-16/redis-streams-consume-coderreviewer-tasks-no-replay)
- [ ] 6. [ANH-17 — Coder workflow: checkout existing workingBranch on rework](https://linear.app/anhadhs-personal-workspace/issue/ANH-17/coder-workflow-checkout-existing-workingbranch-on-rework)
- [ ] 7. [ANH-18 — Coder find-event: approval status for event:coder stream jobs](https://linear.app/anhadhs-personal-workspace/issue/ANH-18/coder-find-event-approval-status-for-eventcoder-stream-jobs)
- [ ] 8. [ANH-20 — Remove or isolate stale check-queue skill](https://linear.app/anhadhs-personal-workspace/issue/ANH-20/remove-or-isolate-stale-check-queue-skill)
- [x] 9. [ANH-19 — Coder prompt vs workflow: single rule for /workspace checkout](https://linear.app/anhadhs-personal-workspace/issue/ANH-19/coder-prompt-vs-workflow-single-rule-for-workspace-checkout)
- [ ] 10. [ANH-21 — Coder find-event: complete_event docs vs API](https://linear.app/anhadhs-personal-workspace/issue/ANH-21/coder-find-event-complete-event-docs-vs-api)
- [ ] 11. [ANH-22 — entrypoint: verbose Claude logging for debugging](https://linear.app/anhadhs-personal-workspace/issue/ANH-22/entrypoint-verbose-claude-logging-for-debugging)
- [ ] 12. [ANH-23 — GH_TOKEN PAT scopes for push and PR](https://linear.app/anhadhs-personal-workspace/issue/ANH-23/gh-token-pat-scopes-for-push-and-pr)

## Redis MCP (swarm-redis)

### Goal

Keep the `swarm-redis` MCP server aligned with how coder and reviewer workers use Redis streams and delegation tools.

### Checklist

- [ ] Audit tools in `mcp-servers/swarm-redis/app/server.py` against coder/reviewer skills (`find-event`, `workflow`) and `skills/swarm/SKILL.md`; add or adjust tools/fields where agents still guess or pass untrusted identity.
- [ ] Document how workers reach the server (stdio vs `streamable-http`), ports, and `REDIS_URL` for local Docker.
- [ ] Package/run instructions: image build, compose or `docker run` (worker images build from repo root; default CMD runs `scripts/swarm-agent-entrypoint.sh` which registers `swarm-redis` MCP via `SWARM_REDIS_MCP_URL`).
- [ ] Reconcile with **Agent identity** below (auth middleware, server-derived `agentID` / `agentRole` on delegations).

## Reviewer + Claude Code `/review`

### Goal

Use Claude Code’s built-in `/review` skill in the reviewer container for structured code review, authenticated with `ANTHROPIC_API_KEY` only (no Greptile, CodeRabbit, or third-party review APIs).

Tracked in Linear: [ANH-8 — Reviewer agent: Claude Code /review workflow](https://linear.app/anhadhs-personal-workspace/issue/ANH-8/reviewer-agent-claude-code-review-workflow).

### Checklist

- [x] Define checkout, review, confirm, and handoff in `templates/reviewer/skills/workflow/SKILL.md` and `templates/reviewer/prompt.md` (`/review`, not `/code-review`; no `complete_event`; approved → coder opens PR).
- [ ] Document container run: `templates/reviewer/Dockerfile`, image tag, `--env-file .env` (`ANTHROPIC_API_KEY`, `GH_TOKEN`), and rebuild after template changes so the image is not stale.
- [ ] Document how `deploy-container.sh` mounts `claude-swarm` over `~/.claude` (template skills live in the image unless the volume is omitted or skills are re-seeded).
- [ ] Smoke-test: `docker build -t swarm-reviewer templates/reviewer`, clone a branch in `/workspace`, run `claude -p "/review high …"` per the workflow skill against a real repo.
- [ ] Wire `find-event` / queue polling to the new workflow when peer handoffs are ready (`targetBranch`, `sender`).

## Agent identity and delegations

### Goal

Give each container a stable logical identity (`agentID`, `agentRole`) and attach that identity to swarm writes—without trusting values the model passes through MCP tool calls.

Tracked in Linear: [ANH-9 — Give each container a stable agent ID](https://linear.app/anhadhs-personal-workspace/issue/ANH-9/give-each-container-a-stable-agent-id).

### Problem

If identity fields are tool arguments the model sets, callers can spoof them. That is fine for casual debugging but not for trustworthy attribution or audit trails. Container hostname (`$HOSTNAME`) identifies a runtime instance but is not authentication and should not be the sole logical identity.

### Recommended model

| Concept | Purpose |
|---|---|
| `agentID` | Stable logical identity for a worker, e.g. `coder-1`, `reviewer-2` |
| `agentRole` | Role name: `coder`, `reviewer`, `orchestrator` |
| `instanceID` | Ephemeral container/runtime id, e.g. Docker hostname; optional |

Store these on delegated tasks and other swarm writes (for example `from` on `event:coder` / `event:reviewer` should become `fromAgentID` / `fromAgentRole`, not free-text role only).

### Trust boundary

- **Self-reported (low trust):** Environment variables such as `SWARM_AGENT_ID` / `SWARM_AGENT_ROLE` read by the agent and passed into tools. Easy to wire up; spoofable.
- **Server-derived (preferred):** One secret token per container (or per agent) at startup. MCP client sends it on each HTTP request (e.g. `Authorization: Bearer …`). `swarm-redis` resolves token → `{agentID, agentRole}` and attaches that identity when writing Redis—**do not** accept `agent_id` as a tool argument for writes.

### Implementation checklist

- [x] Provision stable `agentID` + `agentRole` per container when starting workers (`scripts/deploy-container.sh`): pass via env; document recreate semantics. *(Done: `SWARM_CONTAINER_ID` injected per run in `deploy-container.sh`; new ID each start with `--rm`.)*
- [ ] Provision tokens when starting containers: generate or assign token tied to that `agentID`; configure Claude MCP HTTP client headers if supported.
- [ ] Add auth middleware or per-request lookup in `swarm-redis` for `streamable-http` transport; reject writes without a valid token (or fall back to `unknown` only in dev behind an explicit flag).
- [ ] Extend delegation `task_fields` / `write_*_task` to persist server-derived `agentID`, `agentRole`, and optional `instanceID`; do not accept identity as tool arguments.
- [ ] Document token registry format (env file, Redis hash `agent:<token>`, or static map for local dev).
- [ ] Align `STRUCTURE.md` delegation tables with the new fields once implemented.
- [ ] Decide whether delegated tasks should record `fromAgentID` in addition to `from` role.

### Out of scope (for now)

- Cryptographic signing of handoff payloads.
- Cross-host federation or multi-tenant isolation beyond shared Docker network.

### Related

- Large orchestrator plans should not live in `events.prompt`; use a separate plan store + reference field (see design discussion in repo). Reduces log and `read_events` noise independently of identity work.

## Orchestrator HTTP swarm

### Goal

The orchestrator explores the current codebase, sends HTTP tasks only to agents that have something to evaluate, and handles their replies. Redis job publish is no longer the orchestrator path.

### Checklist

- [x] [ANH-29 — swarm skill: explore codebase, then send HTTP tasks](https://linear.app/anhadhs-personal-workspace/issue/ANH-29/swarm-skill-explore-codebase-then-send-http-tasks)
- [x] [ANH-30 — queue: accept orchestrator role and host replies](https://linear.app/anhadhs-personal-workspace/issue/ANH-30/queue-accept-orchestrator-role-and-host-replies)
- [x] [ANH-31 — message-agent: reply to orchestrator](https://linear.app/anhadhs-personal-workspace/issue/ANH-31/message-agent-reply-to-orchestrator)
- [x] [ANH-32 — Publish agent port 9999 for host orchestrator](https://linear.app/anhadhs-personal-workspace/issue/ANH-32/publish-agent-port-9999-for-host-orchestrator)
