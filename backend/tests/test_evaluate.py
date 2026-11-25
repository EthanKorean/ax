from app.evaluate import aggregate, diff_stages, load_latest, run_eval, save_run
from app.llm import FakeClient
from app.pipeline import Pipeline


def test_run_eval_all_stages_fake(docs, questions, settings):
    run = run_eval(Pipeline(docs, FakeClient(), 4, 2.0), questions, [0, 1, 2, 3, 4], settings)
    assert [s["id"] for s in run["stages"]] == [0, 1, 2, 3, 4]
    m = {s["id"]: s["metrics"] for s in run["stages"]}
    assert m[1]["accuracy"] > m[0]["accuracy"]
    assert m[4]["abstain_accuracy"] > m[3]["abstain_accuracy"]
    assert run["stages"][2]["diff_from_previous"].keys() == {"fixed", "regressed"}


def test_diff_stages():
    a = [{"qid": "q1", "outcome": "wrong", "answerable": True}, {"qid": "q2", "outcome": "correct", "answerable": True}]
    b = [{"qid": "q1", "outcome": "correct", "answerable": True}, {"qid": "q2", "outcome": "wrong", "answerable": True}]
    assert diff_stages(a, b) == {"fixed": ["q1"], "regressed": ["q2"]}


def test_load_latest_prefers_claude(tmp_path, docs, questions, settings):
    run = run_eval(Pipeline(docs, FakeClient(), 4, 2.0), questions[:3], [1], settings)
    save_run({**run, "run_id": "20260101-000000", "mode": "claude"}, tmp_path)
    save_run({**run, "run_id": "20270101-000000", "mode": "fake"}, tmp_path)
    assert load_latest(tmp_path)["mode"] == "claude"
    assert load_latest(tmp_path / "none") is None


def test_aggregate_handles_errors(questions):
    r = [
        {
            "qid": questions[0].id,
            "category": "x",
            "question": "q",
            "answerable": True,
            "outcome": "error",
            "error": "e",
            "answer": "",
            "sources": [],
            "queries": [],
        }
    ]
    assert aggregate(r, questions, "fake")["errors"] == 1


def _row(qid, rank, sources):
    return {
        "qid": qid,
        "category": "x",
        "question": "q",
        "answerable": True,
        "outcome": "wrong",
        "sources": sources,
        "queries": [],
        "retrieval_rank": rank,
        "latency_ms": 1,
        "input_tokens": 0,
        "output_tokens": 0,
        "llm_calls": 1,
    }


def test_aggregate_counts_questions_with_no_retrieved_chunks_as_misses(questions):
    plain = [q for q in questions if q.answerable and not q.computed][:2]
    rows = [_row(plain[0].id, 1, [{"n": 1}]), _row(plain[1].id, None, [])]
    assert aggregate(rows, questions, "fake")["hit_at_3"] == 0.5
    assert aggregate(rows, questions, "fake", retrieves=False)["hit_at_3"] is None  # 0단계는 검색이 없다


def test_refusal_is_an_error_not_a_hallucination(docs, questions, settings):
    from app.pipeline import Answer

    class Refusing(Pipeline):
        def answer(self, question, stage_id):
            return Answer(stage=stage_id, question=question, answer="", refused=True)

    run = run_eval(Refusing(docs, FakeClient(), 4, None), questions[:3], [1], settings)
    m = run["stages"][0]["metrics"]
    assert m["errors"] == 3 and m["hallucination_rate"] is None


def test_retrieval_hit_and_citation_only_count_gold_documents(questions):
    """'3년' 처럼 짧은 정답 문구가 다른 문서의 조각에 우연히 있어도 검색 성공·인용 정확으로 세지 않는다."""
    from app.evaluate import _result_for
    from app.pipeline import Answer, Source

    q = next(
        x for x in questions if x.id == "q19"
    )  # 대리 승진 3년(09 문서). 노트북 교체 주기 3년(08 문서)은 근거가 아니다
    other = Source(
        1, "08#1", "08-IT장비-소프트웨어-AI", "t", "노트북 교체", "교체 주기는 개발·데이터 직군 3년", 5.0, cited=True
    )
    gold = Source(2, "09#2", q.gold_docs[0], "t", "승진", "사원에서 대리로 승진하려면 3년", 4.0)
    wrong_first = _result_for(q, Answer(0, q.question, "3년입니다 [1]", sources=[other, gold]), None)
    assert wrong_first["retrieval_rank"] == 2 and wrong_first["citation_ok"] is False
