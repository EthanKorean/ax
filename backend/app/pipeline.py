"""단계 0~4의 답변 파이프라인. 단계마다 한 가지씩만 더해서 전후 차이의 원인이 분명하게 보이게 한다.

0 기본 LLM 사용  문서 없이 묻는다
1 기본 RAG       글자 수로 자른 조각 + 키워드(BM25) 검색 + 근거를 붙인다
2 구조 청킹      제목 단위로 자르고 「문서 > 제목」과 상태·개정일을 붙인다
3 질의 확장      Claude 가 질문을 규정 용어로 바꿔 검색어를 늘린다
4 근거 기반 답변  문서 밖 금지·폐기 문서 배제·출처 표기·'확인되지 않습니다' 판단 + 검색 점수 게이트
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field

from .bm25 import Bm25Index
from .chunking import Chunk, fixed_chunks, heading_chunks
from .corpus import Document
from .llm import LlmClient, LlmResult
from .prompts import (
    ABSTAIN_SENTENCE,
    SYSTEM_EXPAND,
    SYSTEM_GROUNDED,
    SYSTEM_PLAIN,
    SYSTEM_RAG,
    build_user_prompt,
)
from .scoring import is_abstain

FIXED_SIZE, FIXED_OVERLAP = 300, 40
RRF_K = 60
CANDIDATES = 8  # 검색어마다 가져오는 후보 수


@dataclass(frozen=True)
class StageSpec:
    id: int
    name: str
    summary: str
    chunking: str | None  # None | fixed | heading
    expand: bool = False
    strict: bool = False
    gate: bool = False


STAGES = [
    StageSpec(0, "기본 LLM 사용", "문서 없이 AI에게 그대로 묻는다", None),
    StageSpec(1, "기본 RAG", "문서를 300자씩 잘라, 질문과 단어가 겹치는 조각을 AI에게 함께 보여 준다", "fixed"),
    StageSpec(2, "구조 청킹", "제목 단위로 자르고 문서명·상태(시행/폐기)·개정일을 붙인다", "heading"),
    StageSpec(3, "질의 확장", "AI가 질문을 규정 용어로 바꿔 검색어를 늘린다", "heading", expand=True),
    StageSpec(
        4,
        "근거 기반 답변",
        "문서에 없으면 모른다고 답하고, 폐기 문서는 빼고, 출처 번호를 붙인다. 검색 점수가 너무 낮으면 아예 답하지 않는다",
        "heading",
        expand=True,
        strict=True,
        gate=True,
    ),
]
STAGE_BY_ID = {s.id: s for s in STAGES}


@dataclass
class Source:
    n: int  # 프롬프트의 참고 문서 번호(1부터). 4단계의 인용 번호와 같다
    chunk_id: str
    doc_id: str
    doc_title: str
    heading: str
    text: str
    score: float
    cited: bool = False


@dataclass
class Answer:
    stage: int
    question: str
    answer: str
    sources: list[Source] = field(default_factory=list)
    queries: list[str] = field(default_factory=list)
    abstained: bool = False
    gated: bool = False  # 검색 점수가 너무 낮아 Claude 를 부르지 않고 '확인되지 않음'으로 답했다
    refused: bool = False  # Claude 의 안전 분류기가 (폴백까지) 거절했다
    llm_calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    cached: bool = False
    model: str = ""


_CITE = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")


def cited_numbers(text: str) -> set[int]:
    return {int(x) for m in _CITE.finditer(text) for x in re.split(r"\s*,\s*", m.group(1))}


_LIST_MARK = re.compile(r"^\s*(?:\d+[.)]\s+|[-*•]\s*)")


def parse_queries(text: str, original: str, limit: int = 3) -> list[str]:
    seen = {original.strip()}
    out: list[str] = []
    for line in text.splitlines():
        q = _LIST_MARK.sub("", line).strip()  # 목록 표시만 뗀다('52시간 근무' 의 숫자는 검색어의 일부)
        if q and q not in seen:
            seen.add(q)
            out.append(q)
    return out[:limit]


def rrf_merge(rankings: list[list[tuple[Chunk, float]]]) -> list[tuple[Chunk, float]]:
    """여러 검색 결과의 순위를 합친다(RRF). 점수는 조각이 받은 가장 높은 BM25 점수로 보여 준다."""
    fused: dict[str, float] = {}
    best: dict[str, tuple[Chunk, float]] = {}
    order: dict[str, int] = {}
    for ranking in rankings:
        for rank, (chunk, score) in enumerate(ranking, start=1):
            fused[chunk.id] = fused.get(chunk.id, 0.0) + 1.0 / (RRF_K + rank)
            if chunk.id not in best or score > best[chunk.id][1]:
                best[chunk.id] = (chunk, score)
            order.setdefault(chunk.id, len(order))
    ids = sorted(fused, key=lambda i: (-fused[i], order[i]))
    return [best[i] for i in ids]


class Pipeline:
    def __init__(self, docs: list[Document], llm: LlmClient, top_k: int = 4, gate_min_score: float | None = None):
        self.docs = docs
        self.llm = llm
        self.top_k = top_k
        self.gate_min_score = gate_min_score
        self._indexes: dict[str, Bm25Index] = {}

    def index(self, kind: str) -> Bm25Index:
        if kind not in self._indexes:
            chunks = [
                c
                for d in self.docs
                for c in (fixed_chunks(d, FIXED_SIZE, FIXED_OVERLAP) if kind == "fixed" else heading_chunks(d))
            ]
            self._indexes[kind] = Bm25Index(chunks)
        return self._indexes[kind]

    def answer(self, question: str, stage_id: int) -> Answer:
        spec = STAGE_BY_ID[stage_id]
        question = question.strip()
        calls: list[LlmResult] = []
        started = time.perf_counter()
        waited = 0.0  # LLM 호출에 쓴 실제 대기 시간(초). 검색 시간만 따로 재려고 뺀다

        def call(system: str, user: str, purpose: str) -> LlmResult:
            nonlocal waited
            t = time.perf_counter()
            try:
                r = self.llm.complete(system=system, user=user, purpose=purpose)
            finally:
                waited += time.perf_counter() - t
            calls.append(r)
            return r

        queries = [question]
        ranked: list[tuple[Chunk, float]] = []
        top1 = 0.0
        if spec.chunking:
            index = self.index(spec.chunking)
            first = index.search(question, CANDIDATES)
            top1 = first[0][1] if first else 0.0
            rankings = [first]
            if spec.expand:
                expanded = call(SYSTEM_EXPAND, question, "expand")
                if expanded.refused:  # 거절을 빈 확장으로 넘기면 3·4단계가 조용히 2단계처럼 동작해 비교가 어긋난다
                    return self._finish(spec, question, "", [], queries, calls, 0, refused=True)
                extra = parse_queries(expanded.text, question)
                queries += extra
                rankings += [index.search(q, CANDIDATES) for q in extra]
                top1 = max(
                    [top1] + [r[0][1] for r in rankings[1:] if r]
                )  # 게이트는 확장된 검색어까지 포함한 최고 점수로 판단한다
            ranked = rrf_merge(rankings)[: self.top_k]
        sources = [
            Source(i, c.id, c.doc_id, c.doc_title, c.heading, c.text, round(score, 3))
            for i, (c, score) in enumerate(ranked, start=1)
        ]
        # 캐시 적중이나 같은 요청을 기다린 호출도 실제로 기다린 시간만큼 빼야 한다(안 빼면 지연이 이중으로 잡힌다)
        retrieval_ms = int((time.perf_counter() - started - waited) * 1000)

        gated = spec.gate and self.gate_min_score is not None and top1 < self.gate_min_score
        if gated or (spec.strict and not sources):  # 근거가 될 만한 조각이 없으면 답변 호출은 하지 않는다
            return self._finish(
                spec, question, ABSTAIN_SENTENCE, sources, queries, calls, max(retrieval_ms, 0), gated=True
            )

        contexts = None if spec.chunking is None else [s.text for s in sources]
        system = SYSTEM_PLAIN if spec.chunking is None else (SYSTEM_GROUNDED if spec.strict else SYSTEM_RAG)
        result = call(system, build_user_prompt(question, contexts), "answer")
        return self._finish(
            spec, question, result.text, sources, queries, calls, max(retrieval_ms, 0), refused=result.refused
        )

    def _finish(
        self,
        spec: StageSpec,
        question: str,
        text: str,
        sources: list[Source],
        queries: list[str],
        calls: list[LlmResult],
        retrieval_ms: int,
        gated: bool = False,
        refused: bool = False,
    ) -> Answer:
        cited = cited_numbers(text) if spec.strict else set()
        for s in sources:
            s.cited = s.n in cited
        return Answer(
            stage=spec.id,
            question=question,
            answer=text,
            sources=sources,
            queries=queries,
            abstained=is_abstain(text),
            gated=gated,
            refused=refused,
            llm_calls=len(calls),
            input_tokens=sum(r.input_tokens for r in calls),
            output_tokens=sum(r.output_tokens for r in calls),
            latency_ms=retrieval_ms + sum(r.latency_ms for r in calls),
            cached=bool(calls) and all(r.cached for r in calls),
            model=calls[-1].model if calls else self.llm.model,
        )
