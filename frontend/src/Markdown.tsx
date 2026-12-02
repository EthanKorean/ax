import { Fragment } from 'react'
import type { GlossaryTerm } from './types'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const termRe = (byWord: Map<string, GlossaryTerm>) => {
  const words = [...byWord.keys()].sort((a, b) => b.length - a.length) // 긴 말부터 찾아야 '할루시네이션 비율'이 '할루시네이션'에 먹히지 않는다
  return words.length ? new RegExp(`(${words.map(escapeRe).join('|')})`, 'g') : null
}
const wordMap = (terms: GlossaryTerm[]) => {
  const byWord = new Map<string, GlossaryTerm>()
  terms.forEach((t) => t.words.forEach((w) => byWord.set(w, t)))
  return byWord
}

/** 한 섹션의 여러 글(카드 등)에서 용어를 섹션 전체에 한 번만 표시하려고, 글마다 '앞 글에서 이미 나온 용어'를 돌려준다.
 *  그리는 순서대로 부르면 된다. 부모가 그릴 때 계산해 넘기므로 자식이 다시 그려져도(StrictMode) 결과가 같다. */
export function termSkipper(terms: GlossaryTerm[]) {
  const byWord = wordMap(terms)
  const re = termRe(byWord)
  const acc = new Set<string>()
  return (text: string) => {
    const before = new Set(acc)
    // `코드` 안의 말은 Markdown 이 밑줄을 긋지 않으므로 '이미 나온 용어'로 세지 않는다
    if (re) for (const m of text.replace(/`[^`]+`/g, '').matchAll(re)) acc.add(byWord.get(m[1])!.term)
    return before
  }
}

/** 글 속에서 용어를 찾아 점선 밑줄 설명(abbr)으로 바꾼다. 같은 용어는 한 덩어리 글에서 처음 한 번만 표시한다.
 *  skip 에 든 용어(같은 섹션의 앞 글에서 이미 표시한 것)는 표시하지 않는다. */
function makeDecorator(terms: GlossaryTerm[], skip?: Set<string>) {
  const seen = new Set(skip)
  const byWord = wordMap(terms)
  const re = termRe(byWord)
  return (text: string, keyPrefix: string) => {
    if (!re) return text
    return text.split(re).map((part, i) => {
      const t = byWord.get(part)
      if (!t || seen.has(t.term)) return <Fragment key={`${keyPrefix}${i}`}>{part}</Fragment>
      seen.add(t.term)
      return (
        <abbr key={`${keyPrefix}${i}`} className="term" tabIndex={0} data-def={`${t.term}: ${t.definition}`}>
          {part}
        </abbr>
      )
    })
  }
}
type Decorate = ReturnType<typeof makeDecorator>

const inline = (s: string, decorate: Decorate) =>
  s
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .map((p, i) =>
      /^\*\*[^*]+\*\*$/.test(p) ? (
        <strong key={i}>{decorate(p.slice(2, -2), `${i}-`)}</strong>
      ) : /^`[^`]+`$/.test(p) ? (
        <code key={i}>{p.slice(1, -1)}</code>
      ) : (
        <Fragment key={i}>{decorate(p, `${i}-`)}</Fragment>
      ),
    )

/** 레슨에 쓰는 마크다운 일부(문단, - 목록, 1. 목록, 굵게, 코드)만 그린다. HTML 은 만들지 않는다(React 가 글자로 처리). */
export function Markdown({ text, terms = [], skip }: { text: string; terms?: GlossaryTerm[]; skip?: Set<string> }) {
  const decorate = makeDecorator(terms, skip)
  const blocks: JSX.Element[] = []
  const lines = text.split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const ul = /^\s*-\s+/.test(line),
      ol = /^\s*\d+\.\s+/.test(line)
    if (ul || ol) {
      const re = ul ? /^\s*-\s+/ : /^\s*\d+\.\s+/
      const items: string[] = []
      while (i < lines.length && re.test(lines[i])) {
        items.push(lines[i].replace(re, ''))
        i++
      }
      const Tag = ul ? 'ul' : 'ol'
      blocks.push(
        <Tag key={blocks.length}>
          {items.map((t, k) => (
            <li key={k}>{inline(t, decorate)}</li>
          ))}
        </Tag>,
      )
    } else {
      const para: string[] = []
      while (i < lines.length && lines[i].trim() && !/^\s*(-|\d+\.)\s+/.test(lines[i])) {
        para.push(lines[i])
        i++
      }
      blocks.push(<p key={blocks.length}>{inline(para.join(' '), decorate)}</p>)
    }
  }
  return <>{blocks}</>
}
