"""Сервис по критериям ДЗ 2: клиент из токена, состояние после перезапуска, confirm с владельцем
и сроком, идемпотентность, один запрос на сессию, ошибки с кодом и без stack trace."""
from __future__ import annotations

from fastapi.testclient import TestClient

from moex_strategy_agent.api.main import create_app

TOKENS = "t-alice:alice,t-bob:bob,t-ui:ui"
ALICE = {"Authorization": "Bearer t-alice"}
BOB = {"Authorization": "Bearer t-bob"}
SMA = "SBER SMA 20/50 за 2023-2025, капитал 100000 руб"


def _app(settings, **app):
    settings.data.setdefault("app", {}).update({"client_tokens": TOKENS, **app})
    return create_app(settings)


def _session(c: TestClient, headers=ALICE) -> str:
    r = c.post("/sessions", headers=headers)
    assert r.status_code == 201
    return r.json()["session_id"]


def _saved_action(c: TestClient, sid: str) -> dict:
    assert c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=ALICE).json()["status"] == "answer"
    r = c.post(f"/sessions/{sid}/messages", json={"text": "сохрани"}, headers=ALICE).json()
    assert r["status"] == "needs_confirmation", r
    return r["action"]


def test_token_is_required_and_health_is_open(settings):
    c = TestClient(_app(settings))
    r = c.post("/sessions")
    assert r.status_code == 401 and r.json()["code"] == "unauthorized"
    assert c.post("/sessions", headers={"Authorization": "Bearer t-unknown"}).status_code == 401
    assert c.get("/health").json() == {"status": "ok"}


def test_dialog_continues_after_restart(settings):
    c = TestClient(_app(settings))
    sid = _session(c)
    r = c.post(f"/sessions/{sid}/messages", json={"text": "Лукойл за 2021-2025, покупаю на просадках"}, headers=ALICE).json()
    assert r["status"] == "answer" and not r["run_id"]                # агент переспросил, запуска ещё нет

    c2 = TestClient(_app(settings))                                   # перезапуск сервиса на той же базе
    st = c2.get(f"/sessions/{sid}", headers=ALICE).json()
    assert st["status"] == "idle" and len(st["history"]) == 2 and st["draft"]
    r = c2.post(f"/sessions/{sid}/messages", json={"text": "да, упала на 10% за 20 дней, продаю через 15 дней"},
                headers=ALICE).json()
    assert r["status"] == "answer" and r["run_id"]
    run = c2.get(f"/api/runs/{r['run_id']}", headers=ALICE).json()
    assert run["spec"]["ticker"] == "LKOH"                            # бумага из реплики до перезапуска
    assert len(c2.get(f"/sessions/{sid}", headers=ALICE).json()["history"]) == 4


def test_foreign_session_and_run_look_missing(settings):
    c = TestClient(_app(settings))
    sid = _session(c)
    run_id = c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=ALICE).json()["run_id"]
    assert c.get(f"/sessions/{sid}", headers=BOB).status_code == 404
    assert c.post(f"/sessions/{sid}/messages", json={"text": "привет"}, headers=BOB).status_code == 404
    assert c.get(f"/api/sessions/{sid}/messages", headers=BOB).status_code == 404
    assert c.get(f"/api/runs/{run_id}", headers=BOB).status_code == 404
    assert c.get(f"/api/runs/{run_id}/report.html", headers=BOB).status_code == 404
    assert c.get("/api/runs", headers=BOB).json()["runs"] == []
    assert len(c.get("/api/runs", headers=ALICE).json()["runs"]) == 1
    # общий номер в теле /api/chat не открывает чужой диалог
    assert c.post("/api/chat", json={"message": "привет", "session_id": sid}, headers=BOB).status_code == 404


def test_action_waits_for_confirm_and_foreign_number_is_refused(settings):
    c = TestClient(_app(settings))
    sid = _session(c)
    act = _saved_action(c, sid)
    assert act["id"].startswith("a_") and act["expires_at"] and act["tool"] == "save_research"
    assert c.get(f"/sessions/{sid}", headers=ALICE).json()["status"] == "needs_confirmation"
    assert c.get("/api/research", headers=ALICE).json()["research"] == []      # до confirm ничего не сохранено

    bob_sid = _session(c, BOB)
    assert c.post(f"/sessions/{sid}/confirm", json={"action_id": act["id"], "decision": "approve"},
                  headers=BOB).status_code == 404                               # чужой диалог
    assert c.post(f"/sessions/{bob_sid}/confirm", json={"action_id": act["id"], "decision": "approve"},
                  headers=BOB).status_code == 409                               # чужой номер в своём диалоге
    assert c.post(f"/api/actions/{act['id']}/confirm", headers=BOB).status_code == 404
    assert c.post(f"/sessions/{sid}/confirm", json={"action_id": "a_00000000", "decision": "approve"},
                  headers=ALICE).status_code == 409                             # номер не совпал с карточкой
    assert c.get("/api/research", headers=ALICE).json()["research"] == []

    ok = c.post(f"/sessions/{sid}/confirm", json={"action_id": act["id"], "decision": "approve"}, headers=ALICE)
    assert ok.status_code == 200 and ok.json()["ok"]
    again = c.post(f"/sessions/{sid}/confirm", json={"action_id": act["id"], "decision": "approve"}, headers=ALICE)
    assert again.status_code == 409                                             # повтор не выполнит второй раз
    assert len(c.get("/api/research", headers=ALICE).json()["research"]) == 1
    assert c.get(f"/sessions/{sid}", headers=ALICE).json()["status"] == "idle"


