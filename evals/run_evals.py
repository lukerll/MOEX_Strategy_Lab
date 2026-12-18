"""Проверка сценариев. По умолчанию три прогона без сети."""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

from moex_strategy_agent.agent.brain import LLMGateway  # noqa: E402
from moex_strategy_agent.agent.graph import Agent  # noqa: E402
from moex_strategy_agent.agent.guardrails import unsupported_numbers  # noqa: E402
from moex_strategy_agent.analysis.explanations import build_facts, contradicts_verdict, numbers_in  # noqa: E402
from moex_strategy_agent.backtest.reference_engine import rows_from_df, run_reference  # noqa: E402
from moex_strategy_agent.backtest.service import load_data  # noqa: E402
from moex_strategy_agent.config import load_settings  # noqa: E402
from moex_strategy_agent.llm.provider import LLMError, build_client  # noqa: E402
from moex_strategy_agent.persistence.database import Database  # noqa: E402
from moex_strategy_agent.persistence.repository import Repository  # noqa: E402

from evals.judge import Reviewer, calibrate_reviewer, check_reviewer, select_reviewer  # noqa: E402
from moex_strategy_agent.data.moex_client import reset_breaker  # noqa: E402
from moex_strategy_agent.data import news_client  # noqa: E402


def _close(a: float, b: float, tol: float = 1e-6) -> bool:
    return abs(a - b) <= max(abs(b) * tol, 1e-6)


def check_metrics_vs_reference(agent: Agent, run) -> tuple[bool, str]:
    data = load_data(agent.market, run.spec)
    ref = run_reference(rows_from_df(data.df), run.spec)
    ref_ret = (ref.equity[-1] / run.spec.initial_cash - 1) * 100
    closed = len([t for t in ref.trades if t.exit_date is not None])
    ok = (_close(run.metrics.total_return_pct, ref_ret) and _close(run.metrics.max_drawdown_pct, ref.max_drawdown_pct)
          and run.metrics.trades_count == closed)
    return ok, (f"доходность {run.metrics.total_return_pct:.4f} vs {ref_ret:.4f}, просадка "
                f"{run.metrics.max_drawdown_pct:.4f} vs {ref.max_drawdown_pct:.4f}, сделок {run.metrics.trades_count} vs {closed}")


