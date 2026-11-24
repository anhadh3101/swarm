import os
import subprocess
from pathlib import Path

from dotenv import load_dotenv
from mcp.server import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

REPO_ROOT = Path(
    os.environ.get("SWARM_REPO_ROOT", Path(__file__).resolve().parents[3])
)
ENV_FILE = Path(os.environ.get("SWARM_ENV_FILE", REPO_ROOT / ".env"))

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
    """Start a detached swarm agent container by running scripts/deploy-container.sh.

    role must be 'coder' or 'reviewer'. Returns the logical container_id
    (SWARM_CONTAINER_ID / Docker name) and the Docker container hash.
    """
    role_name = role.strip().lower()
    template = TEMPLATES.get(role_name)
    if not template:
        allowed = ", ".join(sorted(TEMPLATES))
        raise ValueError(f"Unknown role '{role}'. Expected one of: {allowed}")

    if not ENV_FILE.is_file():
        raise FileNotFoundError(f"Missing env file: {ENV_FILE}")

    script = REPO_ROOT / "scripts" / "deploy-container.sh"
    if not script.is_file():
        raise FileNotFoundError(f"Missing script: {script}")

    result = subprocess.run(
        [str(script), role_name],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise RuntimeError(detail or f"deploy-container.sh failed for '{role_name}'")

    docker_id = ""
    container_id = ""
    for line in result.stdout.splitlines():
        text = line.strip()
        if not text:
            continue
        if text.startswith("Started "):
            container_id = text.removeprefix("Started ").strip()
        elif not docker_id:
            docker_id = text
    if not container_id:
        raise RuntimeError(
            result.stdout.strip()
            or f"deploy-container.sh returned no container id for '{role_name}'"
        )

    return {
        "container_id": container_id,
        "docker_id": docker_id,
        "role": role_name,
        "image": template["image"],
        "status": "started",
    }


@mcp.tool()
def remove_container(container_id: str) -> dict[str, str]:
    """Stop and remove a swarm worker container by its Docker container name."""
    cid = container_id.strip()
    if not cid:
        raise ValueError("container_id is required")

    script = REPO_ROOT / "scripts" / "remove-container.sh"
    if not script.is_file():
        raise FileNotFoundError(f"Missing script: {script}")

    result = subprocess.run(
        [str(script), cid],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise RuntimeError(detail or f"remove-container.sh failed for '{cid}'")

    return {"container_id": cid, "status": "removed"}


if __name__ == "__main__":
    mcp.run(transport="streamable-http")