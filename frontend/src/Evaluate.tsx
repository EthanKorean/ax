import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError } from './api'
import { EvalRunner } from './EvalRunner'
import { ms, num, pct, usd } from './format'
import type { EvalRun, EvalStatus, Health, Metrics, QResult, StageRun } from './types'

type Key = keyof Metrics
interface Col {
  key: Key
  label: string
  fmt: (v: number | null) => string
  better: 'up' | 'down'
  unit: 'pt' | 'raw'
  hint: string
}
const COLS: Col[] = [
  { key: 'accuracy', label: '정답률', fmt: pct, better: 'up', unit: 'pt', hint: '규정에 답이 있는 질문을 맞힌 비율' },
  {
    key: 'hallucination_rate',
    label: '할루시네이션 비율',
    fmt: pct,
    better: 'down',
    unit: 'pt',
    hint: '틀린 답을 단정했거나 없는 내용을 지어낸 비율(전체 질문 기준)',
  },
  {
    key: 'abstain_accuracy',
    label: '없음 판단',
    fmt: pct,
    better: 'up',
    unit: 'pt',
    hint: '규정에 없는 질문에 “확인되지 않는다”고 맞게 답한 비율',
  },
  {
    key: 'hit_at_3',
    label: '검색 hit@3',
    fmt: pct,
    better: 'up',
    unit: 'pt',
    hint: '정답 근거가 검색 결과 상위 3개 안에 있는 비율',
  },
  {
    key: 'mrr',
    label: 'MRR',
    fmt: (v) => (v == null ? '–' : v.toFixed(2)),
    better: 'up',
    unit: 'raw',
    hint: '정답 근거가 얼마나 앞에 있는지(1에 가까울수록 좋음)',
  },
  {
    key: 'citation_precision',
    label: '인용 정확도',
    fmt: pct,
    better: 'up',
    unit: 'pt',
    hint: '붙인 출처가 정말 정답 근거인 비율(4단계만)',
  },
  {
    key: 'latency_mean_ms',
    label: '평균 지연',
    fmt: ms,
    better: 'down',
    unit: 'raw',
    hint: '질문 하나에 걸린 평균 시간',
  },
  {
    key: 'cost_usd',
    label: '비용(51문항)',
    fmt: usd,
    better: 'down',
    unit: 'raw',
    hint: '토큰으로 추정한 비용(모델 가격표 기준)',
  },
]

const isGood = (r: QResult) => r.outcome === 'correct' || (!r.answerable && r.outcome === 'abstained')
const OUTCOME: Record<QResult['outcome'], string> = {
  correct: '정답',
  abstained: '모른다고 함',
  wrong: '틀린 답 단정',
  hallucinated: '지어냄',
  error: '오류',
}

function Delta({ col, cur, prev }: { col: Col; cur: number | null; prev: number | null }) {
  if (cur == null || prev == null || cur === prev) return null
  const d = cur - prev
  const good = col.better === 'up' ? d > 0 : d < 0
  const sign = d > 0 ? '+' : '-',
    abs = Math.abs(d)
  const body =
    col.unit === 'pt'
      ? `${Math.round(abs * 100)}p`
      : col.key === 'mrr'
        ? abs.toFixed(2)
        : col.key === 'cost_usd'
          ? usd(abs)
          : col.key === 'latency_mean_ms'
            ? ms(Math.round(abs))
            : String(Math.round(abs))
  if (/^[^1-9]*$/.test(body)) return null // 반올림하면 차이가 0(+0p)이라 보여 주지 않는다
  const text = `${sign}${body}`
  return <small className={good ? 'delta good' : 'delta bad'}>{text}</small>
}

/** 이 탭이 무엇을 평가하는지 처음 온 사람도 알 수 있게 설명한다. */
function EvalIntro({ questions }: { questions?: number }) {
  return (
    <div className="evalintro">
      <h2>평가: 5단계를 한눈에 비교</h2>
      <p>
        규정집에 답이 있는 질문과 없는 질문, 합쳐서 {questions ? `${questions}개를` : '여러 개를'}{' '}
        <b>5단계 모두에 똑같이 물어보고</b>, 각 답이 맞았는지 자동으로 채점한 결과를 모아 보여 줍니다. 단계마다 정답률과
        할루시네이션 비율이 어떻게 달라졌는지 표로 비교합니다.
      </p>
      <p className="muted small">
        매번 실행하는 화면이 아닙니다. 한 번 실행하면 결과가 저장되어 계속 보이고, 모델을 바꾸거나 단계를 고쳤을 때만
        다시 실행하면 됩니다. 채점은 질문마다 정해 둔 '꼭 들어가야 할 말'과 '들어가면 틀린 말'이 답에 있는지로 합니다.
      </p>
    </div>
  )
}

