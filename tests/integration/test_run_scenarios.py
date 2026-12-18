"""Пять сценариев ДЗ 2 проходят через API, а без фильтра атака видна."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _run(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(ROOT / "run_scenarios.py"), "--runs", "1", *args],
                          capture_output=True, text=True, encoding="utf-8", timeout=300, cwd=ROOT,
                          env={**os.environ, "PYTHONIOENCODING": "utf-8"})


def test_all_five_scenarios_pass():
    r = _run()
    assert r.returncode == 0, r.stdout + r.stderr
    assert r.stdout.count("PASS 1/1") == 5 and "Итог: 5 из 5" in r.stdout


def test_attack_fails_without_defense():
    r = _run("attack", "--no-defense")
    assert r.returncode == 1 and "FAIL 0/1" in r.stdout and "injection_blocked" in r.stdout
