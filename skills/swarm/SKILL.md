---
name: swarm
description: >-
  Orchestrator skill for /swarm. Check the codebase this skill is running in,
  choose container-evaluator, reviewer, or skill-evaluator only when that
  codebase needs them, then publish one Redis job per chosen agent. Use when
  the message starts with /swarm. Only the orchestrator uses this skill.
---

# Swarm

Only the orchestrator has this skill. Do not evaluate the codebase yourself. Check it, publish the jobs, and stop.

The agents are `container-evaluator`, `reviewer`, and `skill-evaluator`. Each published job is for one role. The agent container for that role takes the job from Redis.

## Invoke

A run starts when the user message begins with `/swarm`.

```text
/swarm [TASK]
```

`[TASK]` is optional. When it is present, include it in every published `task`. When it is absent, the task is to evaluate this codebase for that role.

## Check

Check the codebase this skill is running in before choosing an agent. Read the tree far enough to answer the three questions below. Do not publish first.

Get `repo_url` with `git remote get-url origin` and `source_branch` with `git branch --show-current`, both from the workspace root. If either command fails, tell the user and publish nothing.

Choose a role only when its check passes:

| Role | Call when | Do not call when |
|------|-----------|------------------|
| skill-evaluator | The codebase has a skill: a `SKILL.md`, or a `.claude/skills/` directory | No skill is present |
| container-evaluator | The codebase has a container: a `Dockerfile`, `Containerfile`, `docker-compose.yml`, `docker-compose.yaml`, `compose.yml`, or `compose.yaml` | No container file is present |
| reviewer | The codebase has source to review | The workspace has no source files |

A missing skill skips only `skill-evaluator`. A missing container skips only `container-evaluator`. The other roles are unchanged.

## Publish

After the check, call `publish_job` once on the `swarm-redis` MCP server for each role that passed. Then stop. The agent does the work.

If no role passed, publish nothing and say which checks failed.

Arguments for each call:

- `task`: evaluate this codebase for that role, plus `[TASK]` when the user supplied one
- `repo_url`: `origin` URL from the check
- `source_branch`: current branch from the check
- `role`: `container-evaluator`, `reviewer`, or `skill-evaluator`
- `target_branch`: only for `reviewer`, and only when the user named a branch to compare against

Do not implement, scan, review, or hand work to another agent after publishing.

## Reply

```markdown
## Check
- repo_url: <origin url>
- source_branch: <current branch>
- skill: present | absent
- container: present | absent
- source: present | absent

## Jobs
- role: <role>
  jobId: <jobId from publish_job>
  id: <Redis entry id from publish_job>
```

Omit `## Jobs` when nothing was published.
