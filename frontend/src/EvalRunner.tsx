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

/** 평가를 화면에서 실행한다. 모델이 바뀔 수 있어 예상을 새로 받아 오고, 돈이 드는 경우 확인을 받는다. */
export function EvalRunner({
  health,
  live,
  onDone,
}: {
  health: Health | null
  live?: EvalStatus | null // 서버가 웹소켓으로 밀어 주는 평가 상태(없으면 직접 물어본다)
  onDone: (mode?: string) => void
}) {
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [status, setStatus] = useState<EvalStatus>({ state: 'idle', done: 0, total: 0, message: '', mode: null })
  const [error, setError] = useState<string | null>(null)
  const finished = useRef(false)
  const runStart = useRef<number | null>(null)
  const sawRunning = useRef(false) // 이 화면에서 실행을 지켜본 경우만 방금 돌린 종류의 결과로 바꾼다(탭을 다시 열 때 옛 결과로 덮지 않게)

  // 새 상태를 반영한다. 이 화면에서 실행을 지켜본 뒤 끝났을 때만 방금 돌린 종류의 결과를 불러온다.
  const apply = useCallback(
    (s: EvalStatus) => {
      const sameRun = (s.started_at ?? null) === runStart.current
      // 이 화면이 지켜보는 실행이 정해졌는데 다른 실행의 상태(시작 직후 늦게 온 이전 실행의 'done')가 오면 무시한다
      if (s.state !== 'running' && runStart.current !== null && !sameRun) return
      setStatus(s)
      if (s.state === 'running') {
        sawRunning.current = true
        runStart.current = s.started_at ?? null // 이 작업이 어느 실행인지 기억한다
      }
      // 이전 실행이 남긴 'done' 상태가 늦게 도착해도 새 실행의 완료로 착각하지 않도록 시작 시각이 같을 때만 끝난 것으로 본다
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

  // 서버가 웹소켓으로 밀어 주는 상태를 그대로 쓴다. 연결이 없을 때만 진행 중에 1초마다 직접 물어본다.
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

  // 모델을 바꾼 직후 예상이 새로 오기 전에는 시작하지 못하게 한다(옛 예상 기준으로 확인 없이 유료 호출이 나가는 것을 막는다)
  const fresh =
    estimate != null && (health == null || (estimate.mode === health.llm.mode && estimate.model === health.llm.model))

  const start = async () => {
    if (!estimate || !fresh) return
    if (estimate.mode !== 'fake') {
      // 실제 모델 호출은 돈이 들 수 있으므로 매번 확인한다(Gemini 는 무료 등급이면 0원, 유료 키면 과금)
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
    sawRunning.current = false // 시작 응답 전에 도착한 이전 실행의 'done' 을 새 실행의 완료로 착각하지 않게 한다
    runStart.current = null
    try {
      apply(await api<EvalStatus>('/api/eval/start', {})) // 시작이 받아들여진 뒤에만 반영한다(거절되면 예외로 건너뜀)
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
