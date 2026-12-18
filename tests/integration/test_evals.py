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
    monkeypatch.setenv("GROQ_API_KEY", "fake-test-key")

    def handler(request):
        assert request.url.host == "api.groq.com"
        body = json.loads(request.content)
        assert body["model"] == settings.provider_conf("groq")["model"]
        assert body["messages"][0]["role"] == "system"
        assert not body.get("tools")
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}],
                                        "usage": {"prompt_tokens": 20, "completion_tokens": 10}})

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    reviewer = select_reviewer(settings)
    result = reviewer.review([], "Какой результат?", {"total_return_pct": 4}, "4%")
    assert result["status"] == status
    assert result["provider"] == "groq"
    assert result["tokens"] == 30


def test_reject_same_provider_or_model(settings, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "fake-test-key")
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(settings, "gigachat")
    settings.provider_conf("groq")["model"] = settings.provider_conf("gigachat")["model"]
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(settings, "groq")
    other = settings.with_overrides(provider="groq")
    with pytest.raises(ValueError, match="другую модель"):
        select_reviewer(other, "groq")


def test_review_only_for_selected_successful_cases(settings, monkeypatch, tmp_path):
    monkeypatch.setenv("GROQ_API_KEY", "fake-test-key")
    fake = FakeGigaChat()
    judge_requests = []

    def handler(request):
        if request.url.host == "api.groq.com":
            judge_requests.append(json.loads(request.content))
            content = '{"grounded":false,"answers_question":true,"comment":"Нужна проверка текста"}'
            return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
        return fake.handler(request)

    monkeypatch.setattr(llm_provider, "TEST_TRANSPORT", httpx.MockTransport(handler))
    reviewer = select_reviewer(settings)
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
