"""환경변수에서 설정을 읽는다. 비밀(ANTHROPIC_API_KEY·GEMINI_API_KEY)은 환경변수로만 받고 어디에도 기록하지 않는다."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from .providers import DEFAULT_MODEL, KEY_ENV

ROOT = Path(__file__).resolve().parents[2]  # 저장소 루트
AUTO_ORDER = ("claude", "gemini")  # AX_LLM=auto 일 때 키가 있는 제공자를 고르는 순서(화면의 나열 순서와 무관하게 Claude 가 먼저)
EFFORTS = ("low", "medium", "high", "xhigh", "max")


@dataclass(frozen=True)
class Settings:
    docs_dir: Path
    questions_file: Path
    results_dir: Path
    lessons_dir: Path
    cache_dir: Path | None  # LLM 응답 디스크 캐시(같은 요청을 다시 보내지 않아 비용과 시간을 아낀다). None 이면 끄기
    llm: str  # claude | gemini | fake
    model: str
    effort: str  # low | medium | high | xhigh | max (claude-opus-5-5 의 기본은 medium)
    top_k: int

    @property
    def real(self) -> bool:
        return self.llm != "fake"

    @property
    def effort_label(self) -> str | None:  # effort 는 Claude 에만 있다
        return self.effort if self.llm == "claude" else None

    @property
    def model_label(self) -> str:
        return self.model if self.real else "fake"


def _other_provider_model(model: str, mode: str) -> bool:
    """model 이 mode 가 아닌 다른 제공자의 이름 규칙(claude-, gemini- 로 시작)을 따르는가."""
    return any(model.startswith(other) for other in DEFAULT_MODEL if other != mode and other != "fake")


def _path(name: str, default: Path) -> Path:
    v = os.environ.get(name, "").strip()
    return Path(v).expanduser().resolve() if v else default


def _int(name: str, default: int) -> int:
    v = os.environ.get(name, "").strip()
    if not v:
        return default
    try:
        n = int(v)
    except ValueError:
        raise ValueError(f"{name} 은 정수여야 합니다: {v}") from None
    if n < 1:
        raise ValueError(f"{name} 은 1 이상이어야 합니다: {v}")
    return n


def load_settings() -> Settings:
    mode = (
        os.environ.get("AX_LLM", "").strip().lower() or "auto"
    )  # .env 에 'AX_LLM=' 처럼 비워 두면 기본값(다른 설정과 같다)
    if mode not in ("auto", "claude", "gemini", "fake"):
        raise ValueError(f"AX_LLM 은 auto|claude|gemini|fake 중 하나여야 합니다: {mode}")
    if mode == "auto":  # 키가 있으면 Claude, 없으면 Gemini, 둘 다 없으면 시연용 가짜 LLM(화면에 그렇게 표시된다)
        mode = next((m for m in AUTO_ORDER if os.environ.get(KEY_ENV[m])), "fake")
    elif mode in KEY_ENV and not os.environ.get(KEY_ENV[mode]):  # 키 없이 시작하면 질문마다 알 수 없는 500 오류가 난다
        raise ValueError(
            f"AX_LLM={mode} 인데 {KEY_ENV[mode]} 가 없습니다. 화면의 '모델' 버튼에서 키를 입력하거나 AX_LLM=fake 로 쓰세요."
        )
    effort = os.environ.get("AX_EFFORT", "").strip() or "medium"
    if effort not in EFFORTS:  # 틀린 값은 모든 호출이 400 으로 실패하므로 시작할 때 알린다
        raise ValueError(f"AX_EFFORT 는 {'|'.join(EFFORTS)} 중 하나여야 합니다: {effort}")
    model = os.environ.get("AX_MODEL", "").strip()
    if mode in DEFAULT_MODEL and (not model or _other_provider_model(model, mode)):
        model = DEFAULT_MODEL[mode]  # 비었거나 다른 제공자의 모델 이름이 남아 있으면 기본 모델을 쓴다(404 방지)
    cache = os.environ.get("AX_CACHE_DIR", "").strip()
    return Settings(
        docs_dir=_path("AX_DOCS_DIR", ROOT / "docs" / "regulations"),
        questions_file=_path("AX_QUESTIONS", ROOT / "eval" / "questions.json"),
        results_dir=_path("AX_RESULTS_DIR", ROOT / "eval" / "results"),
        lessons_dir=_path("AX_LESSONS_DIR", ROOT / "lessons"),
        cache_dir=None if cache.lower() == "off" else (_path("AX_CACHE_DIR", ROOT / "backend" / "data" / "llm-cache")),
        llm=mode,
        model=model,  # .env 에 'AX_MODEL=' 처럼 비워 두면 기본값
        effort=effort,
        top_k=_int("AX_TOP_K", 4),
    )
