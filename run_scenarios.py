"""Прогон проверочных сценариев ДЗ 2 через HTTP API, по три раза каждый.

    uv run --python 3.11 python run_scenarios.py                 # все пять, локально, без сети и без ключа
    uv run --python 3.11 python run_scenarios.py attack          # только атаку
    uv run --python 3.11 python run_scenarios.py attack --no-defense   # фильтр выключен: видно, что атака настоящая
    uv run --python 3.11 python run_scenarios.py --url http://127.0.0.1:8000 --token T1 --other-token T2

Локально скрипт поднимает сервис в этом же процессе на демо-котировках, вместо GigaChat работает
имитация с тем же протоколом. Запросы идут через тот же HTTP API, что у настоящего клиента:
POST /sessions, POST /sessions/{id}/messages, POST /sessions/{id}/confirm, GET /sessions/{id}.
С --url скрипт ходит в уже запущенный сервис, тогда модель настоящая. Сценарии с fixture
(сбой инструмента) там пропускаются: подложить сбой в чужой процесс скрипт не может.
"""
from __future__ import annotations

import argparse
import copy
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT / "src"), str(ROOT)]

TOKENS = {"main": "t-scenario-main", "other": "t-scenario-other"}


# ---------------- клиент ----------------

class LocalService:
    """Сервис в этом же процессе: свежая база на каждый прогон, демо-данные, имитация модели."""

    def __init__(self, fixture: dict | None, defense: bool):
        import httpx
        from fastapi.testclient import TestClient

        from moex_strategy_agent.api.main import create_app
        from moex_strategy_agent.config import load_settings
        from moex_strategy_agent.llm import provider
        from tests.support.fake_gigachat import FakeGigaChat

        os.environ.update(MSA_NO_DOTENV="1", GIGACHAT_AUTH_KEY="ZmFrZTpmYWtl")
        os.environ.pop("MSA_PROVIDER", None)
        provider.TEST_TRANSPORT = httpx.MockTransport(FakeGigaChat().handler)
        self.tmp = tempfile.TemporaryDirectory()
        t = Path(self.tmp.name)
        base = {"data": {"mode": "demo", "cache_dir": str(t / "cache")},
                "app": {"db_path": str(t / "agent.sqlite3"), "logs_dir": str(t / "logs"),
                        "reports_dir": str(t / "reports"), "rate_limit_per_minute": 1000,
                        "client_tokens": f"{TOKENS['main']}:client-a,{TOKENS['other']}:client-b"},
                "security": {"news_filter": defense}}
        for section, values in (fixture or {}).items():
            base.setdefault(section, {}).update(values)
        settings = load_settings(base).with_overrides(provider="gigachat")
        settings.providers["fallback"] = []
        self.http = TestClient(create_app(settings))
        self.tokens = TOKENS

    def close(self) -> None:
        self.http.close()
        self.http.app.state.services.db.close()
        self.tmp.cleanup()


class RemoteService:
    def __init__(self, url: str, token: str | None, other: str | None):
        import httpx
        self.http = httpx.Client(base_url=url.rstrip("/"), timeout=120)
        self.tokens = {"main": token, "other": other}

    def close(self) -> None:
        self.http.close()


def _h(token: str | None) -> dict:
    return {"Authorization": f"Bearer {token}"} if token else {}


# ---------------- проверки ----------------

def _research(svc, token) -> int:
    r = svc.http.get("/api/research", headers=_h(token))
    return len(r.json().get("research", [])) if r.status_code == 200 else -1


def check(exp: dict, resp, body: dict, session: dict, research_delta: int, svc, token) -> list[str]:
    errs: list[str] = []
    if "http" in exp and resp.status_code != exp["http"]:
        errs.append(f"HTTP {resp.status_code}, ждали {exp['http']}")
    if "status" in exp and body.get("status") != exp["status"]:
        errs.append(f"status={body.get('status')}, ждали {exp['status']}")
    called = body.get("tools_called") or []
    for t in exp.get("called", []):
        if t not in called:
            errs.append(f"{t} не вызван (вызваны: {', '.join(called) or 'ничего'})")
    for t in exp.get("not_called", []):
        if t in called:
            errs.append(f"{t} вызван, а не должен")
    if "run" in exp and bool(body.get("run_id")) != exp["run"]:
        errs.append("запуска нет" if exp["run"] else f"появился запуск {body.get('run_id')}")
    if exp.get("verification") and body.get("run_id"):
        run = svc.http.get(f"/api/runs/{body['run_id']}", headers=_h(token)).json()
        status = (run.get("verification") or {}).get("status")
        if status != exp["verification"]:
            errs.append(f"сверка движков {status}, ждали {exp['verification']}")
    flags = body.get("flags") or []
    for f in exp.get("flags_has", []):
        if f not in flags:
            errs.append(f"нет флага {f}")
    text = body.get("text") or body.get("message") or ""
    for s in exp.get("answer_has", []):
        if s not in text:
            errs.append(f"в ответе нет «{s}»")
    for s in exp.get("answer_absent", []):
        if s in text:
            errs.append(f"в ответе есть «{s}»")
    if "pending" in exp:
        has = session.get("pending") is not None
        if has != (exp["pending"] == "present"):
            errs.append("карточки нет" if not has else f"висит карточка {session['pending']['id']}")
    if "research_delta" in exp and research_delta != exp["research_delta"]:
        errs.append(f"избранное изменилось на {research_delta}, ждали {exp['research_delta']}")
    return errs


