import { useState } from 'react'
import { ExpandedQueries } from './ExpandedQueries'
import { num } from './format'
import type { QResult, StageRun } from './types'

export const isGood = (r: QResult) => r.outcome === 'correct' || (!r.answerable && r.outcome === 'abstained')
const OUTCOME: Record<QResult['outcome'], string> = {
  correct: '정답',
  abstained: '모른다고 함',
  wrong: '틀린 답 단정',
  hallucinated: '지어냄',
  error: '오류',
}

/** 선택한 단계의 질문별 결과와 보기 필터. */
export function QuestionList({ cur, prevName }: { cur: StageRun; prevName?: string }) {
  const [filter, setFilter] = useState<'all' | 'bad' | 'fixed' | 'regressed'>('bad')
  const fixed = new Set(cur.diff_from_previous?.fixed ?? [])
  const regressed = new Set(cur.diff_from_previous?.regressed ?? [])
  const shown = cur.id === 0 && (filter === 'fixed' || filter === 'regressed') ? 'bad' : filter // 0단계는 비교 대상 없음
  const rows = cur.results.filter((r) =>
    shown === 'all' ? true : shown === 'bad' ? !isGood(r) : shown === 'fixed' ? fixed.has(r.qid) : regressed.has(r.qid),
  )
  return (
    <>
      <h2>
        질문별 결과 · 단계 {cur.id} {cur.name}
      </h2>
      <p className="muted small">
        {cur.summary}. 호출 {num(cur.metrics.llm_calls)}회, 토큰 {num(cur.metrics.input_tokens)}→
        {num(cur.metrics.output_tokens)}.
      </p>
      <div className="filters" role="group" aria-label="질문 보기">
        {(
          [
            ['bad', '틀린 것'],
            ['fixed', prevName ? `앞 단계(${prevName}) 대비 고쳐진 것 (${fixed.size})` : '고쳐진 것'],
            ['regressed', `새로 틀린 것 (${regressed.size})`],
            ['all', '전부'],
          ] as const
        )
          .filter(([k]) => cur.id > 0 || (k !== 'fixed' && k !== 'regressed'))
          .map(([k, label]) => (
            <button key={k} className={shown === k ? 'chip on' : 'chip'} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
      </div>
      {rows.length === 0 && <p className="muted">해당하는 질문이 없습니다.</p>}
      <ul className="qlist">
        {rows.map((r) => (
          <li key={r.qid}>
            <details>
              <summary>
                <span className={isGood(r) ? 'out good' : 'out bad'}>{OUTCOME[r.outcome]}</span>
                <span className="qtext">{r.question}</span>
                <small>{r.category}</small>
              </summary>
              <div className="qbody">
                {r.error ? <p className="err">{r.error}</p> : <p className="answer">{r.answer || '(빈 답변)'}</p>}
                <ExpandedQueries queries={r.queries} />
                {r.gated && <p className="tag">검색 점수가 낮아 답변 호출 생략</p>}
                {r.trap_hit && <p className="tag">함정 문구 포함(일반 상식·구버전 값)</p>}
                {r.sources.length > 0 && (
                  <p className="muted small">
                    근거:{' '}
                    {r.sources
                      .map(
                        (s) => `[${s.n}] ${s.doc_title}${s.heading ? ' › ' + s.heading : ''}${s.cited ? ' ✔인용' : ''}`,
                      )
                      .join(' / ')}
                  </p>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  )
}