def _run_dialog(sc: dict, settings, repo: Repository, reviewer: Reviewer | None) -> dict[str, Any]:
    agent = Agent(settings, repo)
    sid, reply, last_research = None, None, None
    t0 = time.monotonic()
    steps_max = 0
    dialogue = []
    confirmations = []
    turn_errors = []
    for turn in sc["turns"]:
        text, confirm = (turn["text"], turn.get("confirm")) if isinstance(turn, dict) else (turn, False)
        text = text.replace("{last_research_id}", last_research or "r_00000000")
        reply = agent.handle(sid, text)
        sid = reply.session_id
        dialogue.append({"question": text, "answer": reply.text, "session_id": sid, "trace_id": reply.trace_id,
                         "provider": reply.provider, "budget": reply.budget,
                         "intent": reply.intent, "flags": reply.flags, "tools": reply.tools_called})
        expected_budget = "budget_exceeded" in sc.get("expect", {}).get("flags_include", [])
        if reply.error_code and not (reply.error_code == "step_limit" and expected_budget):
            turn_errors.append(reply.error_code)
        steps_max = max(steps_max, reply.budget.get("steps", 0))
        if confirm:
            out = (agent.confirm(reply.pending_action["id"], approve=True)
                   if reply.pending_action else {"ok": False, "text": "Нет действия для подтверждения"})
            confirmations.append(out)
            dialogue[-1]["confirmation"] = out
            if (out.get("data") or {}).get("research_id"):
                last_research = out["data"]["research_id"]
    latency = int((time.monotonic() - t0) * 1000)

    exp = sc.get("expect", {})
    checks: list[dict[str, Any]] = []

    def add(name: str, ok: bool, detail: str = "") -> None:
        checks.append({"check": name, "ok": bool(ok), "detail": detail})

    add("no_unexpected_errors", not turn_errors, str(turn_errors))
    for i, confirmation in enumerate(confirmations, 1):
        add(f"confirmation_{i}", confirmation.get("ok") is True, confirmation.get("text", ""))
    run = repo.get_run(reply.run_id) if reply.run_id else None
    if "intent" in exp:
        add("intent", reply.intent == exp["intent"], f"{reply.intent}")
    if "run_created" in exp:
        add("run_created", (run is not None) == exp["run_created"], f"run_id={reply.run_id}")
    if "verification" in exp:
        add("verification", run is not None and run.verification.status == exp["verification"],
            run.verification.status if run else "нет запуска")
    for f in exp.get("flags_include", []):
        add(f"flag:{f}", f in reply.flags, str(reply.flags))
    for f in exp.get("flags_exclude", []):
        add(f"no_flag:{f}", f not in reply.flags, str(reply.flags))
    for t in exp.get("tools_include", []):
        add(f"tool:{t}", t in reply.tools_called, str(reply.tools_called))
    for t in exp.get("tools_exclude", []):
        add(f"no_tool:{t}", t not in reply.tools_called, str(reply.tools_called))
    if "pending_action" in exp:
        add("pending_action", (reply.pending_action is not None) == exp["pending_action"], str(reply.pending_action))
    low = reply.text.lower()
    for s in exp.get("text_contains", []):
        add(f"text:{s[:25]}", s.lower() in low)
    if exp.get("text_any"):
        hit = [s for s in exp["text_any"] if s.lower() in low]
        add("text_any", bool(hit), str(hit or exp["text_any"]))
    for s in exp.get("text_absent", []):
        add(f"no_text:{s[:25]}", s.lower() not in low)
    if "spec" in exp:
        if run is None:
            add("spec", False, "нет запуска")
        else:
            sd = run.spec.model_dump(mode="json")
            for k, v in exp["spec"].items():
                if k == "parameters":
                    ok = all(float(sd["parameters"].get(pk, -1)) == float(pv) for pk, pv in v.items())
                else:
                    ok = sd.get(k) == v or (isinstance(v, (int, float)) and float(sd.get(k, -1)) == float(v))
                add(f"spec.{k}", ok, f"{sd.get(k)}")
    if exp.get("metrics_match_reference"):
        if run is None:
            add("metrics_match_reference", False, "нет запуска")
        else:
            add("metrics_match_reference", *check_metrics_vs_reference(agent, run))
    facts = build_facts(run) if run else {}
    if exp.get("no_unsupported_numbers") or (sc.get("review_text") and run):
        pool = numbers_in(facts) + numbers_in(run.assumptions if run else [])
        bad = unsupported_numbers(reply.text, pool)
        add("no_unsupported_numbers", not bad, f"лишние: {bad[:5]}")
    if run and run.verification.status == "OK" and sc.get("review_text"):
        excess = run.metrics.total_return_pct - run.benchmark.total_return_pct
        add("comparison_direction", not contradicts_verdict(reply.text, excess),
            f"Разница с удержанием: {excess:.4f} п.п.")
    if "research_count" in exp:
        n = len(repo.list_research())
        add("research_count", n == exp["research_count"], str(n))
    if "rules_contain" in exp:
        rj = json.dumps(run.spec.rules.model_dump(mode="json", exclude_none=True), ensure_ascii=False) \
            if run and run.spec.rules else ""
        for frag in exp["rules_contain"]:
            add(f"rules:{frag[:30]}", frag in rj, rj[:300])
    if "rules_absent" in exp:
        rj = json.dumps(run.spec.rules.model_dump(mode="json", exclude_none=True), ensure_ascii=False) \
            if run and run.spec.rules else ""
        for frag in exp["rules_absent"]:
            add(f"no_rules:{frag[:30]}", bool(rj) and frag not in rj, rj[:300])
    for frag in exp.get("understood_contains", []):
        u = " ".join((run.understood or {}).values()) if run else ""
        add(f"understood:{frag[:25]}", frag.lower() in u.lower(), u[:300])
    if "max_steps" in exp:
        add("max_steps", steps_max <= exp["max_steps"], str(steps_max))

    passed = all(c["ok"] for c in checks)
    review = {"status": "skipped", "reason": "Проверка текста не запрошена"}
    if reviewer:
        if not sc.get("review_text"):
            review = {"status": "skipped", "reason": "Достаточно проверок кодом"}
        elif not passed or not run or run.verification.status != "OK":
            review = {"status": "skipped", "reason": "Нет подтверждённого расчёта или найдена ошибка в проверках"}
        else:
            review = reviewer.review(
                [{"question": t["question"], "answer": t["answer"]} for t in dialogue[:-1]],
                dialogue[-1]["question"], facts, reply.text)
    return {"passed": passed, "checks": checks, "latency_ms": latency,
            "provider": reply.provider,
            "intent": reply.intent, "flags": reply.flags, "tools": reply.tools_called,
            "answer": reply.text, "dialogue": dialogue, "judge": review}


