"""Слабые места стратегии: просадки, годы, режимы рынка и выводы считаются кодом, а не моделью."""
import pandas as pd

from moex_strategy_agent.analysis.diagnostics import (
    drawdown_episodes,
    findings,
    market_regimes,
    yearly_returns,
)


def test_drawdowns_are_found_deepest_first_with_recovery():
    idx = pd.date_range("2024-01-01", periods=8, freq="D")
    equity = pd.Series([100, 110, 99, 88, 110, 120, 108, 120], index=idx, dtype=float)
    eps = drawdown_episodes(equity)
    assert [e["depth_pct"] for e in eps] == [-20.0, -10.0]        # 88 от пика 110, затем 108 от пика 120
    assert eps[0]["start"] == "2024-01-03" and eps[0]["trough"] == "2024-01-04"
    assert eps[0]["recovery"] == "2024-01-05"


def test_unrecovered_drawdown_has_no_recovery_date():
    idx = pd.date_range("2024-01-01", periods=4, freq="D")
    eps = drawdown_episodes(pd.Series([100, 120, 90, 100], index=idx, dtype=float))
    assert eps[0]["depth_pct"] == -25.0 and eps[0]["recovery"] is None


def test_yearly_returns_compare_strategy_with_buy_and_hold():
    idx = pd.to_datetime(["2023-12-28", "2023-12-29", "2024-01-02", "2024-01-03"])
    equity = pd.Series([100, 110, 121, 99], index=idx, dtype=float)
    bench = pd.Series([100, 100, 105, 115.5], index=idx, dtype=float)
    rows = {r["year"]: r for r in yearly_returns(equity, bench)}
    assert rows[2023] == {"year": 2023, "strategy_pct": 10.0, "buy_hold_pct": 0.0}
    # год считается от последнего дня прошлого года, а не от первого дня текущего
    assert rows[2024] == {"year": 2024, "strategy_pct": -10.0, "buy_hold_pct": 15.5}


def test_market_regimes_split_result_by_rise_and_sideways():
    idx = pd.date_range("2023-01-02", periods=200, freq="B")
    close = pd.Series([100.0] * 60 + [100.0 + i for i in range(1, 61)] + [160.0] * 80, index=idx)
    equity = pd.Series(100.0, index=idx)
    equity.iloc[100:] *= 1.01                                     # +1% в день роста рынка
    equity.iloc[190:] *= 0.98                                     # −2% в день боковика
    regimes = {r["regime"]: r for r in market_regimes(close, equity)}
    assert set(regimes) == {"рост", "боковик"}
    assert regimes["рост"]["days"] + regimes["боковик"]["days"] == 200
    assert 95 <= regimes["рост"]["days"] <= 105                    # рост ±8% за 60 дней, граница порога плавает на день
    assert regimes["рост"]["strategy_pct"] == 1.0 and regimes["боковик"]["strategy_pct"] == -2.0


def test_findings_name_lag_drawdown_regime_and_overfitting():
    d = {
        "regimes": [{"regime": "боковик", "days": 120, "strategy_pct": -7.5}, {"regime": "рост", "days": 80, "strategy_pct": 12.0}],
        "false_signals": {"losing_trades": 4, "closed_trades": 6, "quick_losses": 3, "quick_loss_share_pct": 50.0},
        "costs": {"return_without_costs_pct": 22.0, "cost_impact_pp": 2.0},
        "drawdowns": [{"depth_pct": -15.0, "start": "2024-03-01", "trough": "2024-04-01", "recovery": None, "days": 90}],
        "yearly": [{"year": 2023, "strategy_pct": 20.0, "buy_hold_pct": 5.0}, {"year": 2024, "strategy_pct": -3.0, "buy_hold_pct": 12.0}],
        "sensitivity": [{"return_pct": r, "is_current": False} for r in (15, 12, 4, 2, 1, 0)] + [{"return_pct": 20, "is_current": True}],
        "buy_hold_return_pct": 10.0,
    }
    text = " ".join(findings(d, total_return_pct=20.0))
    assert "«боковик»" in text and "7,50%" in text                 # худший режим, русская запятая
    assert "3 из 6 сделок" in text                                 # ложные сигналы
    assert "Издержки съели 2,00 п.п." in text
    assert "15,00%" in text and "не восстановился" in text
    assert "в 2024 году" in text                                   # отставание от держания, а не лучший год
    assert "неустойчив" in text and "2 из 6" in text               # держание обгоняют только 2 соседа из 6
