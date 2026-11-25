"""검색 점수 게이트의 임계값을 정하기 위한 점수 분포 출력. 실행: python -m app.calibrate_gate"""

from __future__ import annotations

from .config import load_settings
from .corpus import load_documents
from .evalset import load_questions
from .gate import GATE_MIN_SCORE
from .llm import FakeClient
from .pipeline import Pipeline


def main() -> int:
    s = load_settings()
    p = Pipeline(load_documents(s.docs_dir), FakeClient(), s.top_k)
    index = p.index("heading")
    rows = []
    for q in load_questions(s.questions_file):
        top = index.search(q.question, 1)
        rows.append((top[0][1] if top else 0.0, q))
    rows.sort(key=lambda r: r[0])
    print(f"현재 임계값: {GATE_MIN_SCORE}\n")
    print("원 질문의 BM25 최고 점수(낮은 순). '정'=규정에 답이 있음, '없'=규정에 없는 질문")
    for score, q in rows:
        mark = "정" if q.answerable else "없"
        flag = "  <- 게이트에 걸림" if GATE_MIN_SCORE is not None and score < GATE_MIN_SCORE else ""
        print(f"  {score:6.2f} [{mark}] {q.id} {q.question[:40]}{flag}")
    answer_min = min(s for s, q in rows if q.answerable)
    blocked_un = sum(1 for s, q in rows if not q.answerable and GATE_MIN_SCORE is not None and s < GATE_MIN_SCORE)
    total_un = sum(1 for _, q in rows if not q.answerable)
    print(f"\n정답이 있는 질문의 최저 점수: {answer_min:.2f}")
    print(f"규정에 없는 질문 중 게이트에 걸리는 것: {blocked_un}/{total_un}")
    print(
        "임계값은 정답 질문의 최저 점수보다 충분히 낮게 잡아야 정답 질문을 놓치지 않는다. 평가 세트에 딱 맞추면 과적합이다."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
