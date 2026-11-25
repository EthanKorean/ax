import { useState } from 'react'
import { api } from './api'
import { AnswerBubble, type JudgedAnswer } from './AnswerBubble'
import { useStages } from './useStages'

interface Asked {
  answerable: boolean | null
  answers: JudgedAnswer[]
}

/** 레슨 안에서 바로 물어보는 칸. 이 레슨의 단계와 바로 앞 단계 두 개만 나란히 보여 준다(처음부터 5단계를 다 보면 헷갈린다). */
export function TryIt({
  stage,
  questions,
  onCompareAll,
}: {
  stage: number
  questions: string[]
  onCompareAll: (q: string) => void
}) {
  const stages = useStages()
  const [asked, setAsked] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, Asked>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shown = stage === 0 ? [0] : [stage - 1, stage]

  const ask = async (q: string) => {
    setAsked(q)
    setError(null)
    if (results[`${stage}|${q}`]) return // 이미 물어본 질문은 다시 부르지 않는다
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
      {error && (
        <p className="banner bad" role="alert">
          {error}
        </p>
      )}
      {result && asked && (
        <>
          <p className="muted small">
            {stage === 0 ? '문서 없이 묻기(단계 0)' : `앞 단계(${shown[0]})와 이번 단계(${shown[1]})를 비교합니다.`}
          </p>
          <div className="sc-answers">
            {result.answers.map((a) => (
              <AnswerBubble
                key={a.stage}
                a={a}
                stage={stages.find((s) => s.id === a.stage)}
                answerable={result.answerable}
              />
            ))}
          </div>
          <button className="link" onClick={() => onCompareAll(asked)}>
            5단계 모두 비교해 보기 →
          </button>
        </>
      )}
    </div>
  )
}
