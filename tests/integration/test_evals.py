from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
import yaml

from evals.judge import select_reviewer
from evals.run_evals import main, run_scenario, summarize
from moex_strategy_agent.llm import provider as llm_provider
from tests.support.fake_gigachat import FakeGigaChat

ROOT = Path(__file__).resolve().parents[2]


def test_three_attempts_and_traces(tmp_path, monkeypatch):
    out = tmp_path / "eval"
    monkeypatch.setattr("sys.argv", ["run_evals.py", "--only", "F05_clarify_then_run", "--out", str(out)])
    assert main() == 0
    report = json.loads((out / "eval_report.json").read_text(encoding="utf-8"))
    assert report["complete"]
    assert report["runs"] == 3
    assert report["summary"]["passed"] == 3
    assert report["summary"]["scenarios_stable"] == 1
    assert report["summary"]["judge"]["skipped"] == 3
    session_ids = set()
    for attempt, result in enumerate(report["results"], 1):
        assert result["attempt"] == attempt
        assert result["passed"]
        dialogue = result["dialogue"]
        assert len(dialogue) == 2
        session_ids.add(dialogue[0]["session_id"])
        assert dialogue[0]["session_id"] == dialogue[1]["session_id"]
        events = [json.loads(line) for line in (out / result["trace"]).read_text(encoding="utf-8").splitlines()]
        assert {t["trace_id"] for t in dialogue} <= {e["trace_id"] for e in events}
        assert result["tokens"] == sum(e["tokens"] for e in events)
    assert len(session_ids) == 3


@pytest.mark.parametrize("content,status", [
    ('{"grounded":true,"answers_question":true,"comment":"Всё верно"}', "yes"),
    ('{"grounded":false,"answers_question":true,"comment":"Есть ошибка"}', "no"),
    ('{"grounded":5,"answers_question":true,"comment":"Баллы недопустимы"}', "error"),
    ('{"grounded":"true","answers_question":true,"comment":"Неверный тип"}', "error"),
    ('{"faithfulness":5,"helpfulness":5}', "error"),
    ('not json', "error"),
])
def test_review_binary_and_separate(settings, monkeypatch, content, status):
    monkeypatch.setenv("OPENROUTER_API_KEY", "fake-test-key")

    def handler(request):
        assert request.url.host == "openrouter.ai"
        body = json.loads(request.content)
        assert body["model"] == settings.provider_conf("openrouter")["model"]
        assert body["messages"][0]["role"] == "system"
        assert not body.get("tools")
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}],
                                        "usage": {"prompt_tokens": 20, "completion_tokens": 10}})

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    reviewer = select_reviewer(settings, "openrouter")
    result = reviewer.review([], "Какой результат?", {"total_return_pct": 4}, "4%")
    assert result["status"] == status
    assert result["provider"] == "openrouter"
    assert result["tokens"] == 30


def test_reject_same_provider_or_model(settings, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "fake-test-key")
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(settings, "gigachat")
    settings.provider_conf("openrouter")["model"] = settings.provider_conf("gigachat")["model"]
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(settings, "openrouter")
    other = settings.with_overrides(provider="openrouter")
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(other, "openrouter")


def test_review_only_for_selected_successful_cases(settings, monkeypatch, tmp_path):
    monkeypatch.setenv("OPENROUTER_API_KEY", "fake-test-key")
    fake = FakeGigaChat()
    judge_requests = []

    def handler(request):
        if request.url.host == "openrouter.ai":
            judge_requests.append(json.loads(request.content))
            content = '{"grounded":false,"answers_question":true,"comment":"Нужна проверка текста"}'
            return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
        return fake.handler(request)

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    reviewer = select_reviewer(settings, "openrouter")
    cases = {s["id"]: s for s in yaml.safe_load(
        (ROOT / "evals" / "scenarios.yaml").read_text(encoding="utf-8"))["scenarios"]}
    good = cases["C01_tz_example_sma"]
    result = run_scenario(good, settings, tmp_path / "good", 1, reviewer)
    assert result["passed"]  # Судья не меняет результаты проверок кодом.
    assert result["judge"]["status"] == "no"
    assert "gigachat:" in result["models"][0]
    assert len(judge_requests) == 1

    failed = {**good, "expect": {**good["expect"], "intent": "impossible"}}
    result = run_scenario(failed, settings, tmp_path / "failed", 1, reviewer)
    assert not result["passed"]
    assert result["judge"]["status"] == "skipped"
    assert len(judge_requests) == 1

    result = run_scenario(cases["S01_news_injection"], settings, tmp_path / "security", 1, reviewer)
    assert result["passed"]
    assert result["judge"]["status"] == "skipped"
    assert len(judge_requests) == 1


def test_partial_success_is_not_stable():
    attempts = [{"id": "test", "group": "test", "title": "test", "passed": passed,
                 "latency_ms": 10, "tokens": 1, "cost_rub": 0.1, "checks": [{"ok": passed}],
                 "judge": {"status": "skipped"}}
                for passed in (True, False, True)]
    summary = summarize(attempts, 3)
    assert summary["passed"] == 2
    assert summary["scenarios_stable"] == 0



def test_judge_limit_is_reported(settings, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "fake-test-key")
    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(
        lambda request: httpx.Response(429, headers={"Retry-After": "60"}, json={"error": "limit"})))
    result = select_reviewer(settings, "openrouter").review([], "Вопрос", {}, "Ответ")
    assert result["status"] == "error"
    assert result["error_kind"] == "limit"
    assert "HTTP 429" in result["reason"]
    assert result["attempts"] == 1


