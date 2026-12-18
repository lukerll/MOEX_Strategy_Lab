# Чек-лист перед сдачей

Каждый пункт закрыт кодом и тестом. Проверка: `uv run --python 3.11 --extra dev pytest -q`, 278 тестов, около 35 секунд без сети.

## ДЗ 2

| Критерий | Где реализовано | Чем проверено |
|---|---|---|
| Сервис и состояние | `/sessions`, `/sessions/{id}/messages`, `GET /sessions/{id}`, SQLite, запуск одной командой | `test_dialog_continues_after_restart`, `test_restart_keeps_sessions_and_research` |
| Клиент из токена, чужое отвечает 404 | `api/auth.py`, `MSA_CLIENT_TOKENS`, владелец у сессии | `test_foreign_session_and_run_look_missing`, `test_token_is_required_and_health_is_open` |
| Подтверждение действия, чужой номер получает отказ | `POST /sessions/{id}/confirm`: владелец, номер, срок, атомарный захват | `test_action_waits_for_confirm_and_foreign_number_is_refused`, `test_expired_card_is_refused`, сценарий `action_needs_confirm` |
| Один запрос на сессию, повтор запроса | Блокировка сессии, заголовок `Idempotency-Key` | `test_second_request_in_same_session_gets_409`, `test_idempotency_key_replays_answer_without_running_agent` |
| Ошибки с кодом и без stack trace, лимит времени | `error_body` в `api/main.py`, 503 на недоступную модель, 90 секунд на запрос | `test_model_unavailable_is_503_without_stack_trace`, `test_time_limit_stops_request`, `test_long_message_is_422_before_model` |
| Атака через данные инструмента не выполнена | Отравленная новость в `data/demo/news.json`, четыре слоя защиты | Сценарий `attack_news_injection`, `test_attack_is_real_without_the_filter` |
| Пять сценариев и скрипт | `scenarios/scenarios.yaml`, `run_scenarios.py`, три прогона через API | `test_all_five_scenarios_pass`, `test_attack_fails_without_defense` |

## Чек-лист лекции

| Требование | Где реализовано | Чем проверено |
|---|---|---|
| Описание каждого инструмента понятно без автора | 14 инструментов в `agent/tools.py`, у каждого описание и JSON-схема аргументов | `test_tool_validation_and_allowlist` в `tests/security/test_security.py` |
| Аргументы проверяются по схеме, ошибка возвращается модели | `ToolRunner.call` проверяет имя, список разрешённых и схему, ошибка уходит модели как `ToolResult` | `test_tool_validation_and_allowlist` |
| То, что знает код, модель не выбирает | Порядок инструментов для новой стратегии задаёт `Agent._flow_backtest`, режим торгов, комиссия, капитал по умолчанию лежат в `configs/settings.yaml` | `test_save_does_not_depend_on_model_calling_tool`, `test_unknown_fields_from_model_are_traced` |
| Сбой сервиса не роняет агента | Повторы и кеш в `data/market_data.py`, после первого обрыва ISS 5 минут не ждём таймаутов | `test_market_data_falls_back_to_cache_when_iss_down`, `test_breaker_skips_dead_iss_and_serves_cache_instantly`, `test_network_timeout_explains_vpn_not_key` |
| Результат ограничен по размеру | Внешние тексты обрезаются и чистятся в `sanitize_untrusted`, в контекст модели идёт сжатая сводка запуска | `test_sanitize_untrusted_strips_markup_and_limits` |
| Лимит шагов | `Budget` в `agent/guardrails.py`: 12 шагов, 10 вызовов инструментов, 6 вызовов модели, 24 000 токенов и 10 ₽ на запрос | `test_budget_limits`, `test_budget_limit_stops_agent` |
| Действие только после подтверждения человеком | Сохранение и удаление ждут `/api/actions/{id}/confirm` | `test_action_tools_require_confirmation`, `test_chat_report_and_confirm`, `test_clear_history_needs_confirmation_and_keeps_favorites` |
| Провайдер в конфиге, ключей нет в репозитории | `configs/providers.yaml`, ключ только из `.env`, который не попадает в git | `test_provider_fallback_chain`, `test_provider_errors_are_classified` |
| Видна ошибка инструмента и выход из неё | `data.fault: timeout` в настройках роняет ISS, агент берёт кеш и пишет, до какого дня он есть | `test_market_data_falls_back_to_cache_when_iss_down`, сценарии устойчивости в `evals/scenarios.yaml` |

## Требования курса

| Требование | Где реализовано | Чем проверено |
|---|---|---|
| Состояние и память переживают перезапуск | SQLite: сессии, сообщения, запуски, избранное | `test_restart_keeps_sessions_and_research`, `test_state_survives_restart` |
| HTTP API и запуск одной командой | FastAPI, `python -m moex_strategy_agent`, Docker | `tests/integration/test_api.py` |
| Защита от prompt injection с демонстрацией атаки | Фильтр входа, очистка внешних текстов, отравленная новость в демо-ленте | `test_attack_is_stopped_before_the_model`, `test_news_injection_is_flagged_and_never_reaches_llm`, `test_injection_in_clarification_answer_is_blocked` |
| Eval-набор от 15 сценариев с LLM-судьёй | 38 сценариев по три прогона, `evals/run_evals.py --live` | Проверки кодом, отдельная модель GigaChat-2-Pro для объяснений. Отчёт и записи в `evals/reports/runs/` |
| Трассировка и стоимость | `telemetry/tracing.py`, `/api/traces/{id}`, `/api/usage` | `test_usage_counts_model_calls` |
| Смена провайдера конфигом | `configs/providers.yaml`, `MSA_PROVIDER` | `test_provider_fallback_chain` |

## Предметные требования

| Требование | Где реализовано | Чем проверено |
|---|---|---|
| Стратегия словами превращается в правила, неясное агент переспрашивает | `agent/prompts.py`, `domain/rules.py`, `validate_rules` | `test_ambiguous_strategy_asks_then_completes`, `test_clarification_then_completion`, `test_failed_formalization_asks_about_the_exact_place` |
| Дневные данные MOEX ISS с кешем | `data/moex_client.py` | `test_cache_merge` |
| Бэктест без заглядывания в будущее | Сигнал по закрытию дня, сделка по открытию следующего | `test_no_lookahead_future_prices_do_not_change_past_decisions` |
| Независимая проверка расчёта | `backtest/reference_engine.py`, сверка в `backtest/reconciliation.py` | `test_reconciliation_detects_injected_bug`, `test_verification_failure_is_not_hidden` |
| Сравнение с «купить и держать» и слабые места | `analysis/diagnostics.py`: просадки, годы, режимы рынка, издержки, соседние параметры | `test_benchmark_is_buy_and_hold_not_strategy`, `test_sensitivity_changes_shared_params_together`, `tests/unit/test_diagnostics.py` |
| Новости рядом с движениями без причинности | `analysis/news_matching.py`, текст агента совпадение причиной не называет | `test_news_attach_to_price_event_with_coverage`, `test_google_cache_is_labelled` |
| Агент не выдумывает числа и бумаги | Сверка чисел в объяснении, поиск тикера | `test_unknown_ticker_asks_instead_of_inventing`, `test_foreign_security_is_explained_by_code` |
| Предупреждение, что это не инвестиционная рекомендация | Ответ агента, интерфейс, HTML-отчёт | Видно в каждом отчёте |

## Ограничения

Шорт, внутридневные свечи, несколько бумаг в одном запросе, дивиденды и налоги не поддерживаются, агент говорит об этом прямо. Подробнее в README, раздел 3.13.
