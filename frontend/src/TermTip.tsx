import type { ReactNode, SyntheticEvent } from 'react'
import type { GlossaryTerm } from './types'

/** 'LLM (Large Language Model, …)' 처럼 원문을 붙인 이름. */
export const termLabel = (t: GlossaryTerm) => (t.full ? `${t.term} (${t.full})` : t.term)

const EDGE = 8

/** 설명이 화면 오른쪽을 넘으면 그만큼 왼쪽으로 당긴다. */
function place(e: SyntheticEvent<HTMLElement>) {
  const tip = e.currentTarget.querySelector<HTMLElement>('.term-tip')
  if (!tip) return
  tip.style.left = '0px'
  const box = tip.getBoundingClientRect()
  const over = box.right - (document.documentElement.clientWidth - EDGE)
  if (over > 0) tip.style.left = `${-Math.min(over, box.left - EDGE)}px`
}

/** 점선 밑줄 용어. 올리거나 초점이 가면 설명이 뜬다. */
export function TermTip({ term, children }: { term: GlossaryTerm; children: ReactNode }) {
  return (
    <abbr className="term" tabIndex={0} onMouseEnter={place} onFocus={place}>
      {children}
      <span className="term-tip" role="tooltip">
        <span className="term-name">
          {term.term}
          {term.full && <span className="term-full">{term.full}</span>}
        </span>
        <span className="term-def">{term.definition}</span>
      </span>
    </abbr>
  )
}
