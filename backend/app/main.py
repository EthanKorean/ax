"""FastAPI 앱. 브라우저는 vite 프록시(/api)로만 접근하고, 서버는 127.0.0.1 에만 바인드한다.

/api/ask 는 Claude 를 불러 비용이 들 수 있으므로 (1) 허용된 호스트 이름만 받고(DNS 리바인딩 방어), (2) 질문 길이와 단계 수를 제한하고,
(3) 분당 호출 수를 제한한다.
"""

from __future__ import annotations

import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from threading import Lock

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .config import Settings, load_settings
from .corpus import load_documents
from .evalset import load_questions
from .evaluate import build_llm, load_latest
from .gate import GATE_MIN_SCORE
from .lessons import load_lessons
from .llm import LlmError
from .pipeline import STAGE_BY_ID, STAGES, Pipeline

MAX_QUESTION = 500
ASKS_PER_MINUTE = 30


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=MAX_QUESTION)
    stages: list[int] = Field(default_factory=lambda: [s.id for s in STAGES], max_length=len(STAGES))

    @field_validator("question")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("질문이 비어 있습니다")
        return v

    @field_validator("stages")
    @classmethod
    def _known(cls, v: list[int]) -> list[int]:
        if not v or len(set(v)) != len(v) or any(s not in STAGE_BY_ID for s in v):
            raise ValueError("stages 는 0~4 사이의 중복 없는 번호여야 합니다")
        return v


class _RateLimit:
    def __init__(self, per_minute: int):
        self.per_minute, self.hits, self.lock = per_minute, deque(), Lock()

    def allow(self) -> bool:
        now = time.monotonic()
        with self.lock:
            while self.hits and now - self.hits[0] > 60:
                self.hits.popleft()
            if len(self.hits) >= self.per_minute:
                return False
            self.hits.append(now)
            return True


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    docs = load_documents(settings.docs_dir)
    questions = load_questions(settings.questions_file)
    llm = build_llm(settings)
    pipeline = Pipeline(docs, llm, settings.top_k, GATE_MIN_SCORE)
    for kind in ("fixed", "heading"):  # 첫 요청에서 단계 2~4 가 같은 색인을 동시에 만들지 않도록 미리 만든다
        pipeline.index(kind)
    limiter = _RateLimit(ASKS_PER_MINUTE)

    app = FastAPI(title="ax", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])

    @app.exception_handler(LlmError)
    async def _llm_error(_: Request, e: LlmError):
        return JSONResponse(status_code=502, content={"error": e.message, "kind": e.kind})

    @app.get("/api/health")
    def health():
        return {
            "status": "ok",
            "llm": {"mode": settings.llm, "model": settings.model_label, "effort": settings.effort_label},
            "documents": len(docs),
            "questions": len(questions),
            "stages": len(STAGES),
            "gate_min_score": GATE_MIN_SCORE,
        }

    @app.get("/api/stages")
    def stages():
        return [
            {
                "id": s.id,
                "name": s.name,
                "summary": s.summary,
                "uses_documents": s.chunking is not None,
                "expands_query": s.expand,
                "grounded": s.strict,
            }
            for s in STAGES
        ]

    @app.get("/api/docs")
    def list_docs():
        return [
            {
                "id": d.id,
                "title": d.title,
                "status": d.status,
                "revised": d.revised,
                "active": d.is_active,
                "chars": len(d.text),
            }
            for d in docs
        ]

    @app.get("/api/docs/{doc_id}")
    def get_doc(doc_id: str):
        for d in docs:
            if d.id == doc_id:
                return {
                    "id": d.id,
                    "title": d.title,
                    "status": d.status,
                    "revised": d.revised,
                    "active": d.is_active,
                    "text": d.text,
                }
        raise HTTPException(404, "문서를 찾을 수 없습니다")

    @app.get("/api/questions")
    def list_questions():
        return [asdict(q) for q in questions]

    @app.get("/api/lessons")
    def lessons():
        return [asdict(x) for x in load_lessons(settings.lessons_dir)]

    @app.get("/api/eval/latest")
    def eval_latest():
        run = load_latest(settings.results_dir)
        if run is None:
            return JSONResponse(
                status_code=404, content={"error": "아직 평가 결과가 없습니다. scripts/eval.sh 로 만드세요."}
            )
        return run

    @app.post("/api/ask")
    def ask(req: AskRequest):
        if not limiter.allow():
            return JSONResponse(
                status_code=429,
                content={"error": f"질문이 너무 잦습니다(분당 {ASKS_PER_MINUTE}회). 잠시 뒤에 다시 하세요."},
            )

        def one(stage_id: int) -> dict:
            try:
                return {"ok": True, **asdict(pipeline.answer(req.question, stage_id))}
            except LlmError as e:
                return {"ok": False, "stage": stage_id, "error": e.message, "kind": e.kind}

        with ThreadPoolExecutor(max_workers=len(req.stages)) as ex:
            return {"question": req.question.strip(), "answers": list(ex.map(one, req.stages))}

    return app
