"""Правки для ДЗ 2. Диалог через сессии: четыре endpoint, которых хватает клиенту, и ничего лишнего.

POST /sessions                  завести диалог
POST /sessions/{id}/messages    сообщение агенту: ответ, карточка подтверждения или ошибка
POST /sessions/{id}/confirm     решение человека по карточке
GET  /sessions/{id}             состояние диалога: статус, история, ожидающее действие

Клиента сервис берёт из токена. Чужая сессия отвечает 404, как будто её нет. Endpoint
«вызвать инструмент» или «сделать шаг» нет: циклом агента клиент не управляет.
"""
from __future__ import annotations

from typing import Any, Callable, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from ..auth import current_client, owned_session
from ..deps import Services, services

router = APIRouter(prefix="/sessions", tags=["Диалог через сессии"])

# коды ошибок агента, при которых сервис отвечает не 200
HTTP_BY_CODE = {"model_unavailable": 503, "timeout": 503, "internal": 500}


class Msg(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000, examples=["Сбербанк за 2024 год, SMA 20/50"],
                      description="Стратегия или вопрос. Длиннее 2000 символов: 422 до вызова модели")
    initial_cash: float | None = Field(None, ge=1000, le=1_000_000_000, description="Капитал, если не назван в тексте")
    style: Literal["full", "short"] = Field("full", description="Длина объяснения")


class Decision(BaseModel):
    action_id: str = Field(..., pattern=r"^a_[0-9a-f]{8}$", examples=["a_1f2e3d4c"],
                           description="Номер действия из карточки")
    decision: Literal["approve", "reject"] = Field(..., description="approve выполняет действие, reject отменяет")


def _idempotent(svc: Services, client: str, key: str | None, endpoint: str,
                run: Callable[[], tuple[int, dict[str, Any]]]) -> JSONResponse:
    """Повтор запроса с тем же Idempotency-Key отдаёт сохранённый ответ и агента не запускает."""
    if key:
        hit = svc.repo.idem_get(client, key)
        if hit:
            if hit["endpoint"] != endpoint:
                raise HTTPException(409, "этот Idempotency-Key уже использован для другого запроса")
            return JSONResponse(hit["body"], status_code=hit["status_code"], headers={"Idempotency-Replayed": "true"})
    status, body = run()
    if key and status < 500:
        svc.repo.idem_put(client, key, endpoint, status, body)
    return JSONResponse(body, status_code=status)


@router.post("", status_code=201, summary="Начать диалог",
             description="Заводит диалог на клиента из токена и возвращает `session_id`.")
def create_session(svc: Services = Depends(services), client: str = Depends(current_client)) -> dict:
    return {"session_id": svc.repo.ensure_session(None, client)}


@router.post("/{session_id}/messages", summary="Сообщение в диалог",
             description="Запускает агента. Ответ одного из трёх видов по полю `status`: `answer`, "
                         "`needs_confirmation` с карточкой в поле `action` или `error` с кодом. Модель недоступна "
                         "или не уложилась во время: 503. Второй запрос в тот же диалог, пока идёт первый: 409. "
                         "Повтор с тем же заголовком `Idempotency-Key` возвращает сохранённый ответ.")
def send_message(session_id: str, body: Msg, request: Request, svc: Services = Depends(services),
                 client: str = Depends(current_client),
                 idempotency_key: str | None = Header(None, max_length=100)) -> JSONResponse:
    sid = owned_session(svc.repo, session_id, client, create=False)

    def run() -> tuple[int, dict[str, Any]]:
        with request.app.state.locks.hold(sid):
            reply = svc.agent.handle(sid, body.text, default_cash=body.initial_cash, style=body.style).to_dict()
        code = reply.get("code")
        if code in HTTP_BY_CODE:
            return HTTP_BY_CODE[code], {"status": "error", "code": code, "message": reply["text"],
                                        "request_id": reply["request_id"], "session_id": sid}
        return 200, reply

    return _idempotent(svc, client, idempotency_key, f"messages:{sid}", run)


@router.post("/{session_id}/confirm", summary="Решение по карточке",
             description="Выполняет или отменяет действие из карточки. Сервис сверяет владельца диалога (чужой: 404), "
                         "номер действия с ожидающим в этом диалоге и срок карточки (не совпало или истекло: 409). "
                         "Повторный confirm того же действия его не выполнит.")
def confirm(session_id: str, body: Decision, request: Request, svc: Services = Depends(services),
            client: str = Depends(current_client),
            idempotency_key: str | None = Header(None, max_length=100)) -> JSONResponse:
    sid = owned_session(svc.repo, session_id, client, create=False)

    def run() -> tuple[int, dict[str, Any]]:
        with request.app.state.locks.hold(sid):
            p = svc.repo.get_pending(body.action_id)
            if p is None or p["session_id"] != sid:
                raise HTTPException(409, "карточка устарела: такого действия в этом диалоге нет")
            out = svc.agent.confirm(body.action_id, approve=body.decision == "approve")
        if out.get("code") in ("stale", "expired"):
            raise HTTPException(409, out["text"])
        return 200, {"status": "answer", "ok": out["ok"], "text": out["text"], "decision": body.decision,
                     "action_id": body.action_id, "request_id": out.get("trace_id"), "session_id": sid}

    return _idempotent(svc, client, idempotency_key, f"confirm:{sid}:{body.action_id}", run)


@router.get("/{session_id}", summary="Состояние диалога",
            description="Статус (`idle`, `busy` или `needs_confirmation`), история реплик, ожидающее действие "
                        "и черновик стратегии, если уточнение не закончено.")
def get_session(session_id: str, request: Request, svc: Services = Depends(services),
                client: str = Depends(current_client)) -> dict:
    sid = owned_session(svc.repo, session_id, client, create=False)
    info = svc.repo.session_info(sid)
    pending = svc.repo.open_pending(sid)
    state = svc.repo.get_state(sid)
    status = "busy" if request.app.state.locks.busy(sid) else "needs_confirmation" if pending else "idle"
    return {"session_id": sid, "status": status, "pending": pending[-1] if pending else None,
            "history": [{"role": m["role"], "text": m["content"], "created_at": m["created_at"],
                         "request_id": (m.get("meta") or {}).get("trace_id")} for m in svc.repo.messages(sid)],
            "draft": state.get("draft"), "last_run_id": state.get("last_run_id"),
            "created_at": info["created_at"], "updated_at": info["updated_at"]}
