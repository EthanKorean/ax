import { useEffect, useState } from 'react'
import { api } from './api'
import { AnswerBubble } from './AnswerBubble'
import { useCompany, withCompany } from './CompanyName'
import { useStages } from './useStages'
import type { Scenario, SceneResult } from './types'

export function Scenarios({ onCompare }: { onCompare: (question: string) => void }) {
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const stages = useStages()
  const company = useCompany()
  const [idx, setIdx] = useState(0)
  const [results, setResults] = useState<Record<string, SceneResult>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<Scenario[]>('/api/scenarios')
      .then((sc) => setScenario(sc[0] ?? null))
      .catch((e: Error) => setError(e.message))
  }, [])

  if (error && !scenario) return <p className="muted">{error}</p>
  if (!scenario) return <p className="muted">불러오는 중…</p>

  const scene = scenario.scenes[idx]
  const result = results[scene.id]

  const ask = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await api<SceneResult>('/api/scenes/ask', { scenario_id: scenario.id, scene_id: scene.id })
      setResults((prev) => ({ ...prev, [scene.id]: r }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const go = (i: number) => {
    setIdx(i)
    setError(null)
  }

  return (
    <div className="scenario">
      <h2>{scenario.title}</h2>
      <ul className="sc-intro">
        {scenario.intro.map((t, i) => (
          <li key={`${i}-${t}`}>{withCompany(t, company, (p) => p)}</li>
        ))}
      </ul>

      <ol className="sc-steps" aria-label="장면">
        {scenario.scenes.map((c, i) => (
          <li key={c.id}>
            <button
              className={i === idx ? 'chip on' : 'chip'}
              aria-current={i === idx ? 'step' : undefined}
              onClick={() => go(i)}
            >
              {results[c.id] ? '✓ ' : `${i + 1}. `}
              {c.title}
            </button>
          </li>
        ))}
      </ol>

      <section className="sc-scene" aria-label={scene.title}>
        <div className="bubble story">
          <small>장면 {idx + 1}</small>
          {scene.situation}
        </div>
        <div className="bubble me">
          <small>민준의 질문</small>“{scene.question}”
        </div>
        <ul className="sc-guide" aria-label="가이드">
          <li>
            <b>문제</b> {scene.stuck}
          </li>
          <li>
            <b>바꾼 것</b>
            <ul>
              {scene.changed.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </li>
          <li>
            <b>눈여겨볼 점</b> {scene.watch}
          </li>
        </ul>
        {!result && (
          <>
            <button className="primary" disabled={busy} onClick={ask}>
              {busy ? '챗봇이 답하는 중…' : `챗봇에게 물어보기 (단계 ${scene.stages.join(' vs ')})`}
            </button>
          </>
        )}
        {error && (
          <p className="banner bad" role="alert">
            {error}
          </p>
        )}

        {result && (
          <>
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
            <div className="sc-expected">
              <b>정답은</b> {scene.expected}
            </div>
            <div className="sc-actions">
              <button onClick={() => onCompare(result.question)}>5단계 모두 비교해 보기</button>
              {idx < scenario.scenes.length - 1 ? (
                <button className="primary" onClick={() => go(idx + 1)}>
                  다음 장면 →
                </button>
              ) : (
                <span className="muted small">마지막 장면이에요. 질문 전체 결과는 평가 탭에서 볼 수 있습니다.</span>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
