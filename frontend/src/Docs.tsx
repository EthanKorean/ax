import { useEffect, useState } from 'react'
import { api } from './api'
import type { DocFull, DocInfo } from './types'

export function Docs({ company }: { company?: string }) {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<DocFull | null>(null)
  const [openErr, setOpenErr] = useState<string | null>(null)

  useEffect(() => {
    api<DocInfo[]>('/api/docs')
      .then(setDocs)
      .catch((e: Error) => setErr(e.message))
  }, [])
  const show = (id: string) =>
    api<DocFull>(`/api/docs/${encodeURIComponent(id)}`)
      .then((d) => {
        setOpen(d)
        setOpenErr(null)
      })
      .catch((e: Error) => setOpenErr(e.message))

  if (err) return <p className="muted">{err}</p>
  if (!docs) return <p className="muted">불러오는 중…</p>
  return (
    <div className="docs">
      <p className="muted">
        AI가 참고하는 가상 회사 ‘{company ?? '…'}’의 규정집입니다(문서 {docs.length}개). 옛 규정(폐기된 2024년판)을
        일부러 섞어 두었습니다. AI가 옛 규정에 속는지 보기 위해서입니다.
      </p>
      <div className="doclist">
        <ul>
          {docs.map((d) => (
            <li key={d.id}>
              <button className={open?.id === d.id ? 'doc on' : 'doc'} onClick={() => void show(d.id)}>
                <b>{d.title}</b>
                <small>
                  {d.active ? '시행 중' : '폐기'} · 개정 {d.revised || '–'} · {d.chars.toLocaleString('ko-KR')}자
                </small>
                {!d.active && <span className="tag">폐기</span>}
              </button>
            </li>
          ))}
        </ul>
        <article className="docview">
          {openErr && (
            <p className="muted" role="alert">
              {openErr}
            </p>
          )}
          {open ? <pre>{open.text}</pre> : !openErr && <p className="muted">왼쪽에서 문서를 고르세요.</p>}
        </article>
      </div>
    </div>
  )
}
