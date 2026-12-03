import { useState } from 'react'
import { api } from './api'
import type { JudgedAnswer } from './AnswerBubble'
import { AnswerList } from './AnswerList'
import { ErrorBanner } from './ErrorBanner'
import { useAllStagesText } from './useStages'

interface Asked {
  answerable: boolean | null
  answers: JudgedAnswer[]
}

/** 레슨 안 질문 칸. 이 단계와 앞 단계만 나란히 보인다. */
export function TryIt({
  stage,
  questions,
  onCompareAll,
}: {
  stage: number
  questions: string[]
  onCompareAll: (q: string) => void
}) {
  const allStages = useAllStagesText()
  const [asked, setAsked] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, Asked>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shown = stage === 0 ? [0] : [stage - 1, stage]

  const ask = async (q: string) => {
    setAsked(q)
    setError(null)
    if (results[`${stage}|${q}`]) return
    setBusy(true)
    try {
      const r = await api<Asked & { question: string }>('/api/ask', { question: q, stages: shown })
      setResults((prev) => ({ ...prev, [`${stage}|${q}`]: r }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const result = asked ? results[`${stage}|${asked}`] : undefined
  return (
    <div className="tryit">
      <div className="tries">
        {questions.map((q) => (
          <button key={q} className={q === asked ? 'chip on' : 'chip'} disabled={busy} onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>
      {busy && <p className="muted small">답을 받는 중…</p>}
      <ErrorBanner>{error}</ErrorBanner>
      {result && asked && (
        <>
          <p className="muted small">
            {stage === 0 ? '문서 없이 묻기(단계 0)' : `앞 단계(${shown[0]})와 이번 단계(${shown[1]})를 비교합니다.`}
          </p>
          <AnswerList answers={result.answers} answerable={result.answerable} />
          <button className="link" onClick={() => onCompareAll(asked)}>
            {allStages} 비교해 보기 →
          </button>
        </>
      )}
    </div>
  )
}
