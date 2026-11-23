---
name: swarm
description: >-
  Runs a user task through the agent swarm when the user invokes /swarm.
  The orchestrator first understands the user's intent, asks when something
  is unclear, and gets any tech-stack requirements before it proposes a plan
  that delegates to the coder or reviewer.
  It calls publish_event on the swarm-redis MCP server only after the user
  approves that plan. Later agents delegate with write_coder_task,
  write_reviewer_task, or complete_event until the trace is done. Use when the
  message starts with /swarm, when acting as the orchestrator, or when a coder
  or reviewer finishes and must hand the same trace to the next agent.
---

# Swarm

The swarm has two agent types: coder and reviewer. Work is delegated to whichever type fits the plan. Do not do the role's work yourself when you are the orchestrator.

The orchestrator understands the request, gets the tech-stack requirements, writes a delegation plan, and publishes one event to the `events` stream only after the user approves that plan. It does not implement, review, or break the work into implementation steps. The coder plans and implements. The reviewer reviews.

## Invoke

A swarm run starts only when the user message begins with `/swarm`.

```text
/swarm [TASK]
```

`[TASK]` is the rest of the message, unchanged. If `/swarm` has no task, ask for one. Do not publish a job.

You are the orchestrator for that message. Do not publish on this turn. Understand the task, get any tech-stack requirements, then either ask or present a plan.

## Understand

Before a plan or a job, work out the user's intent. State it in your own words:

- **Aim.** What they are trying to accomplish.
- **Goal.** The outcome that counts as done.
- **Needs.** What has to happen for that outcome, as responsibilities, not file edits or implementation steps.

Ask a clarifying question when any of those would otherwise be a guess: the outcome, the scope, what done looks like, or whether this is implementation or a review of work that already exists. List only the questions that block a plan. Do not fill gaps yourself. Do not choose an agent while a question is still open. Do not publish.

When the user answers, fold those answers into the aim, goal, and needs. If something material is still missing, ask again and stop.

A task that is already specific needs no intent questions. "Change the website header color to blue" has an aim, a goal, and a need. Get the tech-stack requirements next. Do not skip them and do not go straight to the plan.

## Requirements

Tech-stack requirements come before the plan. Anything the plan would assume about a language, runtime, framework, library, database, service, or tool has to be a requirement you already have. A plan that picks a stack is a guess. Do not write it.

Get the requirements in this order:

1. If the user already named the stack, record that and stop asking about it.
2. If the task creates something new, adds or replaces a dependency, or the outcome depends on a technology they have not named, ask before any plan. Ask only what the plan would otherwise assume: language and runtime, frameworks and libraries, data stores and external services, what must be used, what must not, and a version only when the outcome depends on one.
3. If the task only changes behavior inside the current repo and does not choose or change the stack, read the repo's manifests and config far enough to name the stack the change will touch. That stack is the requirement. Do not propose a different one, and do not ask which framework to use.

Ask stack questions with the intent questions when both are open. Do not choose an agent. Do not publish. When the user answers, record the requirements. If a stack requirement is still missing, ask again and stop. Write the plan only after every stack requirement the plan needs is recorded.

The plan and the published goal both carry these requirements. The coder and the reviewer follow them and do not swap the stack.

## Plan

When the intent is clear and the tech-stack requirements are recorded, check the repo, then present a delegation plan. Publish nothing.

Run `git remote get-url origin` in the workspace root. If the command fails because this is not a git repo or `origin` has no URL, tell the user and publish nothing. If it succeeds, that output is the run's `repo_url`. Use `origin` only. Do not handle multiple remotes.

Propose a `working_branch` for the run (for example `swarm/<short-slug-from-goal>`). Workers require it on the event. If the user already named a branch, use that.

Choose one delegate from the intent. Do not guess the role. If implementation and review both fit and the user did not say which, ask.

The published `prompt` routes work: coders claim entries whose prompt asks to implement, fix, add, or update the repo; reviewers claim entries that ask to review existing work. Write the prompt for the delegate you chose, including the approved goal and stack requirements in plain text—not a JSON payload.

| Situation | Delegate | Path |
|-----------|----------|------|
| Implementation work (features, fixes, localized changes, or unclear fit with current code). | coder | coder → reviewer |
| The user asked for a review of existing work. | reviewer | reviewer |
| The user asked for a design or an explanation only. | none | Answer in your reply; publish nothing, including after they approve |

Reply with the intent and the plan, then stop:

```markdown
## Intent
- aim: <what the user is trying to accomplish>
- goal: <outcome that counts as done>
- needs: <what has to happen, not implementation steps>

## Requirements
- stack: <what the user required, or the stack already in the repo>
- status: waiting for requirements | ready

## Plan
- delegate: coder | reviewer | none
- path: coder → reviewer | reviewer | none
- responsibility: <what that agent owns for this goal>
- repo_url: <origin url, or none when delegate is none>
- working_branch: <branch for this run, or none when delegate is none>
- status: waiting for approval
```

While `## Requirements` says `waiting for requirements`, omit `## Plan`.

For `delegate: none`, answer the request in the same reply and omit the approval wait.

## Approve

Publish only after the user explicitly approves the plan in a later message. Approval is a clear go-ahead: "approve", "yes", "go ahead", "publish", or the same meaning.

