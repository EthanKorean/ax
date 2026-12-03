"""환경변수에서 설정을 읽는다. 키는 환경변수로만 받고 기록하지 않는다."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from .providers import DEFAULT_MODEL, KEY_ENV

ROOT = Path(__file__).resolve().parents[2]  # 저장소 루트
# AX_LLM=auto 일 때 고르는 순서
AUTO_ORDER = ("claude", "gemini")
EFFORTS = ("low", "medium", "high", "xhigh", "max")


@dataclass(frozen=True)
class Settings:
    docs_dir: Path
    questions_file: Path
    results_dir: Path
    lessons_dir: Path
    cache_dir: Path | None  # 응답 디스크 캐시. None 이면 끔
    llm: str  # claude | gemini | fake
    model: str
    effort: str  # low | medium | high | xhigh | max
    top_k: int

    @property
    def real(self) -> bool:
        return self.llm != "fake"

    @property
    def effort_label(self) -> str | None:  # Claude 전용
        return self.effort if self.llm == "claude" else None

    @property
    def model_label(self) -> str:
        return self.model if self.real else "fake"


def _other_provider_model(model: str, mode: str) -> bool:
    """model 이 다른 제공자의 이름인가."""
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
    )  # 비워 두면 기본값
    if mode not in ("auto", "claude", "gemini", "fake"):
        raise ValueError(f"AX_LLM 은 auto|claude|gemini|fake 중 하나여야 합니다: {mode}")
    if mode == "auto":  # Claude → Gemini → 가짜
        mode = next((m for m in AUTO_ORDER if os.environ.get(KEY_ENV[m])), "fake")
    elif mode in KEY_ENV and not os.environ.get(KEY_ENV[mode]):  # 키 없으면 500 오류가 나므로
        raise ValueError(
            f"AX_LLM={mode} 인데 {KEY_ENV[mode]} 가 없습니다. 화면의 '모델' 버튼에서 키를 입력하거나 AX_LLM=fake 로 쓰세요."
        )
    effort = os.environ.get("AX_EFFORT", "").strip() or "medium"
    if effort not in EFFORTS:  # 틀리면 모든 호출이 400
        raise ValueError(f"AX_EFFORT 는 {'|'.join(EFFORTS)} 중 하나여야 합니다: {effort}")
    model = os.environ.get("AX_MODEL", "").strip()
    if mode in DEFAULT_MODEL and (not model or _other_provider_model(model, mode)):
        model = DEFAULT_MODEL[mode]  # 404 방지
    cache = os.environ.get("AX_CACHE_DIR", "").strip()
    return Settings(
        docs_dir=_path("AX_DOCS_DIR", ROOT / "docs" / "regulations"),
        questions_file=_path("AX_QUESTIONS", ROOT / "eval" / "questions.json"),
        results_dir=_path("AX_RESULTS_DIR", ROOT / "eval" / "results"),
        lessons_dir=_path("AX_LESSONS_DIR", ROOT / "lessons"),
        cache_dir=None if cache.lower() == "off" else (_path("AX_CACHE_DIR", ROOT / "backend" / "data" / "llm-cache")),
        llm=mode,
        model=model,
        effort=effort,
        top_k=_int("AX_TOP_K", 4),
    )
