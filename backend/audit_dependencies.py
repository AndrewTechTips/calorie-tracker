"""Known vulnerabilities in what production installs (requirements.txt).

Run in CI before every deploy, and weekly. Fails on any advisory that is not
in ACCEPTED, and ALSO on an accepted one as soon as a fixed version exists: an
exception is for "there is nothing to upgrade to yet", never a way to stay on a
vulnerable release.
"""

import json
import subprocess
import sys

# advisory id -> why it cannot be reached here. Any alias of the advisory works.
ACCEPTED = {
    # ImageMath integer division crash (low severity, no fixed release as of
    # 2026-12-22). Nothing here or in the installed packages uses ImageMath:
    # Pillow only opens and verifies uploads (routers/scan.py). Guarded by
    # tests/test_dependency_audit.py.
    "CVE-2026-137940": "ImageMath is never used",
}


def problems(report: dict, accepted: dict[str, str] = ACCEPTED) -> list[str]:
    found = []
    for dep in report["dependencies"]:
        if "skip_reason" in dep:
            found.append(f"{dep['name']}: not audited ({dep['skip_reason']})")
        for vuln in dep.get("vulns", []):
            ids = {vuln["id"], *vuln.get("aliases", [])}
            fixes = vuln.get("fix_versions") or []
            where = f"{dep['name']} {dep['version']}: {vuln['id']}"
            if not ids & accepted.keys():
                found.append(f"{where}, fixed in {', '.join(fixes) or 'no release yet'}")
            elif fixes:
                found.append(f"{where} was accepted, but {', '.join(fixes)} fixes it: upgrade and drop the exception")
    return found


def main() -> int:
    run = subprocess.run(
        [sys.executable, "-m", "pip_audit", "-r", "requirements.txt", "--disable-pip", "--no-deps"]
        + ["--format", "json", "--progress-spinner", "off"],
        capture_output=True,
        text=True,
    )
    try:
        report = json.loads(run.stdout)
    except json.JSONDecodeError:
        # Never read a broken audit as a clean one.
        print(run.stderr, file=sys.stderr)
        return 2
    found = problems(report)
    for line in found:
        print(f"VULNERABLE  {line}")
    print(f"{len(report['dependencies'])} packages audited, {len(found)} problem(s), {len(ACCEPTED)} accepted")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
