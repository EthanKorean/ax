"""평가 하네스: 같은 질문 세트로 모든 단계를 재고, 단계 사이의 전후 차이를 계산한다.

실행:  python -m app.evaluate --stages 0,1,2,3,4 [--workers 4] [--yes]
Claude 로 실행하면 비용이 들므로 예상 비용을 보여 주고 확인(또는 --yes)을 받는다. 결과는 eval/results/ 에 JSON 으로 남는다.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from .config import Settings, load_settings
from .corpus import Document, load_documents
from .evalset import EvalQuestion, load_questions, validate
from .llm import CachedClient, ClaudeClient, FakeClient, GeminiClient, LlmClient, LlmError, LlmResult, estimate_cost
from .pipeline import STAGE_BY_ID, STAGES, Answer, Pipeline
from .providers import PROVIDERS
from .scoring import coverage_rank, covers, score_answer


def _rate(n: int, d: int) -> float | None:
    return round(n / d, 4) if d else None


def _result_for(q: EvalQuestion, ans: Answer | None, error: str | None) -> dict:
    base = {"qid": q.id, "category": q.category, "question": q.question, "answerable": q.answerable}
    if ans is None:
        return {**base, "outcome": "error", "error": error, "answer": "", "sources": [], "queries": []}
    v = score_answer(q.answerable, q.must, q.traps, ans.answer)

    # 정답 문구('5일', '3년' 처럼 짧은 것)가 엉뚱한 문서의 조각에 우연히 들어 있어도 근거로 세지 않도록, 근거 문서(gold_docs)의 조각만 본다.
    # 자리(순위)는 유지해야 하므로 근거가 아닌 조각은 빈 글로 바꾼다.
    def is_gold(s) -> bool:
        return not q.gold_docs or s.doc_id in q.gold_docs

    texts = [s.text for s in ans.sources]
    gold_texts = [s.text if is_gold(s) else "" for s in ans.sources]
    rank = coverage_rank(gold_texts, q.must) if (q.answerable and not q.computed and texts) else None
    cited_text = "\n".join(s.text for s in ans.sources if s.cited)
    citation_ok = None
    if v.outcome == "correct" and not q.computed and cited_text:
        citation_ok = covers("\n".join(s.text for s in ans.sources if s.cited and is_gold(s)), q.must)
    return {
        **base,
        "outcome": v.outcome,
        "trap_hit": v.trap_hit,
        "answer": ans.answer,
        "sources": [
            {
                "n": s.n,
                "chunk_id": s.chunk_id,
                "doc_id": s.doc_id,
                "doc_title": s.doc_title,
                "heading": s.heading,
                "score": s.score,
                "cited": s.cited,
            }
            for s in ans.sources
        ],
        "queries": ans.queries,
        "retrieval_rank": rank,
        "citation_ok": citation_ok,
        "has_citation": bool(cited_text),
        "gated": ans.gated,
        "refused": ans.refused,
        "llm_calls": ans.llm_calls,
        "input_tokens": ans.input_tokens,
        "output_tokens": ans.output_tokens,
        "latency_ms": ans.latency_ms,
        "cached": ans.cached,
        "error": None,
    }


def aggregate(results: list[dict], questions: list[EvalQuestion], model: str, retrieves: bool = True) -> dict:
    ok = [r for r in results if r["outcome"] != "error"]
    ans = [r for r in ok if r["answerable"]]
    un = [r for r in ok if not r["answerable"]]
    correct = sum(r["outcome"] == "correct" for r in ans)
    missed = sum(r["outcome"] == "abstained" for r in ans)
    wrong = sum(r["outcome"] == "wrong" for r in ans)
    abstained_ok = sum(r["outcome"] == "abstained" for r in un)
    halluc = sum(r["outcome"] == "hallucinated" for r in un)
    qmap = {q.id: q for q in questions}
    # 검색을 쓰는 단계는 조각을 하나도 못 찾은 질문도 '못 찾음'으로 센다(분모에서 빼면 hit@k·MRR 이 부풀려진다)
    retr = [r for r in ans if not qmap[r["qid"]].computed] if retrieves else []
    ranks = [r["retrieval_rank"] for r in retr]

    def hit(k: int) -> float | None:
        return _rate(sum(1 for x in ranks if x is not None and x <= k), len(retr))

    good = [r for r in ans if r["outcome"] == "correct" and not qmap[r["qid"]].computed]
    cited = [r for r in good if r.get("has_citation")]
    lat = [r["latency_ms"] for r in ok]
    tin, tout = sum(r["input_tokens"] for r in ok), sum(r["output_tokens"] for r in ok)
    return {
        "answerable": len(ans),
        "unanswerable": len(un),
        "errors": len(results) - len(ok),
        "accuracy": _rate(correct, len(ans)),
        "missed_rate": _rate(missed, len(ans)),
        "wrong_rate": _rate(wrong, len(ans)),
        "abstain_accuracy": _rate(abstained_ok, len(un)),
        "hallucination_rate": _rate(wrong + halluc, len(ans) + len(un)),
        "hit_at_1": hit(1),
        "hit_at_3": hit(3),
        "mrr": round(sum(1 / x for x in ranks if x) / len(retr), 4) if retr else None,
        "citation_rate": _rate(len(cited), len(good)),
        "citation_precision": _rate(sum(1 for r in cited if r["citation_ok"]), len(cited)),
        "latency_mean_ms": int(statistics.mean(lat)) if lat else None,
        "latency_p50_ms": int(statistics.median(lat)) if lat else None,
        "llm_calls": sum(r["llm_calls"] for r in ok),
        "input_tokens": tin,
        "output_tokens": tout,
        "cost_usd": None if estimate_cost(model, tin, tout) is None else round(estimate_cost(model, tin, tout), 4),
    }


def diff_stages(prev: list[dict], cur: list[dict]) -> dict:
    """앞 단계에 비해 이번 단계에서 고쳐진 질문과 새로 틀리게 된 질문(퇴보)."""

    def state(r: dict) -> str:
        if r["outcome"] == "correct":
            return "good"
        if r["answerable"] is False and r["outcome"] == "abstained":
            return "good"
        return "bad"

    p = {r["qid"]: r for r in prev}
    fixed, regressed = [], []
    for r in cur:
        old = p.get(r["qid"])
        if not old or old["outcome"] == "error" or r["outcome"] == "error":
            continue
        a, b = state(old), state(r)
        if a == "bad" and b == "good":
            fixed.append(r["qid"])
        elif a == "good" and b == "bad":
            regressed.append(r["qid"])
    return {"fixed": fixed, "regressed": regressed}


def run_eval(
    pipeline: Pipeline,
    questions: list[EvalQuestion],
    stage_ids: list[int],
    settings: Settings,
    workers: int = 1,
    progress=None,
    should_stop=None,
) -> dict:
    stages_out = []
    for sid in stage_ids:
        spec = STAGE_BY_ID[sid]
        if spec.chunking:  # 작업 스레드들이 같은 색인을 동시에 만들지 않도록 미리 만든다
            pipeline.index(spec.chunking)

        def one(q: EvalQuestion) -> dict:
            if should_stop and should_stop():  # 중단 요청이 오면 남은 질문은 호출 없이 건너뛴다(결과는 버려진다)
                return _result_for(q, None, "중단됨")
            try:
                a = pipeline.answer(q.question, sid)
                # 안전 분류기 거절은 빈 답이라 '지어냄/틀림'으로 채점되면 할루시네이션 비율이 부풀려진다. 오류로 두어 지표에서 뺀다.
                r = _result_for(q, None, "모델의 안전 분류기가 거절했습니다") if a.refused else _result_for(q, a, None)
            except LlmError as e:
                r = _result_for(q, None, e.message)
            if progress:
                progress(sid, q.id, r["outcome"])
            return r

        if workers > 1:
            with ThreadPoolExecutor(max_workers=workers) as ex:
                results = list(ex.map(one, questions))
        else:
            results = [one(q) for q in questions]
        stages_out.append(
            {
                "id": spec.id,
                "name": spec.name,
                "summary": spec.summary,
                "has_citations": spec.strict,
                "metrics": aggregate(results, questions, settings.model_label, spec.chunking is not None),
                "results": results,
            }
        )
    for prev, cur in zip(stages_out, stages_out[1:]):
        cur["diff_from_previous"] = diff_stages(prev["results"], cur["results"])
    return {
        "run_id": datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S"),
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "mode": settings.llm,
        "model": settings.model_label,
        "effort": settings.effort_label,
        "top_k": settings.top_k,
        "gate_min_score": pipeline.gate_min_score,
        "corpus": {"documents": len(pipeline.docs), "characters": sum(len(d.text) for d in pipeline.docs)},
        "questions": len(questions),
        "stages": stages_out,
    }


def default_workers(settings: Settings) -> int:
    """동시에 보낼 호출 수. Gemini 무료 등급은 분당 한도가 작아 1개씩 보낸다."""
    return 1 if settings.llm == "gemini" else 4


def save_run(run: dict, results_dir: Path) -> Path:
    results_dir.mkdir(parents=True, exist_ok=True)
    path = results_dir / f"{run['run_id']}-{run['mode']}.json"
    path.write_text(json.dumps(run, ensure_ascii=False, indent=1), encoding="utf-8")
    return path


def load_latest(results_dir: Path, mode: str | None = None) -> dict | None:
    """가장 최근 결과. mode 를 주면 그 종류(claude/gemini/fake) 중에서만 찾는다(방금 돌린 결과를 보여 줄 때).
    주지 않으면 실제 Claude 로 잰 결과를 우선한다(가짜 LLM 결과는 화면 시연용)."""
    if not results_dir.is_dir():
        return None
    files = sorted(results_dir.glob("*.json"))
    for want in (mode,) if mode else ("claude", "gemini", "fake"):
        for p in reversed([f for f in files if f.stem.endswith(f"-{want}")]):
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
    return None


def build_llm(settings: Settings, api_key: str | None = None, cached: bool = True) -> LlmClient:
    """api_key 가 없으면 환경변수의 키를 쓴다. cached=False 는 키 확인처럼 캐시를 거치면 안 되는 호출용."""
    if not settings.real:  # 가짜 LLM 은 무료이고 즉시 답하므로 캐시하지 않는다(코드를 고친 뒤 옛 답이 남는 것도 막는다)
        return FakeClient()
    if settings.llm == "gemini":
        inner = GeminiClient(settings.model, api_key or os.environ["GEMINI_API_KEY"])
    else:
        inner = ClaudeClient(settings.model, settings.effort, api_key=api_key)
    return CachedClient(inner, settings.cache_dir) if cached and settings.cache_dir else inner


# ---------------------------------------------------------------- 비용 추정


class _Recorder:
    """프롬프트 길이만 모으는 가짜 LLM. 실제로 호출하지 않고 예상 비용을 계산하는 데 쓴다."""

    model = "recorder"

    def __init__(self):
        self.calls = []

    def cache_id(self) -> str:
        return "recorder"

    def complete(self, *, system: str, user: str, purpose: str = "answer") -> LlmResult:
        self.calls.append((purpose, len(system) + len(user)))
        return LlmResult(
            text="규정집에서 확인되지 않습니다." if purpose == "answer" else user,
            input_tokens=0,
            output_tokens=0,
            model="recorder",
            latency_ms=0,
        )


def estimate_run(
    docs: list[Document], questions: list[EvalQuestion], stage_ids: list[int], settings: Settings, gate: float | None
) -> dict:
    rec = _Recorder()
    p = Pipeline(docs, rec, settings.top_k, gate)
    for sid in stage_ids:
        for q in questions:
            p.answer(q.question, sid)
    # 한국어는 대략 1.5자당 1토큰, 호출당 출력(생각 포함)은 답변 700, 질의 확장 150 토큰으로 어림한다.
    tin = int(sum(n for _, n in rec.calls) / 1.5)
    tout = sum(700 if purpose == "answer" else 150 for purpose, _ in rec.calls)
    return {
        "calls": len(rec.calls),
        "input_tokens": tin,
        "output_tokens": tout,
        "cost_usd": estimate_cost(settings.model, tin, tout),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="단계별 RAG 평가")
    ap.add_argument("--stages", default="0,1,2,3,4")
    ap.add_argument("--limit", type=int, default=0, help="앞에서 N개 질문만(시험용)")
    ap.add_argument(
        "--workers", type=int, default=0, help="동시 호출 수(기본: Claude 4, Gemini 무료 등급은 한도 때문에 1)"
    )
    ap.add_argument("--yes", action="store_true", help="비용 확인 없이 실행")
    ap.add_argument("--no-save", action="store_true")
    args = ap.parse_args(argv)
    if args.limit < 0:
        ap.error("--limit 는 0 이상이어야 합니다")

    settings = load_settings()
    docs = load_documents(settings.docs_dir)
    questions = load_questions(settings.questions_file)
    problems = validate(questions, docs)
    if problems:
        print("평가 질문 세트에 문제가 있습니다:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 2
    if args.limit:
        questions = questions[: args.limit]
    try:
        stage_ids = [int(x) for x in args.stages.split(",")]
    except ValueError:
        stage_ids = []
    if not stage_ids or len(set(stage_ids)) != len(stage_ids) or any(i not in STAGE_BY_ID for i in stage_ids):
        print("--stages 는 0~4 사이의 중복 없는 번호를 쉼표로 적어야 합니다(예: 0,1,2,3,4).", file=sys.stderr)
        return 2
    from .gate import GATE_MIN_SCORE

    if settings.real:
        est = estimate_run(docs, questions, stage_ids, settings, GATE_MIN_SCORE)
        name = PROVIDERS[settings.llm]["name"]
        cost = "알 수 없음(모델 가격표에 없음)" if est["cost_usd"] is None else f"약 ${est['cost_usd']:.2f}"
        if settings.llm == "gemini":
            cost = "무료 등급이면 0원(분당·일일 요청 한도가 있어 오래 걸리거나 중간에 멈출 수 있음. 유료 결제를 켰다면 과금됨)"
        print(
            f"[예상] {name} 호출 최대 {est['calls']}회, 입력 약 {est['input_tokens']:,} 토큰, 출력 약 {est['output_tokens']:,} 토큰, 비용 {cost}"
        )
        print(
            "       (모델 {0}, effort {1}. 캐시에 있는 요청은 다시 보내지 않으므로 실제로는 더 적을 수 있습니다)".format(
                settings.model, settings.effort_label or "-"
            )
        )
        if not args.yes:
            if not sys.stdin.isatty() or input("실제 호출을 합니다. 실행할까요? [y/N] ").strip().lower() != "y":
                print("취소했습니다. (--yes 를 주면 확인 없이 실행합니다)")
                return 1
    llm = build_llm(settings)
    pipeline = Pipeline(docs, llm, settings.top_k, GATE_MIN_SCORE)

    done = {"n": 0}

    def progress(sid, qid, outcome):
        done["n"] += 1
        print(f"  [{done['n']:>3}] 단계 {sid} {qid} {outcome}", flush=True)

    run = run_eval(
        pipeline,
        questions,
        stage_ids,
        settings,
        workers=max(1, args.workers or default_workers(settings)),
        progress=progress,
    )
    partial = bool(args.limit) or stage_ids != [s.id for s in STAGES]
    if partial:  # 일부 질문·단계만 돌린 시험용 결과가 평가 화면의 '최근 결과'(51문항, 전 단계)를 덮어쓰지 않게 한다
        print("일부 질문·단계만 실행했으므로 저장하지 않았습니다(평가 화면은 전체 실행 결과만 읽습니다).")
    elif any(s["metrics"]["errors"] for s in run["stages"]):
        # 오류가 섞인 결과는 분모가 단계마다 달라 비교가 어긋나는데, 저장하면 평가 화면의 '최근 결과'가 되어 이전의 온전한 결과를 가린다
        n = sum(s["metrics"]["errors"] for s in run["stages"])
        print(
            f"질문 {n}건이 오류로 끝나 결과를 저장하지 않았습니다. 성공한 호출은 캐시에 있으므로 다시 실행하면 실패한 것만 새로 보냅니다."
        )
    elif not args.no_save:
        print("저장:", save_run(run, settings.results_dir))
    print()
    print(
        f"{'단계':<14}{'정답률':>8}{'할루시네이션':>8}{'없음판단':>9}{'hit@3':>8}{'MRR':>7}{'지연(ms)':>10}{'비용($)':>9}"
    )
    fmt = lambda x: "-" if x is None else (f"{x * 100:.0f}%" if isinstance(x, float) and x <= 1 else str(x))
    for s in run["stages"]:
        m = s["metrics"]
        print(
            f"{s['id']} {s['name']:<11}{fmt(m['accuracy']):>8}{fmt(m['hallucination_rate']):>14}{fmt(m['abstain_accuracy']):>9}{fmt(m['hit_at_3']):>8}{(m['mrr'] if m['mrr'] is not None else '-')!s:>7}{(m['latency_mean_ms'] or '-')!s:>10}{(m['cost_usd'] if m['cost_usd'] is not None else '-')!s:>9}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