export function Evaluate({ health, liveEval }: { health: Health | null; liveEval?: EvalStatus | null }) {
  const [run, setRun] = useState<EvalRun | null>(null)
  const [empty, setEmpty] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [stage, setStage] = useState(4)
  const [filter, setFilter] = useState<'all' | 'bad' | 'fixed' | 'regressed'>('bad')

  const load = useCallback((mode?: string) => {
    api<EvalRun>(mode ? `/api/eval/latest?mode=${encodeURIComponent(mode)}` : '/api/eval/latest')
      .then((r) => {
        setRun(r)
        setEmpty(false)
        setErr(null)
      })
      .catch((e: Error) => {
        if (e instanceof ApiError && e.status === 404) setEmpty(true)
        else setErr(e.message)
      })
  }, [])
  useEffect(() => load(), [load])

  const cats = useMemo(() => {
    if (!run) return []
    return Array.from(new Set(run.stages[0].results.map((r) => r.category)))
  }, [run])

  if (err) return <p className="muted">{err}</p>
  if (empty)
    return (
      <div className="eval">
        <EvalIntro questions={health?.questions} />
        <h2>아직 평가 결과가 없습니다</h2>
        <EvalRunner health={health} live={liveEval} onDone={load} />
      </div>
    )
  if (!run) return <p className="muted">불러오는 중…</p>

  const cur: StageRun = run.stages.find((s) => s.id === stage) ?? run.stages[run.stages.length - 1]
  const fixed = new Set(cur.diff_from_previous?.fixed ?? [])
  const regressed = new Set(cur.diff_from_previous?.regressed ?? [])
  const shown = cur.id === 0 && (filter === 'fixed' || filter === 'regressed') ? 'bad' : filter // 0단계에는 '고쳐진/새로 틀린' 보기가 없다
  const rows = cur.results.filter((r) =>
    shown === 'all' ? true : shown === 'bad' ? !isGood(r) : shown === 'fixed' ? fixed.has(r.qid) : regressed.has(r.qid),
  )
  const catAcc = (s: StageRun, c: string) => {
    const rs = s.results.filter((r) => r.category === c && r.outcome !== 'error') // 표의 지표처럼 오류는 뺀다
    return rs.length ? rs.filter(isGood).length / rs.length : null
  }
  const prevName = run.stages.find((s) => s.id === cur.id - 1)?.name

  return (
    <div className="eval">
      <EvalIntro questions={run.questions} />
      <details className="rerun">
        <summary>다시 평가하기(모델이나 단계를 바꿨을 때만)</summary>
        <EvalRunner health={health} live={liveEval} onDone={load} />
      </details>
      {run.mode === 'fake' && (
        <div className="banner warn">
          이 결과는 <b>시연용 가짜 AI</b>로 만든 것입니다. 실제 AI 성능이 아닙니다.
        </div>
      )}
      <p className="muted small">
        {run.mode === 'claude'
          ? `모델 ${run.model} · effort ${run.effort}`
          : run.mode === 'gemini'
            ? `Gemini 모델 ${run.model}`
            : '가짜 LLM'}{' '}
        · 질문 {run.questions}개 · 문서 {run.corpus.documents}개 · 상위 {run.top_k}개 조각 ·{' '}
        {new Date(run.created_at).toLocaleString('ko-KR')}
      </p>

      <h2>단계별 전후 비교</h2>
      <p className="muted small">
        작은 글씨는 바로 앞 단계와의 차이입니다(초록=좋아짐, 빨강=나빠짐). 지표 이름에 마우스를 올리면 뜻이 보입니다.
        표본이 51개라 1~2문항 차이는 우연일 수 있습니다.
      </p>
      <div className="scroll">
        <table className="metrics">
          <thead>
            <tr>
              <th>단계</th>
              {COLS.map((c) => (
                <th key={c.key} title={c.hint}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {run.stages.map((s, i) => (
              <tr key={s.id} className={s.id === cur.id ? 'on' : ''} onClick={() => setStage(s.id)}>
                <th scope="row">
                  <button className="rowbtn" onClick={() => setStage(s.id)}>
                    {s.id} {s.name}
                  </button>
                </th>
                {COLS.map((c) => {
                  const v = s.metrics[c.key] as number | null
                  const p = i > 0 ? (run.stages[i - 1].metrics[c.key] as number | null) : null
                  return (
                    <td key={c.key}>
                      {c.fmt(v)}
                      <Delta col={c} cur={v} prev={p} />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>질문 유형별 정답률</h2>
      <p className="muted small">
        ‘규정에 없음’은 “확인되지 않는다”고 답해야 정답입니다. 각 단계가 겨냥한 유형에서 올랐는지 보세요.
      </p>
      <div className="scroll">
        <table className="metrics cat">
          <thead>
            <tr>
              <th>유형</th>
              {run.stages.map((s) => (
                <th key={s.id}>
                  {s.id} {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c}>
                <th scope="row">
                  {c} <small>({cur.results.filter((r) => r.category === c).length})</small>
                </th>
                {run.stages.map((s, i) => {
                  const v = catAcc(s, c),
                    p = i > 0 ? catAcc(run.stages[i - 1], c) : null
                  return (
                    <td key={s.id}>
                      {pct(v)}
                      <Delta col={COLS[0]} cur={v} prev={p} />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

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
                {r.queries.length > 1 && (
                  <p className="queries">
                    <b>확장된 검색어</b> {r.queries.slice(1).join(' · ')}
                  </p>
                )}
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
    </div>
  )
}
