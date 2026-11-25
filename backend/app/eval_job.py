"""화면에서 시작하는 평가 작업. 터미널의 eval.sh 와 같은 규칙으로 돌리고, 진행 상황을 화면이 읽을 수 있게 한다.

한 번에 하나만 돌고, 끝나면 결과를 eval/results 에 저장한다(평가 탭이 읽는 파일). 일부만 돌린 것이나 오류가 섞인 결과는
CLI 와 똑같이 저장하지 않는다.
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
        self._stop = threading.Event()  # 중단 요청. 이 작업의 호출에만 적용된다(StoppableClient)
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
            ):  # 돌고 있지 않을 때 켜 두면 아무도 끄지 않아 일반 질문의 재시도가 계속 취소된다
                self._stop.set()

    def _finish(self, state: str, message: str) -> None:
        with self._lock:
            self._stop.clear()  # 상태가 바뀌기 전에 풀어 둔다(그 뒤 시작된 새 작업의 중단 신호를 지우지 않도록)
            self.state = {**self.state, "state": state, "message": message}

    def _progress(self, *_args) -> None:
        with self._lock:
            self.state["done"] += 1

    def _run(self, settings: Settings) -> None:
        try:
            # 평가 전용 파이프라인: 중단 신호가 이 작업의 LLM 호출에만 걸리고, 같은 시간의 일반 질문은 영향받지 않는다
            pipeline = Pipeline(self.docs, StoppableClient(self.llm, self._stop), self.top_k, self.gate_min_score)
            for kind in (
                "fixed",
                "heading",
            ):  # 워커들이 같은 색인을 동시에 만들거나 색인 시간이 검색 지연에 섞이지 않게 미리 만든다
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
            if errors:  # 오류가 섞인 결과는 단계마다 분모가 달라 비교가 어긋나므로 저장하지 않는다
                return self._finish(
                    "error",
                    f"질문 {errors}건이 오류로 끝나 결과를 저장하지 않았습니다. 성공한 답은 저장돼 있어, 다시 실행하면 실패한 것만 새로 보냅니다.",
                )
            save_run(run, settings.results_dir)
            self._finish("done", "평가를 마쳤습니다.")
        except Exception as e:  # noqa: BLE001 - 어떤 실패도 화면에 알리고 작업 상태가 '실행 중'으로 남지 않게 한다
            self._finish("error", f"평가 중 오류가 났습니다: {type(e).__name__}")
