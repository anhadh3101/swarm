---
name: trivy
description: >-
  Scans a codebase and its container images with the trivy CLI for
  vulnerabilities, secrets, and misconfigurations. Use when evaluating a
  codebase for container vulnerabilities, secrets, vulnerabilities, or
  misconfigurations.
---

# Trivy

Use the `trivy` CLI already installed in this container. Do not install another scanner, and do not reimplement the checks yourself.

For the codebase, run:

```bash
trivy fs --scanners vuln,secret,misconfig .
```

For each container image built from the codebase, run:

```bash
trivy image --scanners vuln,secret,misconfig <image>
```

Do not enable the license scanner.
