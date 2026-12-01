"""Правки для ДЗ 2. Кто прислал запрос. Клиента сервис узнаёт по токену, а не по полю в теле запроса.

Токены лежат в .env: MSA_CLIENT_TOKENS=токен1:alice,токен2:bob. Без них сервис работает
в локальном режиме с одним клиентом local, как раньше. Старый общий ключ MSA_API_KEY
по-прежнему принимается в заголовке X-API-Key и соответствует клиенту default.

Веб-интерфейс ходит от имени клиента app.ui_client. Его токен он получает cookie
через POST /ui/session, и только с этого же компьютера: с другого адреса токен не выдаётся.
"""
from __future__ import annotations

import hmac
import threading
from contextlib import contextmanager
from typing import Iterator

from fastapi import HTTPException, Request

from ..config import Settings
from ..persistence.repository import Repository

LOCAL = "local"
COOKIE = "msa_token"
LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}


def parse_tokens(raw: str | None) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in (raw or "").split(","):
        token, _, client = part.strip().partition(":")
        if token and client:
            out[token.strip()] = client.strip()
    return out


class Auth:
    def __init__(self, settings: Settings):
        self.tokens = parse_tokens(settings.get("app.client_tokens"))
        api_key = settings.get("app.api_key") or ""
        if api_key and api_key not in self.tokens:
            self.tokens[api_key] = "default"
        self.enabled = bool(self.tokens)
        self.ui_client = settings.get("app.ui_client") or "ui"
        self.ui_token = next((t for t, c in self.tokens.items() if c == self.ui_client), None)

    def _lookup(self, token: str | None) -> str | None:
        if not token:
            return None
        for known, client in self.tokens.items():
            if hmac.compare_digest(known, token):
                return client
        return None

    def client_of(self, request: Request) -> str | None:
        """Клиент запроса или None, если токена нет или он неверный."""
        if not self.enabled:
            return LOCAL
        header = request.headers.get("Authorization", "")
        token = header[7:].strip() if header.lower().startswith("bearer ") else None
        token = token or request.headers.get("X-API-Key") or request.cookies.get(COOKIE)
        return self._lookup(token)


def current_client(request: Request) -> str:
    """Зависимость FastAPI: клиент, которого middleware уже узнал по токену."""
    client = getattr(request.state, "client_id", None)
    if client is None:
        raise HTTPException(401, "нужен заголовок Authorization: Bearer <токен>")
    return client


def client_scope(request: Request) -> str | None:
    """Зависимость: клиент для фильтра списков и запусков, None без токенов (всё общее)."""
    return current_client(request) if request.app.state.auth.enabled else None


def owned_session(repo: Repository, session_id: str | None, client: str, *, create: bool) -> str:
    """Сессия этого клиента. Чужая или несуществующая отвечает 404, как будто её нет.

    create=True: новый session_id заводится на этого клиента (так работает /api/chat,
    где номер сессии придумывает интерфейс). На /sessions/{id}/messages сессию заводит
    только POST /sessions.
    """
    info = repo.session_info(session_id) if session_id else None
    if info is None:
        if not create:
            raise HTTPException(404, "диалог не найден")
        return repo.ensure_session(session_id, client)
    owner = info["client_id"]
    if owner is None and client == LOCAL:
        return info["id"]                      # диалоги, начатые до появления токенов
    if owner != client:
        raise HTTPException(404, "диалог не найден")
    return info["id"]


def visible_client(auth: Auth, client: str) -> str | None:
    """Фильтр для списков: при включённых токенах только своё, без токенов всё общее."""
    return client if auth.enabled else None


class SessionLocks:
    """Один запрос на сессию. Второй одновременный получает 409, а не портит состояние."""

    def __init__(self) -> None:
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def _get(self, sid: str) -> threading.Lock:
        with self._guard:
            return self._locks.setdefault(sid, threading.Lock())

    def try_acquire(self, sid: str) -> bool:
        return self._get(sid).acquire(blocking=False)

    def release(self, sid: str) -> None:
        lock = self._get(sid)
        if lock.locked():
            lock.release()

    def busy(self, sid: str) -> bool:
        return self._get(sid).locked()

    @contextmanager
    def hold(self, sid: str) -> Iterator[None]:
        if not self.try_acquire(sid):
            raise HTTPException(409, "в этом диалоге уже идёт запрос, подождите ответа")
        try:
            yield
        finally:
            self.release(sid)
