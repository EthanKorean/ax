import { useEffect, useState } from 'react'
import { api } from './api'
import { LessonView, SectionNav } from './LessonView'
import { termLabel } from './Markdown'
import { useGlossary } from './useGlossary'
import { useStages } from './useStages'
import type { Lesson } from './types'

export function Learn({ onTry, onGo }: { onTry: (q: string) => void; onGo: (t: 'eval') => void }) {
  const stages = useStages()
  const terms = useGlossary()
  const [lessons, setLessons] = useState<Lesson[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  // 순서가 바뀌어도 되게 id 로 기억
  const [curId, setCurId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('ax-lesson-id')
    } catch {
      return null
    }
  })

  useEffect(() => {
    api<Lesson[]>('/api/lessons')
      .then((l) => setLessons(l))
      .catch((e: Error) => setErr(e.message))
  }, [])
  const pick = (i: number) => {
    const id = lessons?.[i]?.id ?? null
    setCurId(id)
    try {
      if (id) sessionStorage.setItem('ax-lesson-id', id)
    } catch {
      /* 저장 못 해도 동작에는 영향 없음 */
    }
    window.scrollTo({ top: 0 })
  }

  if (err) return <p className="muted">{err}</p>
  if (!lessons) return <p className="muted">불러오는 중…</p>
  if (!lessons.length) return <p className="muted">레슨이 없습니다.</p>
  const idx = Math.max(
    0,
    lessons.findIndex((l) => l.id === curId),
  ) // 저장된 레슨이 없어졌으면 첫 레슨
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
                <span className="dot">{l.stage ?? l.badge}</span>
                <span className="meta">
                  <b>{l.stage != null ? (stages.find((s) => s.id === l.stage)?.name ?? '') : l.short || l.title}</b>
                  <small>{l.duration}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
        {terms.length > 0 && (
          <details className="glossary">
            <summary>용어 사전</summary>
            <dl>
              {terms.map((t) => (
                <div key={t.term}>
                  <dt>{termLabel(t)}</dt>
                  <dd>{t.definition}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        <p className="hint">한 번에 하나만 바꾸고, 같은 질문으로 전후를 비교합니다.</p>
      </aside>

      <article>
        <header className="lhead">
          <span className="lbadge">{lesson.stage != null ? `단계 ${lesson.stage}` : lesson.short || '개요'}</span>
          <h2>{lesson.title}</h2>
          <div className="lmeta">
            <span>⏱ {lesson.duration}</span>
            <span>
              {idx + 1} / {lessons.length}
            </span>
          </div>
          <div
            className="lprog"
            role="progressbar"
            aria-label="레슨 진행"
            aria-valuemin={1}
            aria-valuemax={lessons.length}
            aria-valuenow={idx + 1}
          >
            <i style={{ width: `${((idx + 1) / lessons.length) * 100}%` }} />
          </div>
          <SectionNav lesson={lesson} />
        </header>
        <LessonView key={lesson.id} lesson={lesson} terms={terms} onTry={onTry} onGo={onGo} />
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
