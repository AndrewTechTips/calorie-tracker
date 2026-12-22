"""The CI vulnerability gate (audit_dependencies.py) and the lock file."""

import re
from pathlib import Path

from audit_dependencies import ACCEPTED, problems

BACKEND = Path(__file__).parent.parent


def _report(vulns, **extra):
    return {"dependencies": [{"name": "pillow", "version": "13.0.0", "vulns": vulns, **extra}]}


def _vuln(fixes=(), vuln_id="GHSA-x", aliases=("CVE-1",)):
    return {"id": vuln_id, "aliases": list(aliases), "fix_versions": list(fixes)}


def test_an_unknown_vulnerability_fails():
    assert len(problems(_report([_vuln()]), {})) == 1


def test_an_accepted_one_passes_by_any_of_its_ids():
    assert problems(_report([_vuln()]), {"CVE-1": "why"}) == []
    assert problems(_report([_vuln()]), {"GHSA-x": "why"}) == []


def test_an_accepted_one_fails_once_a_fix_exists():
    [line] = problems(_report([_vuln(fixes=["13.0.1"])]), {"CVE-1": "why"})
    assert "13.0.1" in line


def test_accepting_one_does_not_hide_another_in_the_same_package():
    assert len(problems(_report([_vuln(), _vuln(vuln_id="GHSA-y", aliases=["CVE-2"])]), {"CVE-1": "why"})) == 1


def test_a_package_that_could_not_be_audited_fails():
    assert len(problems({"dependencies": [{"name": "x", "skip_reason": "not on PyPI"}]}, {})) == 1


def test_the_reason_pillow_is_accepted_still_holds():
    if "CVE-2026-137940" not in ACCEPTED:
        return
    ours = [p for p in BACKEND.rglob("*.py") if ".venv" not in p.parts and p.name not in ("audit_dependencies.py", Path(__file__).name)]
    assert ours
    assert [str(p) for p in ours if "ImageMath" in p.read_text(encoding="utf-8")] == []


def test_every_direct_dependency_is_locked_at_its_own_version():
    pins = re.compile(r"^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?==([^\s;\\]+)", re.M)
    locked = dict(pins.findall((BACKEND / "requirements.txt").read_text()))
    direct = pins.findall((BACKEND / "requirements.in").read_text())
    assert len(direct) > 10
    assert {n: v for n, v in direct if locked.get(n) != v} == {}