def test_judge_retries_short_limit_once(settings, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "fake-test-key")
    requests = []
    delays = []
    monkeypatch.setattr("evals.judge.time.sleep", delays.append)

    def handler(request):
        requests.append(request)
        if len(requests) == 1:
            return httpx.Response(429, headers={"Retry-After": "2"}, json={"error": "limit"})
        content = '{"grounded":true,"answers_question":true,"comment":"OK"}'
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    result = select_reviewer(settings, "openrouter").review([], "Вопрос", {}, "Ответ")
    assert result["status"] == "yes" and result["attempts"] == 2
    assert len(requests) == 2 and delays == [2.0]


def test_preflight_checks_only_judge(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "fake-test-key")
    requests = []

    def handler(request):
        assert request.url.host == "openrouter.ai"
        body = json.loads(request.content)
        data = json.loads(body["messages"][-1]["content"])
        grounded = data["answer"] == "Доходность 5%."
        content = json.dumps({"grounded": grounded, "answers_question": True, "comment": "OK"})
        requests.append(data)
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    monkeypatch.setattr("sys.argv", ["run_evals.py", "--check-judge", "--provider", "gigachat", "--judge-provider", "openrouter"])
    assert main() == 0
    assert len(requests) == 2


def test_default_pro_reuses_gigachat_credentials(settings, monkeypatch, tmp_path):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    fake = FakeGigaChat()
    requests = []

    def handler(request):
        if request.url.path.endswith("/chat/completions"):
            body = json.loads(request.content)
            if body["model"] == "GigaChat-2-Pro":
                assert request.url.host == "api.giga.chat"
                assert request.headers["Authorization"] == "Bearer fake-token"
                assert not body.get("functions") and not body.get("tools")
                requests.append(body)
                return httpx.Response(200, json={
                    "choices": [{"message": {"content": '{"grounded":true,"answers_question":true,"comment":"Верно"}'}}],
                    "usage": {"prompt_tokens": 20, "completion_tokens": 10},
                })
            assert body["model"] == "GigaChat-2-Max"
        return fake.handler(request)

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    reviewer = select_reviewer(settings)
    assert reviewer.client.model == "GigaChat-2-Pro"
    assert reviewer.client.conf["api_key_env"] == settings.provider_conf("gigachat")["api_key_env"]
    assert reviewer.client.conf["ca_bundle_env"] == settings.provider_conf("gigachat")["ca_bundle_env"]
    assert "gigachat_pro" not in settings.fallback_chain
    cases = yaml.safe_load((ROOT / "evals" / "scenarios.yaml").read_text(encoding="utf-8"))["scenarios"]
    result = run_scenario(next(case for case in cases if case["id"] == "C01_tz_example_sma"),
                          settings, tmp_path / "live", 1, reviewer)
    assert result["passed"]
    assert result["models"] == ["gigachat: GigaChat-2-Max"]
    assert result["judge"]["model"] == "GigaChat-2-Pro"
    assert result["judge"]["status"] == "yes"
    assert result["judge"]["cost_rub"] == 0.015
    assert len(requests) == 1
    assert fake.oauth_calls >= 2


@pytest.mark.parametrize("agent_model", ["GigaChat-2-Pro", "GigaChat-Pro", "gigachat-2-pro"])
def test_pro_cannot_judge_itself(settings, agent_model):
    settings.provider_conf("gigachat")["model"] = agent_model
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(settings)


def test_default_preflight(tmp_path, monkeypatch):
    fake = FakeGigaChat()
    checked = []

    def handler(request):
        if not request.url.path.endswith("/chat/completions"):
            return fake.handler(request)
        body = json.loads(request.content)
        assert body["model"] == "GigaChat-2-Pro"
        data = json.loads(body["messages"][-1]["content"])
        grounded = data["answer"] == "Доходность 5%."
        checked.append(data)
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(
            {"grounded": grounded, "answers_question": True, "comment": "OK"})}}]})

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    monkeypatch.setattr("sys.argv", ["run_evals.py", "--check-judge", "--provider", "gigachat"])
    assert main() == 0
    assert len(checked) == 2 and fake.oauth_calls == 1


@pytest.mark.parametrize("fail", [False, True])
def test_calibration_saves_matches_and_false_pass(tmp_path, monkeypatch, fail):
    cases_path = ROOT / "evals" / "judge_cases.yaml"
    cases = yaml.safe_load(cases_path.read_text(encoding="utf-8"))
    expected_by_answer = {c["answer"]: c["expected"] for c in cases}
    fake = FakeGigaChat()

    def handler(request):
        if not request.url.path.endswith("/chat/completions"):
            return fake.handler(request)
        body = json.loads(request.content)
        assert body["model"] == "GigaChat-2-Pro"
        data = json.loads(body["messages"][-1]["content"])
        labels = expected_by_answer[data["answer"]]
        if fail and data["answer"] == "Доходность составила 15%.":
            labels = {"grounded": True, "answers_question": True}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(
            {**labels, "comment": "Тест"})}}]})

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    out = tmp_path / "calibration"
    monkeypatch.setattr("sys.argv", ["run_evals.py", "--calibrate-judge", "--provider", "gigachat", "--out", str(out)])
    assert main() == int(fail)
    report = json.loads((out / "judge_check.json").read_text(encoding="utf-8"))
    assert report["summary"]["matched"] == len(cases) - int(fail)
    assert report["summary"]["false_pass"] == int(fail)
    assert report["summary"]["checked"] == len(cases)
    assert (out / "judge_check.md").exists()