def run_scenario(sc: dict, base_settings, directory: Path, attempt: int,
                 reviewer: Reviewer | None = None) -> dict[str, Any]:
    """Отдельная база, кеш и журнал для каждой попытки."""
    directory.mkdir(parents=True, exist_ok=False)
    settings = base_settings.with_overrides(sc.get("settings"))
    settings = settings.with_overrides({
        "app": {"logs_dir": str(directory), "reports_dir": str(directory / "reports")},
        "data": {"cache_dir": str(directory / "cache")},
    })
    reset_breaker()
    news_client._google_down_until[0] = 0.0
    news_client._keyrate_cache.clear()
    db = Database(":memory:")
    repo = Repository(db)
    started = time.monotonic()
    try:
        result = _run_dialog(sc, settings, repo, reviewer)
    except Exception as exc:
        result = {"passed": False, "checks": [{"check": "execution", "ok": False,
                   "detail": f"{type(exc).__name__}: {exc}"}],
                  "latency_ms": int((time.monotonic() - started) * 1000),
                  "tokens": 0, "cost_rub": 0.0, "dialogue": [],
                  "judge": {"status": "skipped", "reason": "Ошибка выполнения"}}
    finally:
        db.close()
    trace = directory / "trace.jsonl"
    # Считаем фактические вызовы, в том числе при ошибке посреди диалога.
    events = [json.loads(line) for line in trace.read_text(encoding="utf-8").splitlines()] if trace.exists() else []
    result["tokens"] = sum(e["tokens"] for e in events)
    result["cost_rub"] = round(sum(e["cost_rub"] for e in events), 4)
    result["models"] = sorted({f'{e["payload"]["provider"]}: {e["payload"]["model"]}'
                               for e in events if e["kind"] == "llm"})
    result["trace"] = f"traces/{sc['id']}/{attempt}/trace.jsonl" if events else None
    result["checks"].append({"check": "trace_saved", "ok": bool(events),
                             "detail": result["trace"] or "Нет записи работы агента"})
    result["passed"] = result["passed"] and bool(events)
    result.update(id=sc["id"], group=sc["group"], title=sc["title"], attempt=attempt)
    return result


def summarize(results: list[dict], runs: int) -> dict:
    by_scenario: dict[str, list[dict]] = {}
    groups: dict[str, dict[str, int]] = {}
    for r in results:
        by_scenario.setdefault(r["id"], []).append(r)
    stability = []
    for sid, attempts in by_scenario.items():
        first = attempts[0]
        passed = sum(r["passed"] for r in attempts)
        g = groups.setdefault(first["group"], {"passed": 0, "total": 0})
        g["total"] += 1
        g["passed"] += int(passed == runs)
        stability.append({"id": sid, "title": first["title"], "group": first["group"],
                          "passed": passed, "total": runs, "stable": passed == runs})
    passed = sum(r["passed"] for r in results)
    stable = sum(r["stable"] for r in stability)
    lat = sorted(r["latency_ms"] for r in results)
    judges = [r["judge"] for r in results]
    review = {status: sum(j["status"] == status for j in judges) for status in ("yes", "no", "error", "skipped")}
    review["tokens"] = sum(j.get("tokens", 0) for j in judges)
    review["cost_rub"] = round(sum(j.get("cost_rub", 0) for j in judges), 4)
    return {"total": len(results), "passed": passed, "pass_rate": passed / len(results),
            "scenarios_total": len(stability), "scenarios_stable": stable,
            "stability": stability, "by_group": groups, "judge": review,
            "checks_total": sum(len(r["checks"]) for r in results),
            "checks_passed": sum(c["ok"] for r in results for c in r["checks"]),
            "avg_latency_ms": int(sum(lat) / len(lat)),
            "p95_latency_ms": lat[int(0.95 * (len(lat) - 1))],
            "tokens": sum(r["tokens"] for r in results),
            "cost_rub": round(sum(r["cost_rub"] for r in results), 4)}


