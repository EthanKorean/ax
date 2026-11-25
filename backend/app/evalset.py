"""평가 질문 세트 읽기와 검증. 문서에 정답 문구가 정말 있는지 검사해 질문을 잘못 만드는 실수를 막는다."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from .corpus import Document
from .scoring import covers, has_trap


@dataclass(frozen=True)
class EvalQuestion:
    id: str
    category: str
    question: str
    answerable: bool
    must: list[list[str]] = field(default_factory=list)
    traps: list[str] = field(default_factory=list)
    gold_docs: list[str] = field(default_factory=list)
    computed: bool = False  # 정답이 문서에 그대로 있지 않고 계산해야 나오는 질문
    derivation: str = ""  # 계산 과정(사람이 읽는 설명)
    note: str = ""


def load_questions(path: Path) -> list[EvalQuestion]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    return [
        EvalQuestion(
            id=r["id"],
            category=r["category"],
            question=r["question"],
            answerable=r["answerable"],
            must=r.get("must", []),
            traps=r.get("traps", []),
            gold_docs=r.get("gold_docs", []),
            computed=r.get("computed", False),
            derivation=r.get("derivation", ""),
            note=r.get("note", ""),
        )
        for r in raw
    ]


def validate(questions: list[EvalQuestion], docs: list[Document]) -> list[str]:
    """문제가 있으면 사람이 읽을 수 있는 메시지 목록을 돌려준다(없으면 빈 목록)."""
    errors: list[str] = []
    by_id = {d.id: d for d in docs}
    seen: set[str] = set()
    for q in questions:
        if q.id in seen:
            errors.append(f"{q.id}: id 가 중복됩니다")
        seen.add(q.id)
        if q.answerable:
            if not q.must:
                errors.append(f"{q.id}: 정답이 있는 질문인데 must 가 비어 있습니다")
            missing = [g for g in q.gold_docs if g not in by_id]
            if missing:
                errors.append(f"{q.id}: 없는 근거 문서 {missing}")
            gold_text = "\n".join(by_id[g].text for g in q.gold_docs if g in by_id)
            if q.computed and not q.derivation:
                errors.append(f"{q.id}: 계산 질문인데 derivation(계산 과정)이 없습니다")
            if q.must and not q.computed and not covers(gold_text, q.must):
                errors.append(f"{q.id}: 근거 문서({q.gold_docs})에 정답 문구 {q.must} 가 다 있지 않습니다")
            if any(by_id[g].is_active is False for g in q.gold_docs if g in by_id):
                errors.append(f"{q.id}: 폐기된 문서를 근거로 지정했습니다")
        else:
            if q.must or q.gold_docs:
                errors.append(f"{q.id}: 규정에 없는 질문인데 must/gold_docs 가 있습니다")
    return errors
