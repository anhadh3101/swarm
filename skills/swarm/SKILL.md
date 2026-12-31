---
name: swarm
description: >-
  Orchestrator skill for /swarm. Explore the current codebase, choose
  container-evaluator, reviewer, or skill-evaluator only when that codebase
  needs them, then send one HTTP task per chosen agent and handle their
  responses. Use when the message starts with /swarm, or when a message ends
  with a `from: agent=... sessionId=...` line. Only the orchestrator uses this
  skill.
---

# Swarm

You are the orchestrator. You run on the host, and each agent runs in a container named after its role. Do not evaluate the codebase yourself.

The agents are `container-evaluator`, `reviewer`, and `skill-evaluator`. Send a task only to an agent that has something to evaluate in this codebase.

## Invoke

A run starts when the user message begins with `/swarm`.

```text
/swarm [TASK]
```

`[TASK]` is optional. When it is present, include it in every sent task. When it is absent, the task is to evaluate this codebase for that role.

A later message that ends with `from: agent=<agent> sessionId=<id>` is an agent response. Handle it with "When an agent responds". Do not start a new `/swarm` run for it.

## Explore and choose agents

Do this before starting the queue or sending anything. Send a task only to agents that have something to evaluate in this codebase.

1. From the workspace root, get `repo_url` with `git remote get-url origin` and `source_branch` with `git branch --show-current`. If either fails, tell the user and stop.
2. List the files with `git ls-files`. This skips dependencies and build output.
3. Choose each agent using this table:

| Agent | Send a task only if the list has | Otherwise |
|-------|----------------------------------|-----------|
| `container-evaluator` | A `Dockerfile`, `Containerfile`, or Compose file, including variants such as `Dockerfile.dev` and `api.Dockerfile` | Skip: no container files |
| `skill-evaluator` | A `SKILL.md` | Skip: no skills |
| `reviewer` | Source code, not only docs, config, or lockfiles | Skip: no source code |

4. Compare `git rev-parse HEAD` with `git ls-remote origin "refs/heads/<source_branch>"`. If they differ, or there are uncommitted changes, warn the user that agents only see what is pushed.

Decide each agent separately. Do not send a task "just in case", even if `[TASK]` asks for a full evaluation. If the user names an agent that has nothing to evaluate, skip it and say why.

If no agent is chosen, do not start the queue. Tell the user why each one was skipped and stop.

For each chosen agent, keep the matching paths and include them in its task.

## Start the queue

Agents respond through the queue on port 9999. Start it from the workspace root if it is not running:

```bash
SWARM_ROOT="$(python3 -c 'import os; print(os.path.dirname(os.path.dirname(os.path.realpath(os.path.expanduser("~/.claude/skills/swarm")))))')"
curl -s -o /dev/null http://127.0.0.1:9999/ ||
  ROLE=orchestrator CLAUDE_CWD="$(git rev-parse --show-toplevel)" nohup node \
    "$SWARM_ROOT/queue/server.js" \
    >/tmp/swarm-queue.log 2>&1 &
```

## Send

Send one message to each chosen agent. If `docker port <agent> 9999` fails, that agent is not running. Report it and continue with the others.

```bash
jq -Rs \
  --arg fromId "$CLAUDE_CODE_SESSION_ID" \
  --arg toId "<session id, or empty>" \
  --arg repoUrl "<repo url>" \
  --arg branch "<branch>" \
  '{
    from: {agent: "orchestrator", sessionId: $fromId, sessionName: ""},
    to: {sessionId: $toId, sessionName: ""},
    repoUrl: $repoUrl,
    workingBranch: $branch,
    prompt: .
  }' <<'MESSAGE' | curl -sS --fail-with-body \
    -H 'content-type: application/json' \
    --data-binary @- "http://$(docker port <agent> 9999)/message"
<task>
Relevant files: <matching paths, or main source directories for reviewer>
When you are done, send your full result to the orchestrator with the message-agent skill, as a response to this message.
MESSAGE
```

- For a new task, leave the session ID empty.
- `<task>`: evaluate this codebase for that role, plus `[TASK]` when supplied. For `reviewer`, include the comparison branch if the user named one.
- `{"accepted":true}` means delivered, not finished. Do not wait or poll. Reply to the user and stop.

Do not implement, scan, review, or evaluate the codebase yourself after sending.

## When an agent responds

A response arrives as a new message in this session, ending with `from: agent=<agent> sessionId=<id>`.

1. Report the result to the user, and say which agents have not responded yet.
2. If the agent asked a question or its result is incomplete, send it a message with that `sessionId` as the session ID.
3. Otherwise, do not respond. Never send only an acknowledgement.
4. Once every agent has responded, give one combined summary.

## Reply

```markdown
## Agents
- repo_url: <origin url>
- source_branch: <current branch>
- container-evaluator: sent | skipped (no container files) | not running | <error>
- skill-evaluator: sent | skipped (no skills) | not running | <error>
- reviewer: sent | skipped (no source code) | not running | <error>
```
