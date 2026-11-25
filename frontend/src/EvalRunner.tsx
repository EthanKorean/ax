import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Health } from './types'

interface Estimate {
  calls: number
  cost_usd: number | null
  mode: 'claude' | 'gemini' | 'fake'
  model: string
  questions: number
  stages: number
}
interface Status {
  state: 'idle' | 'running' | 'done' | 'error' | 'cancelled'
  done: number
  total: number
  message: string
}

const won = (usd: number | null) => (usd == null ? '알 수 없음' : `약 $${usd.toFixed(2)}`)

/** 평가를 화면에서 실행한다. 모델이 바뀔 수 있어 예상을 새로 받아 오고, 돈이 드는 경우 확인을 받는다. */
export function EvalRunner({ health, onDone }: { health: Health | null; onDone: () => void }) {
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [status, setStatus] = useState<Status>({ state: 'idle', done: 0, total: 0, message: '' })
  const [error, setError] = useState<string | null>(null)
  const finished = useRef(false)

  const refreshStatus = useCallback(
    () =>
      api<Status>('/api/eval/status')
        .then((s) => {
          setStatus(s)
          if (s.state === 'done' && !finished.current) {
            finished.current = true
            onDone()
          }
        })
        .catch(() => undefined),
    [onDone],
  )

  // 진행 중이면 1초마다 상태를 읽는다(다른 탭에 다녀와도 이어서 보인다)
  useEffect(() => {
    refreshStatus()
  }, [refreshStatus])
  useEffect(() => {
    if (status.state !== 'running') return
    const t = setInterval(refreshStatus, 1000)
    return () => clearInterval(t)
  }, [status.state, refreshStatus])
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
    if (estimate.mode === 'claude') {
      const ok = window.confirm(
        `실제 Claude 를 ${estimate.calls}회 호출합니다. 예상 비용 ${won(estimate.cost_usd)}. 실행할까요?`,
      )
      if (!ok) return
    }
    setError(null)
    finished.current = false
    try {
      setStatus(await api<Status>('/api/eval/start', {}))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const cancel = async () => {
    try {
      setStatus(await api<Status>('/api/eval/cancel', {}))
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
