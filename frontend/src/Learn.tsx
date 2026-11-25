import { useEffect, useState } from 'react'
import { api } from './api'
import { Markdown } from './Markdown'
import type { Lesson } from './types'

const STAGE_SHORT = ['LLM만', '기본 RAG', '구조 청킹', '질의 확장', '근거 기반']

export function Learn({ onTry, onGo }: { onTry: (q: string) => void; onGo: (t: 'eval') => void }) {
  const [lessons, setLessons] = useState<Lesson[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [cur, setCur] = useState(() => {
    try {
      return Number(sessionStorage.getItem('ax-lesson') ?? 0) || 0
    } catch {
      return 0
    }
  })

  useEffect(() => {
    api<Lesson[]>('/api/lessons')
      .then((l) => setLessons(l))
      .catch((e: Error) => setErr(e.message))
  }, [])
  const pick = (i: number) => {
    setCur(i)
    try {
      sessionStorage.setItem('ax-lesson', String(i))
    } catch {
      /* 저장 못 해도 동작에는 영향 없음 */
    }
    window.scrollTo({ top: 0 })
  }

  if (err) return <p className="muted">{err}</p>
  if (!lessons) return <p className="muted">불러오는 중…</p>
  if (!lessons.length) return <p className="muted">레슨이 없습니다.</p>
  const idx = Math.min(cur, lessons.length - 1) // 저장된 번호가 레슨 수보다 크면(레슨이 줄었을 때) 마지막으로 맞춘다
  const lesson = lessons[idx]

  return (
    <div className="learn">
      <aside aria-label="학습 경로">
        <ol className="path">
          {lessons.map((l, i) => (
            <li key={l.id}>
              <button
                className={i === idx ? 'step on' : 'step'}
                onClick={() => pick(i)}
                aria-current={i === idx ? 'step' : undefined}
              >
                <span className="dot">{l.stage != null ? l.stage : '★'}</span>
                <span className="meta">
                  <b>{l.stage != null ? STAGE_SHORT[l.stage] : '정리'}</b>
                  <small>{l.duration}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="hint">한 번에 하나만 바꾸고, 같은 질문 세트로 전후를 잰다.</p>
      </aside>

      <article>
        <h2>{lesson.title}</h2>
        {lesson.sections.map((s) => (
          <section key={s.title} className={s.title === '직접 해 보기' ? 'sec try' : 'sec'}>
            <h3>{s.title}</h3>
            <Markdown text={s.body} />
            {s.title === '직접 해 보기' && lesson.try_questions.length > 0 && (
              <div className="tries">
                {lesson.try_questions.map((q) => (
                  <button key={q} className="chip" onClick={() => onTry(q)}>
                    비교 화면에서 묻기 · {q}
                  </button>
                ))}
              </div>
            )}
            {s.title === '결과 읽는 법' && (
              <button className="link" onClick={() => onGo('eval')}>
                평가 화면 열기 →
              </button>
            )}
          </section>
        ))}
        <div className="pager">
          <button disabled={idx === 0} onClick={() => pick(idx - 1)}>
            ← 이전
          </button>
          <button className="primary" disabled={idx >= lessons.length - 1} onClick={() => pick(idx + 1)}>
            다음 레슨 →
          </button>
        </div>
      </article>
    </div>
  )
}
