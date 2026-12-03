"""화면에서 시작하는 평가 작업. eval.sh 와 같은 규칙, 한 번에 하나만.

결과는 eval/results 에 저장(일부만 돌렸거나 오류가 섞이면 저장 안 함).
"""

from __future__ import annotations

import threading
import time

from .config import Settings
from .corpus import Document
from .evalset import EvalQuestion
from .evaluate import default_workers, run_eval, save_run
from .llm import LlmClient, StoppableClient
from .pipeline import STAGES, Pipeline


class EvalJob:
    def __init__(
        self,
        docs: list[Document],
        llm: LlmClient,
        questions: list[EvalQuestion],
        top_k: int,
        gate_min_score: float | None,
    ):
        self.docs = docs
        self.llm = llm
        self.questions = questions
        self.top_k = top_k
        self.gate_min_score = gate_min_score
        self._lock = threading.Lock()
        self._stop = threading.Event()  # 이 작업의 호출에만 적용
        self._thread: threading.Thread | None = None
        self.state = {"state": "idle", "done": 0, "total": 0, "message": "", "started_at": None, "mode": None}

    def status(self) -> dict:
        with self._lock:
            return dict(self.state)

    @property
    def running(self) -> bool:
        return self.status()["state"] == "running"

    def start(self, settings: Settings) -> bool:
        """이미 돌고 있으면 False."""
        with self._lock:
            if self.state["state"] == "running":
                return False
            total = len(STAGES) * len(self.questions)
            self.state = {
                "state": "running",
                "done": 0,
                "total": total,
                "message": "",
                "started_at": time.time(),
                "mode": settings.llm,
            }
            self._stop.clear()
        self._thread = threading.Thread(target=self._run, args=(settings,), daemon=True)
        self._thread.start()
        return True

    def cancel(self) -> None:
        with self._lock:
            if (
                self.state["state"] == "running"
            ):  # 안 돌 때 켜 두면 아무도 안 끈다
                self._stop.set()

    def _finish(self, state: str, message: str) -> None:
        with self._lock:
            self._stop.clear()  # 새 작업의 신호를 지우지 않게 먼저 푼다
            self.state = {**self.state, "state": state, "message": message}

    def _progress(self, *_args) -> None:
        with self._lock:
            self.state["done"] += 1

    def _run(self, settings: Settings) -> None:
        try:
            # 평가 전용 파이프라인(중단 신호가 일반 질문에 안 걸리게)
            pipeline = Pipeline(self.docs, StoppableClient(self.llm, self._stop), self.top_k, self.gate_min_score)
            for kind in (
                "fixed",
                "heading",
            ):  # 색인을 미리 만든다(동시 생성·지연 섞임 방지)
                pipeline.index(kind)
            run = run_eval(
                pipeline,
                self.questions,
                [s.id for s in STAGES],
                settings,
                workers=default_workers(settings),
                progress=self._progress,
                should_stop=self._stop.is_set,
            )
            if self._stop.is_set():
                return self._finish("cancelled", "평가를 중단했습니다. 결과는 저장하지 않았습니다.")
            errors = sum(s["metrics"]["errors"] for s in run["stages"])
            if errors:  # 오류가 섞이면 저장 안 함
                return self._finish(
                    "error",
                    f"질문 {errors}건이 오류로 끝나 결과를 저장하지 않았습니다. 성공한 답은 저장돼 있어, 다시 실행하면 실패한 것만 새로 보냅니다.",
                )
            save_run(run, settings.results_dir)
            self._finish("done", "평가를 마쳤습니다.")
        except Exception as e:  # noqa: BLE001 - '실행 중'으로 남지 않게
            self._finish("error", f"평가 중 오류가 났습니다: {type(e).__name__}")
