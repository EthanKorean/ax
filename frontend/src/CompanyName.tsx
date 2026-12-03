import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import type { Health } from './types'

/** 회사 이름은 서버 COMPANY 에서만 받는다(/api/health). */
let cached: Promise<string> | null = null

export function useCompany(): string {
  const [name, setName] = useState('')
  useEffect(() => {
    cached ??= api<Health>('/api/health')
      .then((h) => h.company)
      .catch((e) => {
        cached = null // 실패는 캐시 안 함
        throw e
      })
    cached.then(setName).catch(() => setName(''))
  }, [])
  return name
}

/** 가상 회사 이름 배지. 문장 속 글자와 섞이지 않게 따로 표시한다. */
export function CompanyName({ name }: { name?: string }) {
  const company = useCompany()
  const shown = name || company
  if (!shown) return null
  return (
    <span className="company" title="가상 회사">
      <span aria-hidden>🏢</span>
      {shown}
    </span>
  )
}

/** 글 속의 회사 이름만 배지로 바꾼다. 나머지 조각은 render 로 그린다. */
export function withCompany(text: string, company: string, render: (part: string, key: string) => ReactNode) {
  if (!company || !text.includes(company)) return render(text, 'c0')
  return text.split(company).map((part, i) => (
    <Fragment key={`c${i}`}>
      {i > 0 && <CompanyName name={company} />}
      {part && render(part, `c${i}-`)}
    </Fragment>
  ))
}
