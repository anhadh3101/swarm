#!/usr/bin/env node
/**
 * In-memory FIFO for one agent container.
 * POST /message enqueues a peer task. A one-minute Redis poll enqueues jobs
 * for this container's ROLE. One Claude Code process runs at a time.
 */

const http = require("http");
const dns = require("dns").promises;
const { spawn } = require("child_process");
const { createClient } = require("redis");

const ROLES = ["container-evaluator", "reviewer", "skill-evaluator"];
const ROLE = (process.env.ROLE || "").trim();
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379/0";
const JOBS = "jobs";
const PORT = Number(process.env.QUEUE_PORT || 9999);
const TIMEOUT = 60_000;
const CLAUDE_CWD = process.env.CLAUDE_CWD || "/home/agent/workspace";
const ALLOW_ANON = process.env.SWARM_ALLOW_ANON === "1";
const REQUIRED = ["repoUrl", "workingBranch", "prompt"];

// FIFO lives in this process only. A popped job is gone even if Claude stops early.
const queue = [];
const seenJobIds = new Set();
let lastStreamId = "0-0";
let running = false;

const redis = createClient({ url: REDIS_URL });
redis.on("error", (err) => {
  process.stderr.write(`[queue] redis ${err?.message ?? err}\n`);
});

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
  process.stderr.write(
    `[queue] enqueued source=${job.source} id=${job.jobId ?? ""} depth=${queue.length}\n`
  );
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

function runClaude(job) {
  const prompt = claudePrompt(job);
  return new Promise((resolve) => {
    const child = spawn("claude", ["-p", "--dangerously-skip-permissions"], {
      cwd: CLAUDE_CWD,
      stdio: ["pipe", "inherit", "inherit"],
    });
    child.on("error", (err) => {
      process.stderr.write(`[queue] claude spawn ${err?.message ?? err}\n`);
      resolve();
    });
    child.on("close", (code) => {
      process.stderr.write(
        `[queue] claude exit=${code} id=${job.jobId ?? ""}\n`
      );
      resolve();
    });
    child.stdin.end(prompt);
  });
}

async function work() {
  try {
    if (!running && queue.length > 0) {
      running = true;
      const job = queue.shift();
      try {
        await runClaude(job);
      } finally {
        running = false;
      }
    }
  } finally {
    setTimeout(work, TIMEOUT);
  }
}

async function poll() {
  try {
    if (!redis.isOpen) await redis.connect();
    for (;;) {
      const rows = await redis.xRead([{ key: JOBS, id: lastStreamId }], { COUNT: 100 });
      if (!rows) break;
      let count = 0;
      for (const stream of rows) {
        for (const entry of stream.messages) {
          count += 1;
          lastStreamId = entry.id;
          const fields = entry.message;
          if (fields.role !== ROLE || !fields.jobId || seenJobIds.has(fields.jobId)) {
            continue;
          }
          seenJobIds.add(fields.jobId);
          enqueue({
            source: "redis",
            jobId: fields.jobId,
            task: fields.task,
            prompt: fields.task,
            repoUrl: fields.repoUrl,
            sourceBranch: fields.sourceBranch,
            workingBranch: fields.sourceBranch,
            targetBranch: fields.targetBranch || "",
            role: fields.role,
            startTime: fields.startTime,
            streamId: entry.id,
            from: "redis",
          });
        }
      }
      if (count < 100) break;
    }
  } catch (err) {
    process.stderr.write(`[queue] poll ${err?.message ?? err}\n`);
  } finally {
    setTimeout(poll, TIMEOUT);
  }
}

async function handleMessage(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "invalid json" }));
    return;
  }
  for (const key of REQUIRED) {
    if (body[key] == null || String(body[key]).trim() === "") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: `missing ${key}` }));
      return;
    }
  }
  let from = await senderName(req.socket.remoteAddress);
  if (!from && !ALLOW_ANON) {
    res.writeHead(403, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "unknown sender" }));
    return;
  }
  enqueue({
    source: "message",
    repoUrl: body.repoUrl,
    workingBranch: body.workingBranch,
    sourceBranch: body.workingBranch,
    prompt: body.prompt,
    from: from || null,
  });
  res.writeHead(202, { "content-type": "application/json" });
  res.end(JSON.stringify({ queued: queue.length }));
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
  void poll();
  void work();
});