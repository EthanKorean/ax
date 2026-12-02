"""시나리오 체험용 데이터. 이야기(장면)를 평가 질문과 연결해, 장면마다 단계별 답을 자동으로 정답·오답 판정한다."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from .evalset import EvalQuestion
from .pipeline import STAGE_BY_ID


@dataclass(frozen=True)
class Scene:
    id: str
    qid: str  # 연결된 평가 질문(정답 문구·함정 문구로 판정한다)
    title: str
    situation: str  # 이야기 속 상황
    stages: list[int]  # 비교해서 보여 줄 단계
    stuck: str  # 앞 단계에서 막힌 것
    changed: list[str]  # 이번 단계에서 바꾼 것
    expected: str  # 사람이 읽는 정답 설명
    watch: str  # 이 장면에서 무엇을 볼지


@dataclass(frozen=True)
class Scenario:
    id: str
    title: str
    intro: list[str]  # 소개를 짧은 항목으로
    scenes: list[Scene]


def load_scenarios(path: Path) -> list[Scenario]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    return [
        Scenario(id=s["id"], title=s["title"], intro=s["intro"], scenes=[Scene(**c) for c in s["scenes"]]) for s in raw
    ]


def validate_scenarios(scenarios: list[Scenario], questions: list[EvalQuestion]) -> list[str]:
    """장면이 없는 질문이나 없는 단계를 가리키면 알려 준다(질문을 고치다 장면이 깨지는 것을 막는다)."""
    known = {q.id for q in questions}
    problems: list[str] = []
    seen: set[str] = set()
    for s in scenarios:
        if not isinstance(s.intro, list) or not all(isinstance(t, str) for t in s.intro):
            problems.append(f"{s.id}: intro 는 문자열 목록이어야 합니다")
        for c in s.scenes:
            where = f"{s.id}/{c.id}"
            if where in seen:
                problems.append(f"{where}: 장면 id 가 겹칩니다")
            seen.add(where)
            if c.qid not in known:
                problems.append(f"{where}: 평가 질문 {c.qid} 가 없습니다")
            if not c.stages or len(set(c.stages)) != len(c.stages) or any(i not in STAGE_BY_ID for i in c.stages):
                problems.append(f"{where}: stages 는 0~4 사이의 중복 없는 번호여야 합니다")
    return problems
