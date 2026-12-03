import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './api'
import { EvalRunner } from './EvalRunner'
import { CategoryTable, MetricsTable } from './EvalTables'
import { QuestionList } from './QuestionList'
import type { EvalRun, EvalStatus, Health, StageRun } from './types'
import { useAllStagesText } from './useStages'

/** 이 탭 설명. */
function EvalIntro({ questions }: { questions?: number }) {
  const allStages = useAllStagesText()
  return (
    <div className="evalintro">
      <h2>평가: 단계별 점수 한눈에 보기</h2>
      <p>
        규정집에 답이 있는 질문과 없는 질문 {questions ? `${questions}개를` : '여러 개를'}{' '}
        <b>{allStages}에 똑같이 물어보고</b>, 답이 맞았는지 자동으로 채점했어요. 단계를 올릴 때마다 정답률과
        할루시네이션 비율이 어떻게 바뀌는지 표에서 확인해 보세요.
      </p>
      <p className="muted small">
        매번 돌릴 필요는 없어요. 한 번 실행하면 결과가 저장되고, 모델을 바꾸거나 단계를 고쳤을 때만 다시 돌리면 됩니다.
        채점은 질문마다 정해 둔 '꼭 들어가야 할 말'과 '들어가면 틀린 말'이 답에 있는지로 합니다.
      </p>
    </div>
  )
}

export function Evaluate({ health, liveEval }: { health: Health | null; liveEval?: EvalStatus | null }) {
  const [run, setRun] = useState<EvalRun | null>(null)
  const [empty, setEmpty] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [stage, setStage] = useState(4)

  const load = useCallback((mode?: string) => {
    api<EvalRun>(mode ? `/api/eval/latest?mode=${encodeURIComponent(mode)}` : '/api/eval/latest')
      .then((r) => {
        setRun(r)
        setEmpty(false)
        setErr(null)
      })
      .catch((e: Error) => {
        if (e instanceof ApiError && e.status === 404) setEmpty(true)
        else setErr(e.message)
      })
  }, [])
  useEffect(() => load(), [load])

  if (err) return <p className="muted">{err}</p>
  if (empty)
    return (
      <div className="eval">
        <EvalIntro questions={health?.questions} />
        <h2>아직 평가 결과가 없습니다</h2>
        <EvalRunner health={health} live={liveEval} onDone={load} />
      </div>
    )
  if (!run) return <p className="muted">불러오는 중…</p>

  const cur: StageRun = run.stages.find((s) => s.id === stage) ?? run.stages[run.stages.length - 1]
  const prevName = run.stages.find((s) => s.id === cur.id - 1)?.name

  return (
    <div className="eval">
      <EvalIntro questions={run.questions} />
      <details className="rerun">
        <summary>다시 평가하기 (모델이나 단계를 바꿨을 때만)</summary>
        <EvalRunner health={health} live={liveEval} onDone={load} />
      </details>
      {run.mode === 'fake' && (
        <div className="banner warn">
          이 결과는 <b>시연용 가짜 AI</b>로 만든 것입니다. 실제 AI 성능이 아닙니다.
        </div>
      )}
      <p className="muted small">
        {run.mode === 'claude'
          ? `모델 ${run.model} · effort ${run.effort}`
          : run.mode === 'gemini'
            ? `Gemini 모델 ${run.model}`
            : '가짜 LLM'}{' '}
        · 질문 {run.questions}개 · 문서 {run.corpus.documents}개 · 상위 {run.top_k}개 조각 ·{' '}
        {new Date(run.created_at).toLocaleString('ko-KR')}
      </p>

      <MetricsTable run={run} cur={cur} onSelect={setStage} />
      <CategoryTable run={run} cur={cur} />
      <QuestionList cur={cur} prevName={prevName} />
    </div>
  )
}
