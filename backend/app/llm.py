"""LLM 호출 계층. 실제 Claude, 무료 등급이 있는 Gemini, 시험용 가짜(fake), 디스크 캐시.

Claude 호출은 공식 SDK(anthropic)만 쓴다. 모델은 기본 claude-opus-5-5, 생각(thinking)은 모델이 알아서 하는 적응형이고
깊이는 output_config.effort 로만 조절한다(claude-opus-5-5 는 생각을 끌 수 없다). 안전 분류기가 요청을 거절(refusal)하면
서버가 다른 모델로 다시 시도하도록 fallbacks="default"(베타 헤더 server-side-fallback-2026-07-01)를 기본으로 켠다.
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

# 100만 토큰당 달러(입력, 출력). 비용 추정용이며 모르는 모델은 추정하지 않는다.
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
    """화면에 그대로 보여 줄 수 있는 한국어 메시지를 담는다. kind 로 원인을 구분한다."""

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
        import anthropic  # 가짜 LLM 만 쓸 때는 SDK 가 없어도 되도록 늦게 가져온다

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
        except a.APITimeoutError:  # APIConnectionError 의 하위 클래스이므로 먼저 잡는다
            raise LlmError("timeout", "Claude 응답이 시간 안에 오지 않았습니다. 다시 시도하세요.") from None
        except a.APIConnectionError:
            raise LlmError("connection", "Claude 서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요.") from None
        except a.APIStatusError as e:
            kind = "server" if e.status_code >= 500 else "api"
            raise LlmError(kind, f"Claude API 오류({e.status_code}): {e.message}") from None
        except a.APIError as e:  # 응답 형식 오류 등. LlmError 로 바꿔야 평가 전체가 중단되지 않는다
            raise LlmError("api", f"Claude API 오류: {e.message}") from None
        ms = int((time.perf_counter() - start) * 1000)
        usage = resp.usage
        base = dict(
            input_tokens=int(usage.input_tokens or 0),
            output_tokens=int(usage.output_tokens or 0),
            model=resp.model,
            latency_ms=ms,
        )
        if resp.stop_reason == "refusal":  # 폴백까지 모두 거절된 경우. content 를 읽지 않는다.
            return LlmResult(text="", refused=True, **base)
        if resp.stop_reason == "max_tokens":  # 답이 잘렸거나 생각에 토큰을 다 썼다. 정상 답처럼 채점·캐시하지 않는다.
            raise LlmError(
                "truncated",
                f"답변이 길이 제한({self.max_tokens} 토큰)에서 잘렸습니다. 다시 시도하거나 AX_EFFORT 를 낮춰 보세요.",
            )
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        return LlmResult(text=text, **base)


_call_stop = threading.local()  # 지금 이 스레드의 호출에 적용할 중단 신호(없으면 None)


class StoppableClient:
    """이 클라이언트를 거치는 호출에만 중단 신호를 적용한다. 평가 스레드가 쓰고, 일반 질문의 호출은 영향받지 않는다."""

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
    """Google Gemini(무료 등급 있음). 의존성을 늘리지 않으려고 표준 라이브러리(urllib)로 REST 를 직접 호출한다.

    무료 등급은 분당 요청 수 제한이 있어 429 를 받으면 안내된 시간만큼 기다렸다가 몇 번 다시 시도한다.
    """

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
        """짧게 나눠 자면서 중단 신호를 확인한다(긴 429 대기 중에도 취소가 바로 먹도록)."""
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            stop = getattr(_call_stop, "event", None)  # StoppableClient 를 거친 호출(평가 스레드)에만 있다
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
                ):  # 일일 한도·무료 등급 없음은 기다려도 풀리지 않는다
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
                ):  # 연결 단계의 시간 초과는 URLError 로 감싸져 온다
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
        if not cands:  # 프롬프트가 안전 필터에 막힌 경우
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

_SYNONYMS = {  # 가짜 질의 확장용. 구어체 -> 규정 용어(평가 질문과 겹치지 않는 예: 시험에서는 별도 사전을 쓴다)
    "월차": "연차",
    "택시비": "교통비",
    "wfh": "재택근무",
}
_SENT = re.compile(r"(?<=[.다])\s+|\n+")


class FakeClient:
    """네트워크 없이 같은 입력에 같은 출력을 주는 시험용 LLM. 근거 문장 중 질문과 가장 겹치는 문장을 그대로 돌려준다."""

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
    """실행 중에 모델·제공자를 바꿀 수 있게 감싼 클라이언트. Pipeline 은 이 객체를 계속 쓰고 안쪽만 바뀐다."""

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
    """같은 (모델, 설정, 프롬프트) 요청은 디스크에서 돌려준다. 평가를 다시 돌려도 같은 비용이 두 번 들지 않는다."""

    def __init__(self, inner: LlmClient, directory: Path):
        self.inner = inner
        self.dir = directory
        self.model = inner.model
        self._mu = threading.Lock()
        # 같은 요청이 동시에 오면 한 번만 보내도록(예: 3단계와 4단계의 같은 질의 확장). [잠금, 기다리는 호출 수]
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
            ):  # 기다리는 호출이 남아 있으면 지우지 않는다(지우면 새 호출이 다른 잠금으로 같은 요청을 또 보낸다)
                entry[1] -= 1
                if entry[1] == 0:
                    self._inflight.pop(path, None)

    def _complete_locked(self, path: Path, system: str, user: str, purpose: str) -> LlmResult:
        if path.is_file():
            try:
                return LlmResult(**{**json.loads(path.read_text(encoding="utf-8")), "cached": True})
            except (OSError, ValueError, TypeError):
                pass  # 깨진 캐시는 무시하고 다시 요청한다
        result = self.inner.complete(system=system, user=user, purpose=purpose)
        if not result.refused:  # 거절은 저장하지 않는다
            self._store(path, result)
        return result

    @staticmethod
    def _store(path: Path, result: LlmResult) -> None:
        """저장에 실패(디스크 가득 참·권한)해도 이미 비용을 낸 답은 돌려줘야 하므로 오류를 삼킨다."""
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
