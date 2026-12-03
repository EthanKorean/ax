import { ms, pct, usd } from './format'
import { isGood } from './QuestionList'
import type { EvalRun, Metrics, StageRun } from './types'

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
    label: '비용',
    fmt: usd,
    better: 'down',
    unit: 'raw',
    hint: '토큰으로 추정한 비용(모델 가격표 기준)',
  },
]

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
  if (/^[^1-9]*$/.test(body)) return null // 반올림해 0 이면 숨김
  const text = `${sign}${body}`
  return <small className={good ? 'delta good' : 'delta bad'}>{text}</small>
}

export function MetricsTable({ run, cur, onSelect }: { run: EvalRun; cur: StageRun; onSelect: (id: number) => void }) {
  return (
    <>
      <h2>단계별 전후 비교</h2>
      <p className="muted small">
        숫자 옆 작은 글씨는 바로 앞 단계와의 차이예요(초록은 좋아짐, 빨강은 나빠짐). 지표 이름에 마우스를 올리면 뜻이
        나옵니다. 질문이 {run.questions}개뿐이라 1~2문항 차이는 우연일 수도 있어요.
      </p>
      <div className="scroll">
        <table className="metrics">
          <thead>
            <tr>
              <th>단계</th>
              {COLS.map((c) => (
                <th key={c.key} title={c.hint}>
                  {c.label}
                  {c.key === 'cost_usd' && `(${run.questions}문항)`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {run.stages.map((s, i) => (
              <tr key={s.id} className={s.id === cur.id ? 'on' : ''} onClick={() => onSelect(s.id)}>
                <th scope="row">
                  <button className="rowbtn" onClick={() => onSelect(s.id)}>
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
    </>
  )
}

export function CategoryTable({ run, cur }: { run: EvalRun; cur: StageRun }) {
  const cats = Array.from(new Set(run.stages[0].results.map((r) => r.category)))
  const catAcc = (s: StageRun, c: string) => {
    const rs = s.results.filter((r) => r.category === c && r.outcome !== 'error') // 오류 제외
    return rs.length ? rs.filter(isGood).length / rs.length : null
  }
  return (
    <>
      <h2>질문 유형별 정답률</h2>
      <p className="muted small">
        ‘규정에 없음’은 “확인되지 않는다”고 답해야 정답이에요. 단계마다 노린 유형에서 실제로 점수가 올랐는지 보세요.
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
    </>
  )
}
