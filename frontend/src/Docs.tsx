import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { DocFull, DocInfo } from './types'

export function Docs({ company }: { company?: string }) {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<DocFull | null>(null)
  const [openErr, setOpenErr] = useState<string | null>(null)

  // 마지막으로 요청한 문서의 결과만 반영한다(자동으로 연 첫 문서나 먼저 누른 문서의 늦은 응답이 나중 선택을 덮지 않게)
  const seq = useRef(0)
  const show = (id: string) => {
    const n = ++seq.current
    return api<DocFull>(`/api/docs/${encodeURIComponent(id)}`)
      .then((d) => {
        if (n !== seq.current) return
        setOpen(d)
        setOpenErr(null)
      })
      .catch((e: Error) => {
        if (n !== seq.current) return
        setOpen(null) // 앞 문서가 선택된 채 남아 오류가 그 문서의 것처럼 보이지 않게
        setOpenErr(e.message)
      })
  }

  useEffect(() => {
    api<DocInfo[]>('/api/docs')
      .then((ds) => {
        setDocs(ds)
        if (ds.length) void show(ds[0].id) // 빈 오른쪽 화면 대신 첫 문서를 바로 펼쳐 둔다
      })
      .catch((e: Error) => setErr(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 처음 한 번만 불러온다
  }, [])

  if (err) return <p className="muted">{err}</p>
  if (!docs) return <p className="muted">불러오는 중…</p>
  return (
    <div className="docs">
      <p className="muted">
        AI가 참고하는 가상 회사 ‘{company ?? '…'}’의 규정집이에요(문서 {docs.length}개). 폐기된 2024년판 옛 규정도
        일부러 섞어 두었습니다. AI가 옛 규정에 속아 넘어가는지 보려는 거예요.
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
          {open ? (
            <pre>{open.text}</pre>
          ) : (
            !openErr && <p className="muted">왼쪽 목록에서 읽어 볼 문서를 골라 주세요.</p>
          )}
        </article>
      </div>
    </div>
  )
}
