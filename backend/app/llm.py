"""LLM 호출 계층. 실제 Claude, 무료 등급이 있는 Gemini, 시험용 가짜(fake), 디스크 캐시.

- Claude: 공식 SDK. 생각 깊이는 effort 로만 조절.
- 거절(refusal) 시 서버 폴백(fallbacks="default", 베타 헤더)을 켠다.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Protocol

# 100만 토큰당 달러(입력, 출력). 비용 추정용
PRICES: dict[str, tuple[float, float]] = {
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
}


def estimate_cost(model: str, input_tokens: int, output_tokens: int) -> float | None:
    p = PRICES.get(model)
    return None if p is None else (input_tokens * p[0] + output_tokens * p[1]) / 1_000_000


@dataclass
class LlmResult:
    text: str
    input_tokens: int
    output_tokens: int
    model: str
    latency_ms: int
    refused: bool = False
    cached: bool = False


class LlmError(Exception):
    """화면에 보여 줄 한국어 메시지. kind 로 원인 구분."""

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind
        self.message = message


class LlmClient(Protocol):
    model: str

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult: ...

    def cache_id(self) -> str: ...


class ClaudeClient:
    def __init__(self, model: str, effort: str, max_tokens: int = 16000, api_key: str | None = None):
        import anthropic  # SDK 없이도 가짜 LLM 은 돌게

        self._anthropic = anthropic
        self.model = model
        self.effort = effort
        self.max_tokens = max_tokens
        self._client = anthropic.Anthropic(api_key=api_key) if api_key else anthropic.Anthropic()

    def cache_id(self) -> str:
        return f"claude|{self.model}|{self.effort}|{self.max_tokens}"

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        a = self._anthropic
        start = time.perf_counter()
        try:
            resp = self._client.beta.messages.create(
                model=self.model,
                max_tokens=self.max_tokens,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config={"effort": self.effort},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except a.AuthenticationError:
            raise LlmError(
                "auth",
                "Anthropic API 키가 올바르지 않습니다. 화면 오른쪽 위 '모델' 버튼에서 키를 다시 입력하세요.",
            ) from None
        except a.PermissionDeniedError:
            raise LlmError("permission", "이 API 키에는 이 모델을 쓸 권한이 없습니다.") from None
        except a.NotFoundError:
            raise LlmError("model", f"모델을 찾을 수 없습니다: {self.model} (AX_MODEL 을 확인하세요)") from None
        except a.BadRequestError as e:
            raise LlmError("bad_request", f"요청이 거부되었습니다: {e.message}") from None
        except a.RateLimitError as e:
            wait = e.response.headers.get("retry-after")
            when = f"{wait}초 뒤에" if wait else "잠시 뒤에"
            raise LlmError("rate_limit", f"요청이 너무 많아 제한되었습니다. {when} 다시 시도하세요.") from None
        except a.APITimeoutError:  # 하위 클래스라 먼저 잡는다
            raise LlmError("timeout", "Claude 응답이 시간 안에 오지 않았습니다. 다시 시도하세요.") from None
        except a.APIConnectionError:
            raise LlmError("connection", "Claude 서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요.") from None
        except a.APIStatusError as e:
            kind = "server" if e.status_code >= 500 else "api"
            raise LlmError(kind, f"Claude API 오류({e.status_code}): {e.message}") from None
        except a.APIError as e:  # 평가 전체가 멈추지 않게 LlmError 로
            raise LlmError("api", f"Claude API 오류: {e.message}") from None
        ms = int((time.perf_counter() - start) * 1000)
        usage = resp.usage
        base = dict(
            input_tokens=int(usage.input_tokens or 0),
            output_tokens=int(usage.output_tokens or 0),
            model=resp.model,
            latency_ms=ms,
        )
        if resp.stop_reason == "refusal":  # 폴백까지 거절됨
            return LlmResult(text="", refused=True, **base)
        if resp.stop_reason == "max_tokens":  # 잘린 답은 채점·캐시하지 않는다
            raise LlmError(
                "truncated",
                f"답변이 길이 제한({self.max_tokens} 토큰)에서 잘렸습니다. 다시 시도하거나 AX_EFFORT 를 낮춰 보세요.",
            )
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        return LlmResult(text=text, **base)


_call_stop = threading.local()  # 스레드별 중단 신호


class StoppableClient:
    """이 클라이언트를 거친 호출(평가)에만 중단 신호를 건다."""

    def __init__(self, inner: LlmClient, stop: threading.Event):
        self.inner = inner
        self.stop = stop

    @property
    def model(self) -> str:
        return self.inner.model

    def cache_id(self) -> str:
        return self.inner.cache_id()

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        _call_stop.event = self.stop
        try:
            return self.inner.complete(system=system, user=user, purpose=purpose)
        finally:
            _call_stop.event = None


class GeminiClient:
    """Google Gemini. 표준 라이브러리로 REST 호출. 429 면 기다렸다 재시도."""

    URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def __init__(
        self,
        model: str,
        api_key: str,
        max_tokens: int = 8192,
        retries: int = 5,
        timeout: float = 120.0,
    ):
        self.model = model
        self.max_tokens = max_tokens
        self.retries = retries
        self.timeout = timeout
        self._key = api_key

    def _sleep(self, seconds: float) -> None:
        """나눠 자며 중단 신호를 확인(대기 중에도 바로 취소)."""
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            stop = getattr(_call_stop, "event", None)
            if stop is not None and stop.is_set():
                raise LlmError("cancelled", "평가가 중단되었습니다.")
            time.sleep(min(0.25, left))

    def cache_id(self) -> str:
        return f"gemini|{self.model}|{self.max_tokens}"

    def _post(self, body: dict) -> dict:
        import urllib.error
        import urllib.request

        req = urllib.request.Request(
            self.URL.format(model=self.model),
            data=json.dumps(body).encode(),
            headers={"content-type": "application/json", "x-goog-api-key": self._key},
        )
        for attempt in range(self.retries + 1):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return json.loads(r.read())
            except urllib.error.HTTPError as e:
                detail = ""
                try:
                    detail = json.loads(e.read()).get("error", {}).get("message", "")
                except (OSError, ValueError, AttributeError):
                    pass
                if (
                    e.code == 429 and attempt < self.retries and not re.search(r"PerDay|limit: 0", detail)
                ):  # 기다려도 안 풀리는 한도
                    m = re.search(r"retry in ([\d.]+)s", detail)
                    self._sleep(min(float(m.group(1)) + 1 if m else 15.0 * (attempt + 1), 90.0))
                    continue
                if e.code == 429:
                    raise LlmError(
                        "rate_limit",
                        "Gemini 무료 한도(분당/일일 요청 수)에 걸렸습니다. 잠시 뒤 다시 시도하세요(캐시된 요청은 다시 보내지 않습니다).",
                    ) from None
                if e.code == 401 or (e.code in (400, 403) and ("API key" in detail or "API_KEY" in detail)):
                    raise LlmError(
                        "auth",
                        "Gemini API 키가 올바르지 않거나 권한이 없습니다. 화면 오른쪽 위 '모델' 버튼에서 키를 다시 입력하거나 '가짜 LLM'으로 바꿔 보세요.",
                    ) from None
                if e.code == 404:
                    raise LlmError("model", f"모델을 찾을 수 없습니다: {self.model} (AX_MODEL 을 확인하세요)") from None
                if e.code == 403:
                    raise LlmError("permission", f"이 키로는 요청할 수 없습니다: {detail}") from None
                if e.code == 400:
                    raise LlmError("bad_request", f"요청이 거부되었습니다: {detail}") from None
                kind = "server" if e.code >= 500 else "api"
                if kind == "server" and attempt < self.retries:
                    self._sleep(2.0 * (attempt + 1))
                    continue
                raise LlmError(kind, f"Gemini API 오류({e.code}): {detail}") from None
            except TimeoutError:
                raise LlmError("timeout", "Gemini 응답이 시간 안에 오지 않았습니다. 다시 시도하세요.") from None
            except (urllib.error.URLError, OSError) as e:
                if isinstance(
                    getattr(e, "reason", None), TimeoutError
                ):  # 연결 시간 초과
                    raise LlmError("timeout", "Gemini 응답이 시간 안에 오지 않았습니다. 다시 시도하세요.") from None
                raise LlmError("connection", "Gemini 서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요.") from None
            except ValueError:
                raise LlmError("api", "Gemini 응답을 해석하지 못했습니다.") from None
        raise LlmError("api", "Gemini 호출에 실패했습니다.")  # 도달하지 않는다

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"maxOutputTokens": self.max_tokens},
        }
        start = time.perf_counter()
        data = self._post(body)
        ms = int((time.perf_counter() - start) * 1000)
        usage = data.get("usageMetadata") or {}
        base = dict(
            input_tokens=int(usage.get("promptTokenCount") or 0),
            output_tokens=int((usage.get("candidatesTokenCount") or 0) + (usage.get("thoughtsTokenCount") or 0)),
            model=data.get("modelVersion") or self.model,
            latency_ms=ms,
        )
        cands = data.get("candidates") or []
        if not cands:  # 안전 필터에 막힘
            if (data.get("promptFeedback") or {}).get("blockReason"):
                return LlmResult(text="", refused=True, **base)
            raise LlmError("api", "Gemini 가 빈 응답을 돌려줬습니다.")
        c = cands[0]
        reason = c.get("finishReason", "")
        if reason in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"):
            return LlmResult(text="", refused=True, **base)
        if reason == "MAX_TOKENS":
            raise LlmError("truncated", f"답변이 길이 제한({self.max_tokens} 토큰)에서 잘렸습니다. 다시 시도하세요.")
        text = "".join(
            p.get("text", "") for p in (c.get("content") or {}).get("parts", []) if not p.get("thought")
        ).strip()
        return LlmResult(text=text, **base)


# ---------------------------------------------------------------- 시험용 가짜 LLM

_SYNONYMS = {  # 가짜 질의 확장용(평가 질문과 겹치지 않게)
    "월차": "연차",
    "택시비": "교통비",
    "wfh": "재택근무",
}
_SENT = re.compile(r"(?<=[.다])\s+|\n+")


class FakeClient:
    """시험용 LLM. 질문과 가장 겹치는 근거 문장을 돌려준다."""

    model = "fake"

    def __init__(self, synonyms: dict[str, str] | None = None):
        self.synonyms = _SYNONYMS if synonyms is None else synonyms

    def cache_id(self) -> str:
        return "fake"

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        from .bm25 import tokenize

        if purpose == "expand":
            words = [v for k, v in self.synonyms.items() if k in user.lower()]
            text = "\n".join(([" ".join(words)] if words else []) + [user])
        else:
            text = self._answer(system, user, tokenize)
        return LlmResult(
            text=text,
            input_tokens=len(system + user) // 2,
            output_tokens=max(1, len(text) // 2),
            model="fake",
            latency_ms=3,
        )

    @staticmethod
    def _answer(system: str, user: str, tokenize) -> str:
        strict = "규정집에서 확인되지 않습니다" in system
        question = user.rsplit("질문:", 1)[-1].strip()
        head = user.split("\n\n질문:", 1)[0]
        blocks = (
            re.split(r"\n(?=\[\d+\] )", head.replace("참고 문서:\n", "", 1)) if head.startswith("참고 문서:") else []
        )
        contexts = [(int(m.group(1)), m.group(2)) for b in blocks if (m := re.match(r"\[(\d+)\] (.*)", b, re.S))]
        if not contexts:  # 0단계(문서 없음): 에둘러 말한다
            return "일반적으로 회사마다 규정이 다르므로 인사팀에 확인해 보세요."
        q_tokens = set(tokenize(question))
        best_score, best_sentence, best_n = 0, "", 0
        for n, text in contexts:
            for sentence in _SENT.split(text):
                sentence = sentence.strip().lstrip("-").strip()
                if not sentence or sentence.startswith("「"):
                    continue
                score = len(q_tokens & set(tokenize(sentence)))
                if score > best_score:
                    best_score, best_sentence, best_n = score, sentence, n
        if strict and best_score < 3:
            return "규정집에서 확인되지 않습니다."
        return best_sentence + (f" [{best_n}]" if strict else "") if best_sentence else "규정집에서 확인되지 않습니다."


class SwitchableClient:
    """실행 중 모델을 바꿀 수 있게 안쪽만 갈아 끼우는 래퍼."""

    def __init__(self, inner: LlmClient):
        self.inner = inner

    @property
    def model(self) -> str:
        return self.inner.model

    def cache_id(self) -> str:
        return self.inner.cache_id()

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        return self.inner.complete(system=system, user=user, purpose=purpose)


# ---------------------------------------------------------------- 디스크 캐시


class CachedClient:
    """같은 요청은 디스크 캐시에서 돌려준다(재과금 방지)."""

    def __init__(self, inner: LlmClient, directory: Path):
        self.inner = inner
        self.dir = directory
        self.model = inner.model
        self._mu = threading.Lock()
        # 같은 요청이 동시에 와도 한 번만 보낸다. [잠금, 대기 수]
        self._inflight: dict[Path, list] = {}

    def cache_id(self) -> str:
        return self.inner.cache_id()

    def _path(self, system: str, user: str, purpose: str) -> Path:
        key = hashlib.sha256(
            json.dumps([self.inner.cache_id(), purpose, system, user], ensure_ascii=False).encode()
        ).hexdigest()
        return self.dir / key[:2] / f"{key}.json"

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        path = self._path(system, user, purpose)
        with self._mu:
            entry = self._inflight.setdefault(path, [threading.Lock(), 0])
            entry[1] += 1
        try:
            with entry[0]:
                return self._complete_locked(path, system, user, purpose)
        finally:
            with (
                self._mu
            ):  # 대기 중인 호출이 있으면 남긴다
                entry[1] -= 1
                if entry[1] == 0:
                    self._inflight.pop(path, None)

    def _complete_locked(self, path: Path, system: str, user: str, purpose: str) -> LlmResult:
        if path.is_file():
            try:
                return LlmResult(**{**json.loads(path.read_text(encoding="utf-8")), "cached": True})
            except (OSError, ValueError, TypeError):
                pass  # 깨진 캐시는 무시
        result = self.inner.complete(system=system, user=user, purpose=purpose)
        if not result.refused:  # 거절은 저장하지 않는다
            self._store(path, result)
        return result

    @staticmethod
    def _store(path: Path, result: LlmResult) -> None:
        """저장에 실패해도 답은 돌려준다."""
        tmp = None
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({k: v for k, v in asdict(result).items() if k != "cached"}, f, ensure_ascii=False)
            os.replace(tmp, path)
        except OSError:
            if tmp:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
