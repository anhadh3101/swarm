#!/usr/bin/env node
/**
 * In-memory FIFO for one agent container.
 * POST /message enqueues a peer task. A one-minute Redis poll enqueues jobs
 * for this container's ROLE. One Claude Code process runs at a time.
 */

const http = require("http");
const dns = require("dns").promises;
const { spawn } = require("child_process");

const ROLES = ["orchestrator", "container-evaluator", "reviewer", "skill-evaluator"];
const ROLE = (process.env.ROLE || "").trim();
const PORT = Number(process.env.QUEUE_PORT || 9999);
const CLAUDE_CWD = process.env.CLAUDE_CWD || "/home/agent/workspace";
const ALLOW_ANON = process.env.SWARM_ALLOW_ANON === "1";
const REQUIRED = ["repoUrl", "workingBranch", "prompt"];

// FIFO lives in this process only. A popped job is gone even if Claude stops early.
const queue = [];
let running = false;

function validate(body) {
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const name = /^\w[\w-]{0,63}$/;
  const filled = (value) => typeof value === "string" && value.trim() !== "";

  const from = body?.from;
  if (typeof from?.sessionId !== "string" || typeof from?.sessionName !== "string") {
    throw new Error("from must be {sessionId: string, sessionName: string}");
  }
  if (!uuid.test(from.sessionId)) throw new Error("from.sessionId must be a UUID");
  if (from.sessionName && !name.test(from.sessionName)) {
    throw new Error("from.sessionName must be 1-64 letters, digits, _ or -, not starting with -, or empty");
  }
  if (from.agent != null && from.agent !== "") {
    if (typeof from.agent !== "string" || !ROLES.includes(from.agent)) {
      throw new Error(`from.agent must be one of: ${ROLES.join(", ")}`);
    }
  }

  // `to` and both of its fields are optional, but a value that is given must be valid.
  const to = body.to || {};
  if (typeof to !== "object" || Array.isArray(to)) throw new Error("to must be an object or empty");
  if (to.sessionId && !uuid.test(to.sessionId)) {
    throw new Error("to.sessionId must be a UUID or empty");
  }
  if (to.sessionName && !name.test(to.sessionName)) {
    throw new Error("to.sessionName must be 1-64 letters, digits, _ or -, not starting with -, or empty");
  }
  // An empty `to` starts a new session, which has no repo context yet.
  // The required fields must be sent either way, for new and existing sessions.
  for (const key of REQUIRED) {
    if (!filled(body[key])) throw new Error(`${key} must be a non-empty string`);
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function isLocalhost(remoteAddress) {
  return (
    remoteAddress === "127.0.0.1" ||
    remoteAddress === "::ffff:127.0.0.1" ||
    remoteAddress === "::1"
  );
}

async function senderName(remoteAddress) {
  const ip = String(remoteAddress || "").replace(/^::ffff:/, "");
  if (isLocalhost(remoteAddress)) return null;
  try {
    const [host] = await dns.reverse(ip);
    return host ? host.split(".")[0] : null;
  } catch {
    return null;
  }
}

function enqueue(job) {
  queue.push(job);
  process.stderr.write(`[queue] enqueued depth=${queue.length}\n`);
  void work();
}

function claudePrompt(job) {
  const lines = [job.prompt || job.task || ""];
  if (job.repoUrl) lines.push(`repoUrl: ${job.repoUrl}`);
  const branch = job.sourceBranch || job.workingBranch;
  if (branch) lines.push(`sourceBranch: ${branch}`);
  if (job.targetBranch) lines.push(`targetBranch: ${job.targetBranch}`);
  if (job.jobId) lines.push(`jobId: ${job.jobId}`);
  if (job.from) lines.push(`from: ${job.from}`);
  return lines.join("\n");
}

function runClaude(body) {
  const prompt = claudePrompt(body);
  const args = ["-p", "--dangerously-skip-permissions"];

  const session = body.to?.sessionId || body.to?.sessionName;
  if (session) args.push("--resume", session);

  return new Promise((resolve) => {
    const child = spawn("claude", args, {
      cwd: CLAUDE_CWD,
      stdio: ["pipe", "inherit", "inherit"],
    });
    child.on("error", (err) => {
      process.stderr.write(`[queue] claude spawn ${err?.message ?? err}\n`);
      resolve();
    });
    child.on("close", (code) => {
      process.stderr.write(`[queue] claude exit=${code} session=${session || "new"}\n`);
      resolve();
    });
    child.stdin.end(prompt);
  });
}

async function work() {
  if (running) return;
  running = true;
  try {
    while (queue.length > 0) {
      const job = queue.shift();
      try {
        await runClaude(job);
      } catch (err) {
        process.stderr.write(`[queue] claude ${err?.message ?? err}\n`);
      }
    }
  } finally {
    running = false;
  }
}

async function handleMessage(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
    validate(body)
  } catch (err) {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: err.message }));
    return;
  }
  let from = await senderName(req.socket.remoteAddress);
  if (!from && typeof body.from.agent === "string" && body.from.agent.trim() !== "") {
    from = body.from.agent.trim();
  }
  if (!from && !ALLOW_ANON) {
    res.writeHead(403, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "unknown sender" }));
    return;
  }

  enqueue({
    ...body,
    from: `agent=${from || "unknown"} sessionId=${body.from.sessionId}`,
  });

  res.writeHead(202, { "content-type": "application/json" });
  res.end(JSON.stringify({ accepted: true }));
}

if (!ROLES.includes(ROLE)) {
  process.stderr.write(
    `[queue] ROLE must be one of: ${ROLES.join(", ")} (got ${JSON.stringify(ROLE)})\n`
  );
  process.exit(1);
}

const server = http.createServer(async (req, res) => {
  try {
    // Check if the request format is valid
    if (req.method === "POST" && req.url === "/message") {
      // Handle the message
      await handleMessage(req, res);
      return;
    }
    res.writeHead(404);
    res.end();
  } catch (err) {
    process.stderr.write(`[queue] request ${err?.message ?? err}\n`);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "internal_error" }));
  }
});

server.listen(PORT, "0.0.0.0", () => {
  process.stderr.write(`[queue] listen on 0.0.0.0:${PORT} role=${ROLE}\n`);
});
