"""규정집과 질문 세트가 서로 맞는지 검사한다. 질문을 잘못 만들면 모든 단계의 점수가 의미 없어진다."""

from app.evalset import validate
from app.scoring import norm


def test_question_set_is_consistent(questions, docs):
    assert validate(questions, docs) == []


def test_counts(questions):
    assert len(questions) == 51
    assert sum(q.answerable for q in questions) == 41
    assert sum(not q.answerable for q in questions) == 10


def test_unanswerable_topics_absent_from_corpus(questions, docs):
    text = norm("\n".join(d.text for d in docs if d.is_active))
    for word in ["주차", "스톡옵션", "어린이집", "반려동물", "학위", "성과급", "퇴직금", "동호회"]:
        assert norm(word) not in text, f"규정에 없어야 하는 주제가 문서에 있습니다: {word}"


def test_stale_doc_is_marked_discarded(docs):
    old = next(d for d in docs if d.id.startswith("99-"))
    assert not old.is_active
    assert all(d.is_active for d in docs if d is not old)