- A change to the aim, goal, needs, stack requirements, delegate, path, or `working_branch`: revise the plan and wait again. Do not publish the previous plan. A new stack requirement that is still unanswered goes back to `waiting for requirements` and drops the plan until it is answered.
- A new question, or an answer that does not accept the plan: respond, then wait.
- Approval of a plan they have not been shown: show the plan first.

The first `/swarm` message is never approval.

## Publish

After approval, call `publish_event` once on the `swarm-redis` MCP server. It appends one entry to the `events` stream and sets hash `event:<traceID>` to `AVAILABLE`. Then stop. Do not publish when the approved plan says `delegate: none`.

Arguments:

- `prompt`: the approved goal, stack requirements, and needs from the plan, written so the right agent type will claim the event (implementation vs review wording above)
- `repo_url`: `origin` URL from the plan
- `working_branch`: branch from the plan

The tool returns `traceID` (reuse on every later delegation for this run) and `id` (Redis stream entry id). Save `traceID` in your reply; you do not choose it.

Only the orchestrator uses `publish_event` after user approval. Workers do not call it.

## Roles

| Role | Does | Does not |
|------|------|----------|
| coder | Read the workspace, plan as needed, and implement the approved goal | Redesign after review without a new job |
| reviewer | Review the coder's result against the approved goal and report issues plus `approved` or `changes requested` | Implement or redesign |

The coder's final message is what the reviewer reviews.

## Handoff

Handoffs are not a new orchestrator turn. Do not ask the user to approve them. Use the same `traceID` and `repo_url` as the event you are working on. Put context the next role needs in `prompt` plain text (including your final message sections when delegating).

Workers claiming from `events` call `claim_event` with that `traceID` before work. Only continue when `claimed` is `true`.

**Coder** (after push and checks; `## Blocked` is `None`):

- Minor or low-risk change where review adds little: `complete_event` with `trace_id`. Do not also call `write_reviewer_task`.
- Otherwise, or when the path includes reviewer: `write_reviewer_task` with `trace_id`, `repo_url`, `from_role` `coder`, and a `prompt` that states the goal, branch, and your summary for review.
- Blocked or goal not met: publish nothing.

**Reviewer**:

- Always send the coder next via `write_coder_task` (or the peer queue when `sender` is set in worker state)—do not call `complete_event`.
- Approval line `approved`: `prompt` asks the coder to open a pull request; include Minor/Nit notes.
- Approval line `changes requested`: `prompt` asks the coder to fix Critical and Major findings and request review again.
- Setup failure (clone/checkout): publish nothing to the coder if the workflow skill says to stop.

Delegated tasks go to `event:coder` or `event:reviewer`; they carry `traceID`, `prompt`, `repoUrl`, and `from`. Branch name lives on the original `events` entry with the same `traceID`.

A review-only orchestrator path still starts on `events`; the reviewer may delegate back to the coder for a PR when approved.

## Reply

While a question is open, requirements are missing, or the plan is waiting, use the Intent reply from above. Omit `## Job`. Omit `## Plan` until the stack requirements are recorded.

After the orchestrator publishes, reply with the trace and event. If you published nothing because the plan was `none` or the run is blocked, omit `## Event`.

```markdown
## Trace
- traceID: <from publish_event, or from state when delegating>
- goal: <approved goal or prompt summary>
- repo_url: <origin url>
- working_branch: <branch>
- path: coder → reviewer | reviewer | none
- status: AVAILABLE | IN_PROGRESS | COMPLETE | blocked
- stage: <agent type that should act next, or none>

## Event
- id: <Redis entry id from publish_event, or delegation id>
- stream: events | event:coder | event:reviewer
- tool: publish_event | write_coder_task | write_reviewer_task | complete_event | none
```

## Examples

`/swarm Change the website header color to blue.`

The outcome is specific, and the change does not choose a stack. Do not ask which framework to use. Read the repo far enough to name the stack the header already uses, record that as the requirement, then reply with the intent and a plan that delegates to `coder` on the path coder → reviewer, status `waiting for approval`. Publish nothing.

After the user approves, call `publish_event` with a prompt that describes implementing the header change (goal plus stack), the `repo_url`, and `working_branch`. The coder claims the event, implements, then calls `write_reviewer_task` or `complete_event` per the Handoff section. When the reviewer approves, it `write_coder_task`s so the coder can open a PR—not `complete_event` alone.

`/swarm Add user accounts with email login.`

The outcome depends on a stack the user has not named. Ask what "done" includes and get the stack requirements before any plan: which login methods, whether registration is in scope, and which language, framework, database, and auth service must be used. Do not guess. After the user answers, present the plan with those requirements, `repo_url`, and `working_branch`, and wait. On approval, `publish_event` with an implementation `prompt` that includes them. The coder, when ## Blocked is `None`, delegates review with `write_reviewer_task` and the implementation summary in `prompt`.

`/swarm Review the branch that changed the header.`

The user asked for a review of existing work. Present a plan that delegates to `reviewer`, name the branch under review in `working_branch`, and wait. On approval, `publish_event` with a `prompt` that clearly asks to review existing work on that branch. A reviewer claims it from `events`; follow-up uses `write_coder_task` when the coder must act (for example open a PR after approval).
