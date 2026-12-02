import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import type { DocInfo, Question } from './types'
import { useStages } from './useStages'

export type Fact = 'stages' | 'docs' | 'questions'

/** 홈의 숫자 칩(5단계·규정 문서·질문)을 눌렀을 때 팝업에 보여 줄 내용. 모두 서버 데이터를 그대로 읽는다. */
export function FactDetails({ fact, onOpenTab }: { fact: Fact; onOpenTab: (tab: 'docs' | 'eval') => void }) {
  if (fact === 'stages') return <StagesDetail />
  if (fact === 'docs') return <DocsDetail onOpenTab={onOpenTab} />
  return <QuestionsDetail onOpenTab={onOpenTab} />
}

function StagesDetail() {
  const stages = useStages()
  return (
    <>
      <p className="muted small">단계마다 한 가지씩만 바꿉니다. 단, 4단계는 여러 장치를 한꺼번에 넣은 예외예요.</p>
      <ol className="fact-list">
        {stages.map((s) => (
          <li key={s.id}>
            <b>
              단계 {s.id} · {s.name}
            </b>
            <span className="muted"> {s.summary}</span>
          </li>
        ))}
      </ol>
    </>
  )
}

function DocsDetail({ onOpenTab }: { onOpenTab: (tab: 'docs') => void }) {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    api<DocInfo[]>('/api/docs')
      .then(setDocs)
      .catch((e: Error) => setErr(e.message))
  }, [])
  if (err) return <p className="banner bad">{err}</p>
  if (!docs) return <p className="muted">불러오는 중…</p>
  return (
    <>
      <p className="muted small">AI가 참고하는 가상 회사의 규정집이에요. 폐기된 옛 규정도 일부러 섞어 두었습니다.</p>
      <ul className="fact-list">
        {docs.map((d) => (
          <li key={d.id}>
            {d.title} {!d.active && <span className="tag">폐기</span>}
          </li>
        ))}
      </ul>
      <button className="link" onClick={() => onOpenTab('docs')}>
        문서 탭에서 내용 보기 →
      </button>
    </>
  )
}

function QuestionsDetail({ onOpenTab }: { onOpenTab: (tab: 'eval') => void }) {
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    api<Question[]>('/api/questions')
      .then(setQuestions)
      .catch((e: Error) => setErr(e.message))
  }, [])
  // 유형별 개수와 예시 질문 하나씩
  const groups = useMemo(() => {
    const by = new Map<string, Question[]>()
    ;(questions ?? []).forEach((q) => by.set(q.category, [...(by.get(q.category) ?? []), q]))
    return [...by.entries()]
  }, [questions])
  if (err) return <p className="banner bad">{err}</p>
  if (!questions) return <p className="muted">불러오는 중…</p>
  const none = questions.filter((q) => !q.answerable).length
  return (
    <>
      <p className="muted small">
        모든 단계에 똑같이 던지는 평가용 질문이에요. 규정에 답이 있는 질문 {questions.length - none}개와, 규정에
        없어서 "모른다"고 답해야 맞는 질문 {none}개가 섞여 있습니다.
      </p>
      <ul className="fact-list">
        {groups.map(([category, qs]) => (
          <li key={category}>
            <b>
              {category} ({qs.length})
            </b>
            <span className="muted"> 예: {qs[0].question}</span>
          </li>
        ))}
      </ul>
      <button className="link" onClick={() => onOpenTab('eval')}>
        평가 탭에서 질문별 결과 보기 →
      </button>
    </>
  )
}
