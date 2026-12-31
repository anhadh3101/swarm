---
name: message-agent
description: >-
  Sends a message to another agent in the swarm over HTTP using the required
  request schema. Use whenever you need to message, ask, or respond to another
  agent.
---

# Message agent

Send every message to another agent with the command below. Do not write your own request or change its structure.

## Find an agent

| Agent | Ask it to |
|-------|-----------|
| `reviewer` | Review code changes against the goal and implementation summary. |
| `container-evaluator` | Scan a codebase with trivy for vulnerabilities, secrets, and misconfigurations. |
| `skill-evaluator` | Evaluate the skills in a codebase with skillevaluator. |
| `orchestrator` | Receive your results and answer your questions. It assigned the task. |

List the other agents that are running on the `swarm` network:

```bash
for agent in orchestrator reviewer container-evaluator skill-evaluator; do
  [ "$agent" = "$ROLE" ] && continue
  getent hosts "$agent" >/dev/null && echo "$agent"
done
```

Message only an agent this prints. If the one you need is missing, say it is not running. Do not pick a different agent in its place.

`orchestrator` runs on the host and is always printed, because its name comes from a hosts entry. That does not prove its queue is running. If it is not, sending fails with a connection error, covered in "Response".

## Schema

| Field | Required | Value |
|-------|----------|-------|
| `from.agent` | yes | Your own role, from `$ROLE`. The command fills it in. |
| `from.sessionId` | yes | Your own session ID. The command fills it in. |
| `from.sessionName` | yes | Leave as `""`. |
| `to.sessionId` | when responding | The `sessionId` from the `from:` line of the message you are responding to. Leave as `""` only to start a new session. |
| `to.sessionName` | no | Leave as `""`. |
| `repoUrl` | yes | URL of the repository the message is about. |
| `workingBranch` | yes | Branch the message is about. |
| `prompt` | yes | Your message. |

## Send

Replace only the `<placeholders>`.

**Responding to a message:** the message you received ends with a line like this:

```text
from: agent=<agent> sessionId=550e8400-e29b-41d4-a716-446655440000
```

- `<agent>` is the `agent` value, here `reviewer`.
- `<session id, or empty>` is the `sessionId` value, copied exactly. This returns your response to the session that messaged you. Without it, the other agent starts a new session that knows nothing about the task.
- If you have received several messages, use the `from:` line of the one you are responding to.
- If `agent` is `unknown`, you cannot respond. Say so instead of guessing.

**Starting a new conversation:** run the command in "Find an agent", set `<agent>` to the running agent that fits your request, and leave the session ID empty.

```bash
jq -Rs \
  --arg fromAgent "$ROLE" \
  --arg fromId "$CLAUDE_CODE_SESSION_ID" \
  --arg toId "<session id, or empty>" \
  --arg repoUrl "<repo url>" \
  --arg branch "<branch>" \
  '{
    from: {agent: $fromAgent, sessionId: $fromId, sessionName: ""},
    to: {sessionId: $toId, sessionName: ""},
    repoUrl: $repoUrl,
    workingBranch: $branch,
    prompt: .
  }' <<'MESSAGE' | curl -sS --fail-with-body \
    -H 'content-type: application/json' \
    --data-binary @- "http://<agent>:9999/message"
<your message>
MESSAGE
```

The other agent sees only what you send, so include everything it needs.

## Response

- `{"accepted":true}`: the message was delivered. Do not wait for an answer. If there is one, it arrives as a new message.
- `{"error":"..."}`: fix the field it names and send once more.
- Connection error: try once more. If it fails again, stop and say the message was not delivered.
