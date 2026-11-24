"""LLM 호출 계층. 실제 Claude, 시험용 가짜(fake), 디스크 캐시 세 가지.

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
            raise LlmError("auth", "Anthropic API 키가 올바르지 않습니다. scripts/vault.sh set ANTHROPIC_API_KEY 로 다시 보관하세요.") from None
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
            raise LlmError("truncated", f"답변이 길이 제한({self.max_tokens} 토큰)에서 잘렸습니다. 다시 시도하거나 AX_EFFORT 를 낮춰 보세요.")
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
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
        return LlmResult(text=text, input_tokens=len(system + user) // 2, output_tokens=max(1, len(text) // 2), model="fake", latency_ms=3)

    @staticmethod
    def _answer(system: str, user: str, tokenize) -> str:
        strict = "규정집에서 확인되지 않습니다" in system
        question = user.rsplit("질문:", 1)[-1].strip()
        head = user.split("\n\n질문:", 1)[0]
        blocks = re.split(r"\n(?=\[\d+\] )", head.replace("참고 문서:\n", "", 1)) if head.startswith("참고 문서:") else []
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


# ---------------------------------------------------------------- 디스크 캐시

class CachedClient:
    """같은 (모델, 설정, 프롬프트) 요청은 디스크에서 돌려준다. 평가를 다시 돌려도 같은 비용이 두 번 들지 않는다."""

    def __init__(self, inner: LlmClient, directory: Path):
        self.inner = inner
        self.dir = directory
        self.model = inner.model
        self._mu = threading.Lock()
        self._inflight: dict[Path, threading.Lock] = {}  # 같은 요청이 동시에 오면 한 번만 보내도록(예: 3단계와 4단계의 같은 질의 확장)

    def cache_id(self) -> str:
        return self.inner.cache_id()

    def _path(self, system: str, user: str, purpose: str) -> Path:
        key = hashlib.sha256(json.dumps([self.inner.cache_id(), purpose, system, user], ensure_ascii=False).encode()).hexdigest()
        return self.dir / key[:2] / f"{key}.json"

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        path = self._path(system, user, purpose)
        with self._mu:
            lock = self._inflight.setdefault(path, threading.Lock())
        try:
            with lock:
                return self._complete_locked(path, system, user, purpose)
        finally:
            with self._mu:  # 기다리던 호출은 이미 lock 을 쥐고 있고 결과는 캐시에서 읽으므로 지워도 한 번만 보내는 성질은 유지된다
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