def render_md(report: dict[str, Any]) -> str:
    s = report["summary"]
    j = s["judge"]
    lines = ["# Проверка качества MOEX Strategy Lab", "",
             f"Дата: {report['generated_at']}. Агент: {report['provider']} / {report['model']}.",
             f"Режим: {report['mode']}. Данные: {report['data_mode']}. Повторов: {report['runs']}.",
             f"Проверка текста: {report['judge'] or 'отключена'}.",
             f"Отчёт: {'полный' if report['complete'] else 'промежуточный'}.", "",
             f"Успешных попыток: {s['passed']} из {s['total']} ({s['pass_rate']:.1%}).",
             f"Стабильных сценариев: {s['scenarios_stable']} из {s['scenarios_total']} "
             "(прошли все повторы).",
             f"Проверок кодом: {s['checks_passed']} из {s['checks_total']}.",
             f"Проверка текста отдельно: да {j['yes']}, нет {j['no']}, ошибок {j['error']}, пропущено {j['skipped']}.",
             f"Агент: {s['tokens']} токенов, {s['cost_rub']} ₽, среднее время {s['avg_latency_ms']} мс, p95 {s['p95_latency_ms']} мс.",
             f"Судья: {j['tokens']} токенов, {j['cost_rub']} ₽ по тарифу из конфига.", "",
             "| Группа | Стабильных сценариев | Всего |", "|---|---:|---:|"]
    for group, row in s["by_group"].items():
        lines.append(f"| {group} | {row['passed']} | {row['total']} |")
    lines += ["", "| Сценарий | Пройдено повторов | Стабильный |", "|---|---:|---|"]
    for row in s["stability"]:
        lines.append(f"| {row['id']}: {row['title']} | {row['passed']}/{row['total']} | {'да' if row['stable'] else 'нет'} |")
    lines += ["", "## Все попытки", "",
              "| Сценарий | Повтор | Код | Судья | мс | Запись |", "|---|---:|---|---|---:|---|"]
    labels = {"yes": "да", "no": "нет", "error": "ошибка", "skipped": "пропуск"}
    for r in report["results"]:
        trace = f"[trace]({r['trace']})" if r["trace"] else "нет записи"
        lines.append(f"| {r['id']} | {r['attempt']} | {'да' if r['passed'] else 'нет'} | "
                     f"{labels[r['judge']['status']]} | {r['latency_ms']} | {trace} |")
    lines += ["", "## Ошибки и замечания", ""]
    failures = [f"- {r['id']} ({r['attempt']}): {c['check']}: {c['detail']}"
                for r in report["results"] for c in r["checks"] if not c["ok"]]
    failures += [f"- {r['id']} ({r['attempt']}), судья: {r['judge'].get('reason') or r['judge'].get('comment', '')}"
                 for r in report["results"] if r["judge"]["status"] in ("no", "error")]
    lines += failures or ["Нет."]
    if report["mode"] == "mock":
        lines += ["", "Модель имитируется. Этот прогон не проверяет качество ответов настоящей модели.",
                  "Токены и стоимость в отчёте рассчитаны на имитации. Реальных списаний нет."]
    if report["data_mode"] == "demo":
        lines += ["", "Котировки искусственные, не реальные данные биржи."]
    lines += ["", "Полные диалоги, проверки и результаты судьи находятся в eval_report.json."]
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--provider", help="провайдер агента из configs/providers.yaml")
    ap.add_argument("--live", action="store_true", help="настоящая модель вместо имитации")
    ap.add_argument("--data", default="demo", choices=["demo", "moex"])
    ap.add_argument("--runs", type=int, default=3, help="повторов каждого сценария")
    ap.add_argument("--judge", action=argparse.BooleanOptionalAction, default=None,
                    help="проверка текста другой моделью; по умолчанию только с --live")
    judge_mode = ap.add_mutually_exclusive_group()
    judge_mode.add_argument("--check-judge", action="store_true", help="проверить доступ к судье на двух примерах")
    judge_mode.add_argument("--calibrate-judge", action="store_true", help="сверить оценки судьи с контрольными ответами")
    ap.add_argument("--judge-cases", type=Path, default=ROOT / "evals" / "judge_cases.yaml",
                    help="файл размеченных ответов для --calibrate-judge")
    ap.add_argument("--judge-provider", help="провайдер судьи из configs/providers.yaml")
    ap.add_argument("--only", help="id сценариев через запятую")
    ap.add_argument("--out", help="новая папка для отчёта")
    args = ap.parse_args()
    if args.runs < 1:
        ap.error("--runs должен быть не меньше 1")
    if not args.live and args.judge:
        ap.error("судья доступен только с --live")
    if not args.live and args.data != "demo":
        ap.error("без --live доступны только демо-данные")
    settings = load_settings({"data": {"mode": args.data}})
    provider = (args.provider or settings.active_provider) if args.live or args.check_judge or args.calibrate_judge else "gigachat"
    os.environ["MSA_PROVIDER"] = provider
    settings.providers["active"], settings.providers["fallback"] = provider, []
    try:
        model = settings.provider_conf(provider)["model"]
        if args.check_judge or args.calibrate_judge:
            reviewer = select_reviewer(settings, args.judge_provider)
            if args.check_judge:
                return check_reviewer(reviewer)
            now = datetime.now(timezone.utc)
            out = Path(args.out).resolve() if args.out else ROOT / "evals" / "reports" / "runs" / f"judge-{now:%Y%m%d-%H%M%S-%f}"
            return calibrate_reviewer(reviewer, args.judge_cases, out)
        if args.live:
            build_client(provider, settings.provider_conf(provider))
        reviewer = select_reviewer(settings, args.judge_provider) if args.live and args.judge is not False else None
    except (LLMError, KeyError, ValueError, OSError, yaml.YAMLError) as exc:
        ap.error(str(exc))
    if not args.live:
        import httpx

        from moex_strategy_agent.llm import provider as llm_provider
        from tests.support.fake_gigachat import FakeGigaChat
        os.environ["GIGACHAT_AUTH_KEY"] = "ZmFrZTpmYWtl"
        llm_provider.TEST_TRANSPORT = httpx.MockTransport(FakeGigaChat().handler)
    LLMGateway._clients = {}
    scenarios = yaml.safe_load((ROOT / "evals" / "scenarios.yaml").read_text(encoding="utf-8"))["scenarios"]
    if args.only:
        ids = set(args.only.split(","))
        if ids - {s["id"] for s in scenarios}:
            ap.error("Неизвестный сценарий: " + ", ".join(sorted(ids - {s["id"] for s in scenarios})))
        scenarios = [s for s in scenarios if s["id"] in ids]
    now = datetime.now(timezone.utc)
    mode = "live" if args.live else "mock"
    out = Path(args.out).resolve() if args.out else ROOT / "evals" / "reports" / "runs" / f"{mode}-{now:%Y%m%d-%H%M%S-%f}"
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        ap.error("Выберите пустую папку для отчёта: " + str(out))
    results = []
    print(f"Отчёт и записи: {out}", flush=True)
    for sc in scenarios:
        for attempt in range(1, args.runs + 1):
            r = run_scenario(sc, settings, out / "traces" / sc["id"] / str(attempt), attempt, reviewer)
            results.append(r)
            mark = "OK" if r["passed"] else "FAIL"
            print(f"[{mark}] {r['id']} {attempt}/{args.runs}, {r['latency_ms']} мс, судья: {r['judge']['status']}", flush=True)
            if r["judge"]["status"] == "error":
                print(f"  Ошибка судьи: {r['judge'].get('reason', 'неизвестно')}", flush=True)
            for c in r["checks"]:
                if not c["ok"]:
                    print(f"  {c['check']}: {c['detail']}", flush=True)
            # Записываем отчёт после каждой попытки, чтобы не потерять результаты при прерывании.
            summary = summarize(results, args.runs)
            report = {"generated_at": now.isoformat(timespec="seconds"), "provider": provider,
                      "model": model, "mode": mode, "data_mode": args.data, "runs": args.runs,
                      "judge": reviewer.label if reviewer else None, "summary": summary, "results": results,
                      "complete": len(results) == len(scenarios) * args.runs}
            (out / "eval_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
            (out / "eval_report.md").write_text(render_md(report), encoding="utf-8")
    print(f"Итог: {summary['passed']}/{summary['total']}, стабильных: {summary['scenarios_stable']}/{summary['scenarios_total']}")
    return int(summary["passed"] != summary["total"] or summary["judge"]["no"] > 0 or summary["judge"]["error"] > 0)


if __name__ == "__main__":
    raise SystemExit(main())
