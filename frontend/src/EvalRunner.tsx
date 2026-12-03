import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { EvalStatus, Health } from './types'

interface Estimate {
  calls: number
  cost_usd: number | null
  mode: 'claude' | 'gemini' | 'fake'
  model: string
  questions: number
  stages: number
}
const won = (usd: number | null) => (usd == null ? '알 수 없음' : `약 $${usd.toFixed(2)}`)

/** 화면에서 평가 실행. 비용이 들면 확인을 받는다. */
export function EvalRunner({
  health,
  live,
  onDone,
}: {
  health: Health | null
  live?: EvalStatus | null // 웹소켓 상태(없으면 직접 묻는다)
  onDone: (mode?: string) => void
}) {
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [status, setStatus] = useState<EvalStatus>({ state: 'idle', done: 0, total: 0, message: '', mode: null })
  const [error, setError] = useState<string | null>(null)
  const finished = useRef(false)
  const runStart = useRef<number | null>(null)
  const sawRunning = useRef(false) // 이 화면에서 지켜본 실행만 결과를 바꾼다

  const apply = useCallback(
    (s: EvalStatus) => {
      const sameRun = (s.started_at ?? null) === runStart.current
      // 다른 실행의 늦은 상태는 무시
      if (s.state !== 'running' && runStart.current !== null && !sameRun) return
      setStatus(s)
      if (s.state === 'running') {
        sawRunning.current = true
        runStart.current = s.started_at ?? null
      }
      // 시작 시각이 같을 때만 완료로 본다
      if (s.state === 'done' && sawRunning.current && sameRun && !finished.current) {
        finished.current = true
        onDone(s.mode ?? undefined)
      }
    },
    [onDone],
  )
  const refreshStatus = useCallback(
    () =>
      api<EvalStatus>('/api/eval/status')
        .then(apply)
        .catch(() => undefined),
    [apply],
  )

  // 웹소켓이 없을 때만 1초마다 직접 묻는다
  useEffect(() => {
    if (live) apply(live)
  }, [live, apply])
  useEffect(() => {
    refreshStatus()
  }, [refreshStatus])
  useEffect(() => {
    if (live || status.state !== 'running') return
    const t = setInterval(refreshStatus, 1000)
    return () => clearInterval(t)
  }, [live, status.state, refreshStatus])
  useEffect(() => {
    api<Estimate>('/api/eval/estimate', {})
      .then(setEstimate)
      .catch(() => setEstimate(null))
  }, [health?.llm.mode, health?.llm.model])

  // 새 예상이 오기 전엔 시작 금지(옛 예상으로 유료 호출 방지)
  const fresh =
    estimate != null && (health == null || (estimate.mode === health.llm.mode && estimate.model === health.llm.model))

  const start = async () => {
    if (!estimate || !fresh) return
    if (estimate.mode !== 'fake') {
      // 실제 모델은 매번 확인
      const cost =
        estimate.mode === 'claude'
          ? `예상 비용 ${won(estimate.cost_usd)}.`
          : '무료 등급이면 비용이 없지만, 유료 키라면 과금됩니다.'
      if (
        !window.confirm(
          `실제 ${estimate.mode === 'claude' ? 'Claude' : 'Gemini'} 를 ${estimate.calls}회 호출합니다. ${cost} 실행할까요?`,
        )
      )
        return
    }
    setError(null)
    finished.current = false
    sawRunning.current = false // 이전 실행의 'done' 과 헷갈리지 않게
    runStart.current = null
    try {
      apply(await api<EvalStatus>('/api/eval/start', {})) // 거절되면 예외
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const cancel = async () => {
    try {
      setStatus(await api<EvalStatus>('/api/eval/cancel', {}))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const running = status.state === 'running'
  const pct = status.total ? Math.round((status.done / status.total) * 100) : 0
  return (
    <div className="evalrunner">
      {estimate && !running && (
        <p className="muted small">
          {estimate.mode === 'fake' && '가짜 AI라 무료이고 몇 초면 끝납니다. 대신 숫자는 실제 성능이 아닙니다.'}
          {estimate.mode === 'gemini' &&
            `Gemini(${estimate.model}) 호출 약 ${estimate.calls}회. 무료 등급이면 0원이지만 호출 한도 때문에 오래 걸리거나 중간에 멈출 수 있습니다. 성공한 답은 저장되어 다시 실행하면 이어서 진행됩니다.`}
          {estimate.mode === 'claude' &&
            `Claude(${estimate.model}) 호출 약 ${estimate.calls}회, 예상 비용 ${won(estimate.cost_usd)}.`}
        </p>
      )}
      {running ? (
        <div>
          <progress max={status.total} value={status.done} aria-label="평가 진행률" />
          <p className="muted small">
            {status.done} / {status.total} ({pct}%) 질문에 답하고 채점하는 중입니다. 이 탭을 떠나도 계속됩니다.
          </p>
          <button onClick={cancel}>중단</button>
        </div>
      ) : (
        <button className="primary" disabled={!fresh} onClick={start}>
          평가 실행
        </button>
      )}
      {!running && status.message && status.state !== 'done' && (
        <p className={status.state === 'error' ? 'banner bad' : 'muted small'} role="status">
          {status.message}
        </p>
      )}
      {error && (
        <p className="banner bad" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
