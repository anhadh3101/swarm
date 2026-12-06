import os
from datetime import datetime, timezone
from uuid import uuid4

from mcp.server import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

from model import JOBS, ROLES, job_fields
from redis_client import get_redis

# Initialize the FastMCP server
mcp = FastMCP(
    "swarm-redis",
    host=os.environ.get("MCP_HOST", "127.0.0.1"),
    port=int(os.environ.get("MCP_PORT", "9001")),
)

# Endpoint to check the health of the server
@mcp.custom_route("/health", methods=["GET"])
async def health(_request: Request) -> JSONResponse:
    try:
        # Ping the redis client, if it fails then redis isn't connected
        get_redis().ping()
    except Exception as exc:
        return JSONResponse(
            {"status": "error", "detail": str(exc)},
            status_code=503,
        )
    return JSONResponse({"status": "ok"})


def _require(value: str, name: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError(f"{name} is required")
    return text


def _require_role(value: str) -> str:
    role = value.strip()
    if role not in ROLES:
        allowed = ", ".join(ROLES)
        raise ValueError(f"role must be one of: {allowed}")
    return role


@mcp.tool()
def publish_job(
    task: str,
    repo_url: str,
    source_branch: str,
    role: str,
    target_branch: str = "",
) -> dict[str, str]:
    """Append one task to the jobs stream.

    jobId is a new UUID and startTime is the time of this call. The caller
    supplies task, repo_url, source_branch, and role. role is one of
    container-evaluator, reviewer, or skill-evaluator. target_branch is
    optional and is stored only when set, for a reviewer comparing against
    that branch. Returns the Redis entry id and jobId.
    """
    job_id = str(uuid4())
    start_time = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    fields = job_fields(
        job_id,
        start_time,
        _require(task, "task"),
        _require(repo_url, "repo_url"),
        _require(source_branch, "source_branch"),
        _require_role(role),
        target_branch.strip(),
    )
    entry_id = get_redis().xadd(JOBS, fields)
    return {"id": entry_id, "jobId": job_id}


if __name__ == "__main__":
    mcp.run(transport="streamable-http")
