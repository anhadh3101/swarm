JOBS = "jobs"

ROLES = ("container-evaluator", "reviewer", "skill-evaluator")


def job_fields(
    job_id: str,
    start_time: str,
    task: str,
    repo_url: str,
    source_branch: str,
    role: str,
    target_branch: str = "",
) -> dict[str, str]:
    fields = {
        "jobId": job_id,
        "startTime": start_time,
        "task": task,
        "repoUrl": repo_url,
        "sourceBranch": source_branch,
        "role": role,
    }
    if target_branch:
        fields["targetBranch"] = target_branch
    return fields

