"""FastAPI 앱. 브라우저는 vite 프록시(/api)로만 접근하고, 서버는 127.0.0.1 에만 바인드한다.

/api/ask 는 Claude 를 불러 비용이 들 수 있으므로 (1) 허용된 호스트 이름만 받고(DNS 리바인딩 방어), (2) 질문 길이와 단계 수를 제한하고,
(3) 분당 호출 수를 제한한다.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, replace
from threading import Lock
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .config import ROOT, Settings, load_settings
from .corpus import load_documents
from .evalset import load_questions
from .eval_job import EvalJob
from .evaluate import build_llm, estimate_run, load_latest
from .gate import GATE_MIN_SCORE
from .lessons import load_lessons
from .llm import LlmError, SwitchableClient
from .pipeline import STAGE_BY_ID, STAGES, Pipeline
from .prompts import COMPANY
from .providers import PROVIDERS
from .scenarios import load_scenarios, validate_scenarios
from .scoring import score_answer

MAX_QUESTION = 500
ASKS_PER_MINUTE = 30
KEY_RULE = re.compile(r"^[\x21-\x7e]{8,256}$")  # 공백 없는 ASCII 8~256자(보관함의 비밀번호 규칙과 같다)
MODEL_RULE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")


def _save_to_vault(name: str, value: str) -> bool:
    """키를 argv 가 아니라 표준입력으로 vault.sh 에 넘긴다(프로세스 목록·로그에 남지 않게). 실패해도 이번 실행에는 영향이 없다."""
    try:
        r = subprocess.run(
            [str(ROOT / "scripts" / "vault.sh"), "set", name], input=value, text=True, capture_output=True, timeout=30
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return r.returncode == 0


def _require_json(request: Request) -> None:
    """본문 없는 POST 는 다른 사이트의 페이지가 CORS 사전 확인 없이 보낼 수 있다. JSON 헤더를 요구해 그것을 막는다(돈이 드는 평가 시작 등)."""
    if "application/json" not in request.headers.get("content-type", ""):
        raise HTTPException(415, "Content-Type: application/json 이 필요합니다")


class SceneRequest(BaseModel):
    scenario_id: str = Field(max_length=64)
    scene_id: str = Field(max_length=64)


class LlmChoice(BaseModel):
    provider: str
    model: str
    save: bool = False  # True 면 입력한 키를 암호화 보관함(scripts/vault.sh)에도 저장해 서버를 다시 켜도 남긴다
    api_key: str | None = Field(default=None, repr=False)  # 로그·오류 출력에 키가 남지 않게 repr 에서 뺀다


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
    scenarios = load_scenarios(settings.questions_file.parent / "scenarios.json")
    problems = validate_scenarios(scenarios, questions)
    if problems:
        raise ValueError("시나리오 데이터에 문제가 있습니다: " + "; ".join(problems))
    question_by_id = {q.id: q for q in questions}
    question_by_text = {q.question: q for q in questions}
    cur = {"settings": settings}  # 지금 쓰는 설정. 화면에서 바꾸면 갈아 끼운다
    keys = {
        p: os.environ[v["key_env"]] for p, v in PROVIDERS.items() if v["key_env"] and os.environ.get(v["key_env"])
    }  # 메모리에만 둔다
    frontend_port = int(os.environ.get("AX_FRONTEND_PORT") or 7100)  # 웹소켓은 이 포트의 화면에서 온 접속만 받는다
    llm = SwitchableClient(build_llm(settings))
    pipeline = Pipeline(docs, llm, settings.top_k, GATE_MIN_SCORE)
    for kind in ("fixed", "heading"):  # 첫 요청에서 단계 2~4 가 같은 색인을 동시에 만들지 않도록 미리 만든다
        pipeline.index(kind)
    limiter = _RateLimit(ASKS_PER_MINUTE)
    switch_limiter = _RateLimit(10)
    eval_job = EvalJob(docs, llm, questions, settings.top_k, GATE_MIN_SCORE)
    initial = (settings, dict(keys))  # 초기화 버튼이 되돌아갈 처음 상태(환경변수·보관함 기준)
    switch_lock = Lock()  # 동시에 바꾸면 llm 과 cur 가 서로 다른 설정을 가리킬 수 있어 한 번에 하나만 처리한다

    app = FastAPI(title="ax", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])

    @app.exception_handler(LlmError)
    async def _llm_error(_: Request, e: LlmError):
        return JSONResponse(status_code=502, content={"error": e.message, "kind": e.kind})

    @app.get("/api/health")
    def health():
        s = cur["settings"]
        return {
            "status": "ok",
            "company": COMPANY,
            "llm": {"mode": s.llm, "model": s.model_label, "effort": s.effort_label},
            "documents": len(docs),
            "questions": len(questions),
            "stages": len(STAGES),
            "gate_min_score": GATE_MIN_SCORE,
        }

    @app.get("/api/llm")
    def llm_options():
        """화면의 모델 선택용. 키 값은 절대 돌려주지 않고, 키가 있는지(has_key)만 알려 준다."""
        s = cur["settings"]
        providers = [
            {
                "id": pid,
                **{k: v for k, v in p.items() if k not in ("key_env", "models")},
                # 환경변수로 시작한 모델이 목록에 없으면 선택창이 엉뚱한 첫 항목을 보이므로 현재 모델을 앞에 넣는다
                "models": ([s.model_label] if pid == s.llm and s.model_label not in p["models"] else []) + p["models"],
                "needs_key": p["key_env"] is not None,
                "has_key": pid in keys,
            }
            for pid, p in PROVIDERS.items()
        ]
        return {"current": {"provider": s.llm, "model": s.model_label}, "providers": providers}

    @app.post("/api/llm")
    def set_llm(req: LlmChoice):
        """모델·키를 바꾼다. 키는 서버 메모리에만 두고(디스크·로그에 쓰지 않는다) 짧게 한 번 호출해 맞는지 확인한 뒤 적용한다."""
        if not switch_limiter.allow():
            return JSONResponse(status_code=429, content={"error": "설정 변경이 너무 잦습니다. 잠시 뒤에 다시 하세요."})
        p = PROVIDERS.get(req.provider)
        if p is None:
            return JSONResponse(status_code=400, content={"error": "알 수 없는 제공자입니다."})
        model = req.model.strip()
        if not MODEL_RULE.match(model):
            return JSONResponse(status_code=400, content={"error": "모델 이름이 올바르지 않습니다(영문·숫자·.-_ 만)."})
        api_key = (req.api_key or "").strip() or None  # 붙여넣기 때 따라오는 앞뒤 공백·줄바꿈은 버린다
        if api_key is not None and not KEY_RULE.match(api_key):
            return JSONResponse(
                status_code=400, content={"error": "API 키 형식이 올바르지 않습니다(공백 없는 영문·숫자·기호 8~256자)."}
            )
        key = api_key or keys.get(req.provider)
        if p["key_env"] and not key:
            return JSONResponse(status_code=400, content={"error": f"{p['name']} API 키를 입력하세요."})
        with switch_lock:
            if eval_job.running:  # 평가가 시작되는 순간과 겹치지 않게 잠금 안에서 확인한다
                return JSONResponse(
                    status_code=409, content={"error": "평가가 진행 중이라 지금은 모델을 바꿀 수 없습니다."}
                )
            new = replace(cur["settings"], llm=req.provider, model=model)
            if req.provider != "fake":  # 키가 맞는지 아주 짧게 한 번 불러 본다(캐시 없이)
                probe = build_llm(new, key, cached=False)
                if hasattr(probe, "retries"):  # 무료 등급 한도에 걸려도 몇 분씩 붙잡지 않고 바로 알린다
                    probe.retries = 0
                probe.complete(system="한 단어로만 답하세요.", user="ok")
            llm.inner = build_llm(new, key)  # 확인이 통과한 뒤에만 갈아 끼운다(실패하면 이전 설정이 그대로다)
            cur["settings"] = new
            if api_key:
                keys[req.provider] = api_key
        saved = bool(req.save and api_key and p["key_env"] and _save_to_vault(p["key_env"], api_key))
        return {**llm_options(), "saved": saved}

    @app.post("/api/llm/reset")
    def reset_llm(request: Request):
        """화면에서 입력한 키를 지우고 모델 설정을 서버가 처음 시작했을 때 상태로 되돌린다."""
        _require_json(request)
        first_settings, first_keys = initial
        with switch_lock:
            if eval_job.running:
                return JSONResponse(
                    status_code=409, content={"error": "평가가 진행 중이라 지금은 초기화할 수 없습니다."}
                )
            llm.inner = build_llm(first_settings)
            cur["settings"] = first_settings
            keys.clear()
            keys.update(first_keys)
        return llm_options()

    @app.websocket("/ws/status")
    async def ws_status(ws: WebSocket):
        """서버 상태(모델·평가 진행)를 1초마다 밀어 준다. 끊기면 화면이 서버가 꺼진 것을 바로 안다(핑 역할).

        다른 사이트의 페이지가 로컬 서버에 몰래 접속하지 못하게 Origin 의 호스트가 로컬일 때만 받는다."""
        origin = ws.headers.get("origin")
        o = urlparse(origin) if origin else None
        if o and (o.hostname not in ("localhost", "127.0.0.1") or o.port != frontend_port):
            await ws.close(code=1008)
            return
        await ws.accept()
        try:
            while True:
                await ws.send_json({"health": health(), "eval": eval_job.status()})
                await asyncio.sleep(1.0)
        except (WebSocketDisconnect, RuntimeError):
            pass  # 화면이 닫히면 조용히 끝낸다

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

    @app.get("/api/eval/status")
    def eval_status():
        return eval_job.status()

    @app.post("/api/eval/estimate")
    def eval_estimate():
        """지금 설정으로 전체 평가를 돌릴 때의 호출 수·토큰·예상 비용(모르는 모델은 None)."""
        s = cur["settings"]
        est = estimate_run(docs, questions, [x.id for x in STAGES], s, GATE_MIN_SCORE)
        return {**est, "mode": s.llm, "model": s.model_label, "questions": len(questions), "stages": len(STAGES)}

    @app.post("/api/eval/start")
    def eval_start(request: Request):
        _require_json(request)  # 실제 LLM 이면 비용이 드는 작업이라 다른 사이트가 몰래 시작하지 못하게 한다
        with switch_lock:  # 모델을 바꾸는 중에 시작하면 평가 도중에 클라이언트가 바뀐다
            started = eval_job.start(cur["settings"])
        if not started:
            return JSONResponse(status_code=409, content={"error": "이미 평가가 진행 중입니다."})
        return eval_job.status()

    @app.post("/api/eval/cancel")
    def eval_cancel(request: Request):
        _require_json(request)
        eval_job.cancel()
        return eval_job.status()

    @app.get("/api/glossary")
    def glossary():
        """레슨 본문에서 점선 밑줄로 풀어 주는 용어 사전."""
        return json.loads((settings.lessons_dir / "glossary.json").read_text(encoding="utf-8"))

    @app.get("/api/lessons")
    def lessons():
        return [asdict(x) for x in load_lessons(settings.lessons_dir)]

    @app.get("/api/eval/latest")
    def eval_latest(mode: str | None = None):
        run = load_latest(settings.results_dir, mode if mode in ("claude", "gemini", "fake") else None)
        if run is None:
            return JSONResponse(
                status_code=404, content={"error": "아직 평가 결과가 없습니다. scripts/eval.sh 로 만드세요."}
            )
        return run

    @app.get("/api/scenarios")
    def list_scenarios():
        return [
            {**asdict(s), "scenes": [{**asdict(c), "question": question_by_id[c.qid].question} for c in s.scenes]}
            for s in scenarios
        ]

    @app.post("/api/scenes/ask")
    def ask_scene(req: SceneRequest):
        """장면의 질문을 그 장면이 정한 단계들에 묻고, 평가 질문의 정답·함정 문구로 정답 여부를 판정한다."""
        scene = next((c for s in scenarios if s.id == req.scenario_id for c in s.scenes if c.id == req.scene_id), None)
        if scene is None:
            raise HTTPException(404, "장면을 찾을 수 없습니다")
        if not limiter.allow():
            return JSONResponse(
                status_code=429,
                content={"error": f"질문이 너무 잦습니다(분당 {ASKS_PER_MINUTE}회). 잠시 뒤에 다시 하세요."},
            )
        q = question_by_id[scene.qid]

        def one(stage_id: int) -> dict:
            try:
                ans = pipeline.answer(q.question, stage_id)
            except LlmError as e:
                return {"ok": False, "stage": stage_id, "error": e.message, "kind": e.kind}
            verdict = score_answer(q.answerable, q.must, q.traps, ans.answer)
            return {"ok": True, "verdict": verdict.outcome, **asdict(ans)}

        with ThreadPoolExecutor(max_workers=len(scene.stages)) as ex:
            answers = list(ex.map(one, scene.stages))
        return {"question": q.question, "answerable": q.answerable, "answers": answers}

    @app.post("/api/ask")
    def ask(req: AskRequest):
        if not limiter.allow():
            return JSONResponse(
                status_code=429,
                content={"error": f"질문이 너무 잦습니다(분당 {ASKS_PER_MINUTE}회). 잠시 뒤에 다시 하세요."},
            )

        known = question_by_text.get(req.question.strip())  # 평가 질문과 같은 문장이면 정답 여부도 판정한다

        def one(stage_id: int) -> dict:
            try:
                ans = pipeline.answer(req.question, stage_id)
            except LlmError as e:
                return {"ok": False, "stage": stage_id, "error": e.message, "kind": e.kind}
            judged = (
                {"verdict": score_answer(known.answerable, known.must, known.traps, ans.answer).outcome}
                if known
                else {}
            )
            return {"ok": True, **judged, **asdict(ans)}

        with ThreadPoolExecutor(max_workers=len(req.stages)) as ex:
            return {
                "question": req.question.strip(),
                "answerable": known.answerable if known else None,
                "answers": list(ex.map(one, req.stages)),
            }

    return app
