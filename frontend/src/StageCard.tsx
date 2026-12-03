import { useState } from 'react'
import { ExpandedQueries } from './ExpandedQueries'
import { ms, num } from './format'
import type { AnswerOk, AskAnswer, StageInfo } from './types'

export function StageCard({ a, info }: { a: AskAnswer; info?: StageInfo }) {
  const [open, setOpen] = useState(false)
  const title = (
    <header>
      <span className="badge">단계 {a.stage}</span>
      <h3>{info?.name ?? ''}</h3>
    </header>
  )
  if (!a.ok)
    return (
      <section className="card err" data-stage={a.stage}>
        {title}
        <p>{a.error}</p>
      </section>
    )
  const ok: AnswerOk = a
  return (
    <section className="card" data-stage={ok.stage}>
      {title}
      <p className="sum">{info?.summary}</p>
      <ExpandedQueries queries={ok.queries} />
      <div className="answer">
        {ok.refused ? <em>모델의 안전 장치가 이 질문을 거절했습니다.</em> : ok.answer || <em>(빈 답변)</em>}
      </div>
      <div className="tags">
        {ok.gated && <span className="tag">검색 점수가 낮아 답하지 않음</span>}
        {ok.abstained && !ok.gated && <span className="tag">모른다고 답함</span>}
        {ok.cached && <span className="tag">저장된 답</span>}
      </div>
      <dl className="stats">
        <div>
          <dt>걸린 시간</dt>
          <dd>{ms(ok.latency_ms)}</dd>
        </div>
        <div>
          <dt>AI 호출</dt>
          <dd>{ok.llm_calls}회</dd>
        </div>
        <div>
          <dt>사용량(토큰)</dt>
          <dd>
            {num(ok.input_tokens)}→{num(ok.output_tokens)}
          </dd>
        </div>
      </dl>
      {ok.sources.length > 0 && (
        <>
          <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '근거 접기' : `붙인 근거 ${ok.sources.length}개 보기`}
          </button>
          {open && (
            <ol className="sources">
              {ok.sources.map((s) => (
                <li key={s.chunk_id} className={s.cited ? 'cited' : ''}>
                  <div className="shead">
                    <b>[{s.n}]</b> {s.doc_title}
                    {s.heading && ` › ${s.heading}`}
                    {s.cited && <span className="tag ok">답에서 인용함</span>}
                    <small> 점수 {s.score}</small>
                  </div>
                  <pre>{s.text}</pre>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}