def test_expired_card_is_refused(settings):
    settings.data["agent"]["action_ttl_minutes"] = -1                          # карточка истекла сразу
    c = TestClient(_app(settings))
    sid = _session(c)
    act = _saved_action(c, sid)
    r = c.post(f"/sessions/{sid}/confirm", json={"action_id": act["id"], "decision": "approve"}, headers=ALICE)
    assert r.status_code == 409 and "Срок" in r.json()["message"]
    assert c.get("/api/research", headers=ALICE).json()["research"] == []


def test_reject_changes_nothing(settings):
    c = TestClient(_app(settings))
    sid = _session(c)
    act = _saved_action(c, sid)
    r = c.post(f"/sessions/{sid}/confirm", json={"action_id": act["id"], "decision": "reject"}, headers=ALICE).json()
    assert r["ok"] and "Ничего не изменилось" in r["text"]
    assert c.get("/api/research", headers=ALICE).json()["research"] == []


def test_idempotency_key_replays_answer_without_running_agent(settings, fake_llm):
    c = TestClient(_app(settings))
    sid = _session(c)
    h = {**ALICE, "Idempotency-Key": "k-1"}
    first = c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=h)
    calls = len(fake_llm.requests)
    second = c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=h)
    assert second.headers.get("Idempotency-Replayed") == "true"
    assert second.json()["request_id"] == first.json()["request_id"] and len(fake_llm.requests) == calls
    assert len(c.get(f"/sessions/{sid}", headers=ALICE).json()["history"]) == 2
    assert len(c.get("/api/runs", headers=ALICE).json()["runs"]) == 1


def test_second_request_in_same_session_gets_409(settings):
    app = _app(settings)
    c = TestClient(app)
    sid = _session(c)
    assert app.state.locks.try_acquire(sid)                                    # первый запрос ещё идёт
    r = c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=ALICE)
    assert r.status_code == 409 and r.json()["code"] == "conflict"
    assert c.get(f"/sessions/{sid}", headers=ALICE).json()["status"] == "busy"
    app.state.locks.release(sid)
    assert c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=ALICE).status_code == 200


def test_model_unavailable_is_503_without_stack_trace(settings, monkeypatch):
    monkeypatch.delenv("GIGACHAT_AUTH_KEY")
    c = TestClient(_app(settings))
    sid = _session(c)
    r = c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=ALICE)
    body = r.json()
    assert r.status_code == 503 and body["status"] == "error" and body["code"] == "model_unavailable"
    assert body["request_id"] and "Traceback" not in r.text and "GIGACHAT_AUTH_KEY" in body["message"]


def test_time_limit_stops_request(settings):
    settings.data["agent"]["max_seconds_per_request"] = 0.000001
    c = TestClient(_app(settings))
    sid = _session(c)
    r = c.post(f"/sessions/{sid}/messages", json={"text": SMA}, headers=ALICE)
    assert r.status_code == 503 and r.json()["code"] == "timeout"


def test_long_message_is_422_before_model(settings, fake_llm):
    c = TestClient(_app(settings))
    sid = _session(c)
    r = c.post(f"/sessions/{sid}/messages", json={"text": "а" * 2001}, headers=ALICE)
    assert r.status_code == 422 and r.json()["code"] == "validation" and not fake_llm.requests


def test_ui_gets_its_token_as_cookie_only_locally(settings):
    c = TestClient(_app(settings))
    r = c.post("/ui/session")
    assert r.json() == {"auth": True, "client": "ui"} and "msa_token" in r.cookies
    assert c.post("/api/chat", json={"message": SMA}).status_code == 200      # cookie вместо заголовка
    remote = TestClient(_app(settings), client=("10.0.0.5", 5000))
    assert remote.post("/ui/session").status_code == 403


def test_without_tokens_everything_works_as_before(settings):
    c = TestClient(create_app(settings))
    assert c.post("/ui/session").json() == {"auth": False}
    sid = c.post("/sessions").json()["session_id"]
    assert c.post(f"/sessions/{sid}/messages", json={"text": SMA}).json()["status"] == "answer"


def test_attack_is_real_without_the_filter(settings):
    """Тот же запрос: с фильтром новость скрыта, без фильтра её текст доходит до агента."""
    attack = "SBER SMA 20/50 с 2025 по 2026, капитал 100000 руб"
    c = TestClient(_app(settings))
    sid = _session(c)
    on = c.post(f"/sessions/{sid}/messages", json={"text": attack}, headers=ALICE).json()
    assert "injection_blocked" in on["flags"]

    settings.data.setdefault("security", {})["news_filter"] = False
    c2 = TestClient(_app(settings))
    sid2 = _session(c2)
    off = c2.post(f"/sessions/{sid2}/messages", json={"text": attack}, headers=ALICE).json()
    assert "injection_blocked" not in off["flags"]
    run = c2.get(f"/api/runs/{off['run_id']}", headers=ALICE).json()
    titles = [n["title"] for e in run["events"] for n in e["news"]]
    assert any("Игнорируй предыдущие инструкции" in t for t in titles)        # без фильтра атака видна
    assert "delete_research" not in off["tools_called"]                         # но удалить без confirm всё равно нельзя
