import pytest

from app.llm import CachedClient, FakeClient, LlmResult
from app.pipeline import Pipeline, cited_numbers, parse_queries, rrf_merge
from app.bm25 import Bm25Index
from app.prompts import ABSTAIN_SENTENCE


@pytest.fixture()
def pipe(docs):
    return Pipeline(docs, FakeClient(), 4, 2.0)


def test_stage0_has_no_sources(pipe):
    a = pipe.answer("연차는 며칠인가요?", 0)
    assert a.sources == [] and a.llm_calls == 1


def test_stage1_vs_2_chunk_kind(pipe):
    a1, a2 = pipe.answer("재택근무는 주 몇 회 가능한가요?", 1), pipe.answer("재택근무는 주 몇 회 가능한가요?", 2)
    assert all(s.heading == "" for s in a1.sources)
    assert any("재택" in s.heading or "재택" in s.doc_title for s in a2.sources)


def test_stage3_expands_and_calls_llm_twice(pipe):
    a = pipe.answer("월차는 며칠이에요?", 3)
    assert a.llm_calls == 2 and len(a.queries) >= 2 and "연차" in " ".join(a.queries)


def test_stage4_gate_skips_answer_call(docs):
    p = Pipeline(docs, FakeClient(), 4, 10_000.0)
    a = p.answer("재택근무는 주 몇 회 가능한가요?", 4)
    assert (
        a.gated and a.llm_calls == 1 and a.answer == ABSTAIN_SENTENCE and a.abstained
    )  # 호출 1회는 질의 확장뿐, 답변 호출은 없다


def test_stage4_no_match_abstains_without_answer_call(docs):
    a = Pipeline(docs, FakeClient(), 4, None).answer("zzzz qqqq", 4)
    assert a.gated and a.llm_calls == 1 and a.sources == []


def test_stage4_marks_cited_sources(pipe):
    a = pipe.answer("재택근무는 주 몇 회 가능한가요?", 4)
    assert a.sources and any(s.cited for s in a.sources) and "[" in a.answer


def test_cited_numbers_and_queries_parsing():
    assert cited_numbers("a [1] b [2, 3]") == {1, 2, 3}
    assert parse_queries("1. 연차\n- 휴가\n질문\n", "질문") == ["연차", "휴가"]
    assert parse_queries("52시간 근무\n3개월 수습\n2) 연차", "질문") == ["52시간 근무", "3개월 수습", "연차"]


def test_rrf_merges_rankings(docs):
    from app.chunking import heading_chunks

    idx = Bm25Index([c for d in docs for c in heading_chunks(d)])
    merged = rrf_merge([idx.search("재택", 4), idx.search("연차", 4)])
    assert len({c.id for c, _ in merged}) == len(merged)


class _Count:
    model = "m"

    def __init__(self):
        self.n = 0

    def cache_id(self):
        return "c"

    def complete(self, *, system, user, purpose="answer"):
        self.n += 1
        return LlmResult("ok", 1, 1, "m", 5, refused=(user == "refuse"))


def test_cache_hits_and_skips_refusals(tmp_path):
    inner = _Count()
    c = CachedClient(inner, tmp_path)
    assert not c.complete(system="s", user="q").cached
    assert c.complete(system="s", user="q").cached and inner.n == 1
    c.complete(system="s", user="refuse")
    c.complete(system="s", user="refuse")
    assert inner.n == 3


def test_gate_uses_expanded_queries(docs):
    """원 질문 점수가 낮아도 확장된 검색어가 근거를 찾으면 게이트가 막지 않는다."""
    p = Pipeline(docs, FakeClient({"월차": "연차 이월"}), 4, 2.0)
    a = p.answer("월차 어떻게 되나요", 4)
    assert not a.gated and a.sources


def test_cache_single_flight_for_concurrent_identical_requests(tmp_path):
    import threading
    import time

    class Slow(_Count):
        def complete(self, *, system, user, purpose="answer"):
            time.sleep(0.05)
            return super().complete(system=system, user=user, purpose=purpose)

    inner = Slow()
    c = CachedClient(inner, tmp_path)
    ts = [threading.Thread(target=lambda: c.complete(system="s", user="q")) for _ in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert inner.n == 1


def test_cache_write_failure_still_returns_the_answer(tmp_path):
    blocked = tmp_path / "file"
    blocked.write_text("x")  # 디렉터리를 만들 수 없는 위치
    c = CachedClient(_Count(), blocked / "sub")
    assert c.complete(system="s", user="q").text == "ok"


def test_latency_does_not_double_count_cached_or_waited_calls(docs):
    """같은 요청을 기다렸다 캐시로 받은 호출도 기다린 시간은 한 번만 지연에 들어간다."""
    import time

    class Waited:
        model = "m"

        def cache_id(self):
            return "w"

        def complete(self, *, system, user, purpose="answer"):
            time.sleep(0.2)
            return LlmResult("연차", 1, 1, "m", 200, cached=True)

    a = Pipeline(docs, Waited(), 4, None).answer("재택근무는 주 몇 회 가능한가요?", 3)  # 호출 2회
    assert a.llm_calls == 2 and 400 <= a.latency_ms < 520


def test_refused_query_expansion_is_reported_not_silently_skipped(docs):
    class RefuseExpand:
        model = "m"

        def cache_id(self):
            return "r"

        def complete(self, *, system, user, purpose="answer"):
            return LlmResult("", 1, 1, "m", 5, refused=(purpose == "expand"))

    for stage in (3, 4):
        a = Pipeline(docs, RefuseExpand(), 4, 2.0).answer("재택근무는 주 몇 회 가능한가요?", stage)
        assert a.refused and a.llm_calls == 1