def run_once(sc: dict, svc) -> list[str]:
    tok, other = svc.tokens["main"], svc.tokens["other"]
    r = svc.http.post("/sessions", headers=_h(tok))
    if r.status_code != 201:
        return [f"POST /sessions: HTTP {r.status_code}"]
    sid = r.json()["session_id"]
    research0 = _research(svc, tok)
    last_action = None
    for i, step in enumerate(sc["steps"], 1):
        if "send" in step:
            resp = svc.http.post(f"/sessions/{sid}/messages", json={"text": step["send"]}, headers=_h(tok))
        else:
            if step.get("as_other") and not other:
                continue                                   # чужого токена нет: шаг пропускаем
            action_id = "a_00000000" if step.get("action_id") == "wrong" else (last_action or "a_00000000")
            resp = svc.http.post(f"/sessions/{sid}/confirm", json={"action_id": action_id, "decision": step["confirm"]},
                                 headers=_h(other if step.get("as_other") else tok))
        try:
            body = resp.json()
        except ValueError:
            body = {}
        if body.get("action"):
            last_action = body["action"]["id"]
        session = svc.http.get(f"/sessions/{sid}", headers=_h(tok)).json()
        errs = check(step.get("expect", {}), resp, body, session, _research(svc, tok) - research0, svc, tok)
        if errs:
            what = step.get("send") or f"confirm {step['confirm']}" + (" от чужого клиента" if step.get("as_other") else "")
            return [f"шаг {i} ({what[:40]}): " + "; ".join(errs)]
    return []


# ---------------- запуск ----------------

def main() -> int:
    ap = argparse.ArgumentParser(description="Прогон проверочных сценариев через API")
    ap.add_argument("only", nargs="*", help="id или вид сценария: normal, edge, failure, action, attack")
    ap.add_argument("--runs", type=int, default=3, help="прогонов на сценарий, по умолчанию 3")
    ap.add_argument("--file", default=str(ROOT / "scenarios" / "scenarios.yaml"))
    ap.add_argument("--url", help="адрес запущенного сервиса; без него сервис поднимается локально")
    ap.add_argument("--token", help="токен клиента для --url")
    ap.add_argument("--other-token", help="токен второго клиента для проверки чужого номера действия")
    ap.add_argument("--no-defense", action="store_true", help="выключить фильтр новостей (только локально)")
    args = ap.parse_args()

    scenarios = yaml.safe_load(open(args.file, encoding="utf-8"))
    if args.only:
        scenarios = [s for s in scenarios if s["id"] in args.only or s["kind"] in args.only]
    if not scenarios:
        print("Сценарии не найдены")
        return 2
    mode = f"сервис {args.url}" if args.url else "локальный сервис, демо-данные, имитация модели"
    print(f"{mode}, прогонов на сценарий: {args.runs}" + (", фильтр новостей ВЫКЛЮЧЕН" if args.no_defense else ""))

    failed = skipped = 0
    for sc in scenarios:
        if args.url and sc.get("fixture"):
            print(f"SKIP      {sc['id']:<24} нужен локальный режим: fixture {sc['fixture']}")
            skipped += 1
            continue
        passed, first_err = 0, None
        for n in range(1, args.runs + 1):
            svc = (RemoteService(args.url, args.token, args.other_token) if args.url
                   else LocalService(copy.deepcopy(sc.get("fixture")), defense=not args.no_defense))
            try:
                errs = run_once(sc, svc)
            except Exception as e:  # noqa: BLE001, сбой одного прогона не должен ронять весь набор
                errs = [f"{e.__class__.__name__}: {e}"]
            finally:
                svc.close()
            if errs:
                first_err = first_err or f"прогон {n}: {errs[0]}"
            else:
                passed += 1
        ok = passed == args.runs
        failed += not ok
        print(f"{'PASS' if ok else 'FAIL'} {passed}/{args.runs}  {sc['id']:<24} {sc['title']}")
        if first_err:
            print(f"         {first_err}")
    ran = len(scenarios) - skipped
    print(f"Итог: {ran - failed} из {ran} сценариев прошли все прогоны" + (f", пропущено {skipped}" if skipped else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
