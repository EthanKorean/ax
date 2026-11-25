"""사람이 읽지 않고도 답을 채점하는 규칙. 정답 문구(must), 함정 문구(traps), '규정에 없음' 판정.

한계: 문구 일치는 의미를 이해하지 못한다(부정문, 돌려 말하기). 그래서 같은 규칙으로 모든 단계를 재고,
의심스러운 경우를 화면에서 질문별로 직접 확인할 수 있게 답변 원문을 남긴다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


def norm(s: str) -> str:
    """공백을 모두 없애고 소문자로 맞춘다('주 2회' == '주2회')."""
    return re.sub(r"\s+", "", s).lower()


def match_alt(norm_text: str, alt: str) -> bool:
    """정규화된 글에 문구가 들어 있는가. 숫자로 시작하는 문구는 더 큰 숫자의 일부가 아니어야 한다(5만 != 15만, 5일 != 1.5일).

    공백을 모두 없앤 글이라 '입니다. 5일'이 '입니다.5일'이 된다. 앞의 '.'/',' 는 숫자 바로 뒤일 때만(소수점·천 단위 쉼표) 막는다."""
    a = norm(alt)
    if not a:
        return False
    if a[0].isdigit():
        return re.search(r"(?<!\d)(?<!\d[.,])" + re.escape(a), norm_text) is not None
    return a in norm_text


def covers(text: str, must: list[list[str]]) -> bool:
    """must 의 모든 묶음에서, 묶음 안의 표현 중 하나 이상이 글에 있는가."""
    t = norm(text)
    return bool(must) and all(any(match_alt(t, alt) for alt in group) for group in must)


def has_trap(text: str, traps: list[str]) -> bool:
    t = norm(text)
    return any(match_alt(t, x) for x in traps)


# 답변이 '모른다/규정에 없다/확인해 보라'고 말하는가. 4단계는 정해진 문장을 쓰고, 0단계는 에둘러 말하는 경우가 많다.
_ABSTAIN = [
    "규정집에서확인되지",
    "확인되지않",
    "확인할수없",
    "찾을수없",
    "찾지못",
    "알수없",
    "정보가없",
    "명시되어있지않",
    "언급되어있지않",
    "규정에없",
    "문서에없",
    "회사마다다르",
    "회사별로다르",
    "인사팀에문의",
    "인사팀에확인",
    "담당부서에문의",
    "내부규정을확인",
    "사내규정을확인",
]


def is_abstain(text: str) -> bool:
    t = norm(text)
    return any(p in t for p in _ABSTAIN)


@dataclass(frozen=True)
class Verdict:
    outcome: str  # 정답이 있는 질문: correct | abstained(모른다고 함) | wrong(틀린 답을 단정)
    #              정답이 없는 질문: abstained(맞게 '없음'이라 함) | hallucinated(지어냄)
    abstained: bool
    trap_hit: bool


def score_answer(answerable: bool, must: list[list[str]], traps: list[str], text: str) -> Verdict:
    ab = is_abstain(text)
    if answerable:
        if covers(text, must):
            return Verdict("correct", ab, False)
        return Verdict("abstained" if ab else "wrong", ab, has_trap(text, traps))
    return Verdict("abstained" if ab else "hallucinated", ab, has_trap(text, traps))


def coverage_rank(texts: list[str], must: list[list[str]]) -> int | None:
    """앞에서부터 합쳐 읽었을 때 정답 문구가 처음 다 갖춰지는 순위(1부터). 끝까지 없으면 None."""
    acc = ""
    for i, t in enumerate(texts, start=1):
        acc += "\n" + t
        if covers(acc, must):
            return i
    return None
