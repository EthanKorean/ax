import { useEffect, useRef, useState } from 'react'
import type { Prefill } from './App'
import { api } from './api'
import { ms, num } from './format'
import { useStages } from './useStages'
import type { AnswerOk, AskAnswer, Health, Question, StageInfo } from './types'

export function Compare({
  prefill,
  onConsume,
  health,
}: {
  prefill: Prefill | null
  onConsume: () => void
  health: Health | null
}) {
  const stages = useStages()
  const [samples, setSamples] = useState<Question[]>([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [answers, setAnswers] = useState<AskAnswer[] | null>(null)
  const [asked, setAsked] = useState('')
  const seq = useRef(0)
  const used = useRef(0) // 이미 처리한 prefill.nonce(StrictMode 가 효과를 두 번 돌려도 한 번만 묻는다)

  useEffect(() => {
    api<Question[]>('/api/questions')
      .then((qs) => {
        const pick = (id: string) => qs.find((q) => q.id === id)
        setSamples(['q01', 'q15', 'q36', 'q37', 'u01', 'u10'].map(pick).filter((q): q is Question => !!q))
      })
      .catch(() => undefined)
  }, [])

  const ask = async (q: string) => {
    const text = q.trim()
    if (!text) return
    const mine = ++seq.current
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ question: string; answers: AskAnswer[] }>('/api/ask', { question: text })
      if (mine !== seq.current) return
      setAnswers(r.answers)
      setAsked(r.question)
    } catch (e) {
      if (mine === seq.current) setError((e as Error).message)
    } finally {
      if (mine === seq.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (!prefill || used.current === prefill.nonce) return
    used.current = prefill.nonce
    setQuestion(prefill.question)
    void ask(prefill.question)
    onConsume() // 다른 탭에 다녀와 다시 열렸을 때 지난 질문을 또 보내(비용) 입력을 덮어쓰지 않도록 비운다
    /* eslint-disable-next-line */
  }, [prefill])

  return (
    <div className="compare">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void ask(question)
        }}
        className="askbox"
      >
        <label htmlFor="q">같은 질문을 5단계 모두에 물어보고, 답을 나란히 비교합니다</label>
        <div className="row">
          <input
            id="q"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="예: 입사 첫해에는 연차가 며칠 부여되나요?"
          />
          <button className="primary" disabled={busy || !question.trim()}>
            {busy ? '묻는 중…' : '물어보기'}
          </button>
        </div>
        <div className="chips" aria-label="예시 질문">
          {samples.map((s) => (
            <button
              type="button"
              key={s.id}
              className="chip"
              disabled={busy}
              onClick={() => {
                setQuestion(s.question)
                void ask(s.question)
              }}
            >
              {s.question}
            </button>
          ))}
        </div>
        {health?.llm.mode === 'claude' && (
          <p className="muted small">
            실제 Claude 를 호출하므로 질문마다 비용이 듭니다(모델 {health.llm.model}). 같은 질문은 저장된 답을 바로 보여
            줍니다.
          </p>
        )}
        {health?.llm.mode === 'gemini' && (
          <p className="muted small">
            실제 Gemini 를 호출합니다(모델 {health.llm.model}). 무료 등급은 분당·일일 요청 한도가 있어 느리거나 잠시
            막힐 수 있습니다. 같은 질문은 저장된 답을 바로 보여 줍니다.
          </p>
        )}
      </form>

      {error && (
        <div className="banner bad" role="alert">
          {error}
        </div>
      )}
      {answers && (
        <>
          <h2 className="asked">“{asked}”</h2>
          <div className="cols">
            {answers.map((a) => (
              <StageCard key={a.stage} a={a} info={stages.find((s) => s.id === a.stage)} />
            ))}
          </div>
        </>
      )}
      {!answers && !error && (
        <p className="muted empty">
          질문을 입력하거나 예시를 눌러 보세요. 단계가 올라갈수록 답이 어떻게 달라지는지 나란히 보입니다.
        </p>
      )}
    </div>
  )
}

function StageCard({ a, info }: { a: AskAnswer; info?: StageInfo }) {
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
      {ok.queries.length > 1 && (
        <p className="queries">
          <b>확장된 검색어</b> {ok.queries.slice(1).join(' · ')}
        </p>
      )}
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
