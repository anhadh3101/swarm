import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from mcp.server import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

REPO_ROOT = Path(
    os.environ.get("SWARM_REPO_ROOT", Path(__file__).resolve().parents[3])
)
ENV_FILE = Path(os.environ.get("SWARM_ENV_FILE", REPO_ROOT / ".env"))
DOCKER_NETWORK = os.environ.get("SWARM_DOCKER_NETWORK", "swarm")
CLAUDE_CONFIG_VOLUME = os.environ.get("CLAUDE_CONFIG_VOLUME", "claude-swarm")

TEMPLATES: dict[str, dict[str, str]] = {
    "coder": {"image": "swarm-coder", "skill": "find-event"},
    "reviewer": {"image": "swarm-reviewer", "skill": "find-event"},
}

# Initialize the FastMCP server
mcp = FastMCP(
    "swarm-docker",
    host=os.environ.get("MCP_HOST", "127.0.0.1"),
    port=int(os.environ.get("MCP_PORT", "9002")),
)


def _docker(*args: str) -> str:
    result = subprocess.run(
        ["docker", *args],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or f"docker {args[0]} failed")
    return result.stdout.strip()


# Endpoint to check the health of the server
@mcp.custom_route("/health", methods=["GET"])
async def health(_request: Request) -> JSONResponse:
    try:
        _docker("info", "--format", "{{.ServerVersion}}")
    except Exception as exc:
        return JSONResponse(
            {"status": "error", "detail": str(exc)},
            status_code=503,
        )
    return JSONResponse({"status": "ok"})


@mcp.tool()
def create_container(role: str) -> dict[str, str]:
    """Start a detached swarm agent container from a prebuilt template.

    role must be 'coder' or 'reviewer'. Returns the logical container_id
    (SWARM_CONTAINER_ID / Docker name) and the Docker container hash.
    """
    template = TEMPLATES.get(role.strip().lower())
    if not template:
        allowed = ", ".join(sorted(TEMPLATES))
        raise ValueError(f"Unknown role '{role}'. Expected one of: {allowed}")

    if not ENV_FILE.is_file():
        raise FileNotFoundError(f"Missing env file: {ENV_FILE}")

    role_name = role.strip().lower()
    image = template["image"]
    skill = template["skill"]
    container_id = f"{role_name}-{uuid4().hex[:8]}"
    deployed_at = (
        datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    )

    queue_js = REPO_ROOT / "queue" / "server.js"
    docker_args: list[str] = [
        "run",
        "-d",
        "--rm",
        "--name",
        container_id,
        "--network",
        DOCKER_NETWORK,
        "--env-file",
        str(ENV_FILE),
        "--label",
        "swarm.managed=true",
        "--label",
        f"swarm.role={role_name}",
        "--label",
        f"swarm.container_id={container_id}",
        "--label",
        f"swarm.deployed_at={deployed_at}",
        "-v",
        f"{CLAUDE_CONFIG_VOLUME}:/home/agent/.claude",
        "-e",
        "CLAUDE_CONFIG_DIR=/home/agent/.claude",
        "-e",
        f"SWARM_CONTAINER_ID={container_id}",
        "-e",
        f"SWARM_LOOP_SKILL={skill}",
    ]
    if queue_js.is_file():
        docker_args.extend(["-v", f"{queue_js}:/opt/swarm/queue.js:ro"])
    docker_args.extend([image, "/opt/swarm/entrypoint.sh"])

    docker_id = _docker(*docker_args)

    return {
        "container_id": container_id,
        "docker_id": docker_id,
        "role": role_name,
        "image": image,
        "deployed_at": deployed_at,
        "status": "started",
    }


@mcp.tool()
def stop_container(container_id: str) -> dict[str, str]:
    """Stop a running swarm-managed container by its container_id."""
    cid = container_id.strip()
    if not cid:
        raise ValueError("container_id is required")

    managed = _docker(
        "ps",
        "-q",
        "--filter",
        "label=swarm.managed=true",
        "--filter",
        f"name=^{cid}$",
    )
    if not managed:
        raise ValueError(f"No running swarm-managed container named '{cid}'")

    _docker("stop", cid)
    return {"container_id": cid, "status": "stopped"}


if __name__ == "__main__":
    mcp.run(transport="streamable-http")