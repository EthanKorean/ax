"""화면에서 시작하는 평가 작업. 터미널의 eval.sh 와 같은 규칙으로 돌리고, 진행 상황을 화면이 읽을 수 있게 한다.

한 번에 하나만 돌고, 끝나면 결과를 eval/results 에 저장한다(평가 탭이 읽는 파일). 일부만 돌린 것이나 오류가 섞인 결과는
CLI 와 똑같이 저장하지 않는다.
"""

from __future__ import annotations

import threading
import time

from .config import Settings
from .evalset import EvalQuestion
from .evaluate import default_workers, run_eval, save_run
from .pipeline import STAGES, Pipeline


class EvalJob:
    def __init__(self, pipeline: Pipeline, questions: list[EvalQuestion]):
        self.pipeline = pipeline
        self.questions = questions
        self._lock = threading.Lock()
        self._stop = threading.Event()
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
        self._stop.set()

    def _finish(self, state: str, message: str) -> None:
        with self._lock:
            self.state = {**self.state, "state": state, "message": message}

    def _progress(self, *_args) -> None:
        with self._lock:
            self.state["done"] += 1

    def _run(self, settings: Settings) -> None:
        try:
            run = run_eval(
                self.pipeline,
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
