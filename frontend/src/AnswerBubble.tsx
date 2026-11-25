import type { AnswerErr, AnswerOk, Outcome, StageInfo } from './types'

/** 정답 판정이 없을 수 있는 답(평가 질문과 다른 문장이면 verdict 가 없다). */
export type JudgedAnswer = (AnswerOk & { verdict?: Outcome }) | AnswerErr

/** 정답 여부를 한눈에 보이는 말로. 정답이 없는 질문(규정에 없음)은 '모른다'가 정답이다. */
function verdictLabel(verdict: Outcome, answerable: boolean): { text: string; tone: 'good' | 'bad' | 'warn' } {
  if (!answerable) {
    return verdict === 'abstained'
      ? { text: '✅ 없다고 정확히 답함', tone: 'good' }
      : { text: '❌ 없는 내용을 지어냄', tone: 'bad' }
  }
  if (verdict === 'correct') return { text: '✅ 정답', tone: 'good' }
  if (verdict === 'abstained') return { text: '🤷 모른다고 답함(안전하지만 도움이 안 됨)', tone: 'warn' }
  return { text: '❌ 틀린 답을 단정함', tone: 'bad' }
}

export function AnswerBubble({
  a,
  stage,
  answerable,
}: {
  a: JudgedAnswer
  stage?: StageInfo
  answerable: boolean | null
}) {
  const head = (
    <div className="sc-stagehead">
      <span className="pill">단계 {a.stage}</span> <b>{stage?.name}</b>
      <span className="muted small"> {stage?.summary}</span>
    </div>
  )
  if (!a.ok) {
    return (
      <div className="sc-answer">
        {head}
        <p className="banner bad" role="alert">
          {a.error}
        </p>
      </div>
    )
  }
  const v = a.refused
    ? { text: '⛔ 모델이 답변을 거절함', tone: 'warn' as const }
    : a.verdict
      ? verdictLabel(a.verdict, answerable !== false)
      : null
  const cited = a.sources.filter((s) => s.cited)
  const extra = a.queries.slice(1).join(' · ') // queries[0] 은 원래 질문이다
  return (
    <div className="sc-answer">
      {head}
      <div className="bubble ai">{a.answer || '(빈 답변)'}</div>
      {v && <span className={`verdict ${v.tone}`}>{v.text}</span>}
      {extra && <p className="muted small">확장된 검색어: {extra}</p>}
      {cited.length > 0 && <p className="muted small">근거: {cited.map((s) => s.doc_title).join(', ')}</p>}
    </div>
  )
}
