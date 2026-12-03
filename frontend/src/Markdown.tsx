import { Fragment, type ReactNode } from 'react'
import { useCompany, withCompany } from './CompanyName'
import type { GlossaryTerm } from './types'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const termRe = (byWord: Map<string, GlossaryTerm>) => {
  const words = [...byWord.keys()].sort((a, b) => b.length - a.length) // 긴 말부터 찾는다
  return words.length ? new RegExp(`(${words.map(escapeRe).join('|')})`, 'g') : null
}
const wordMap = (terms: GlossaryTerm[]) => {
  const byWord = new Map<string, GlossaryTerm>()
  terms.forEach((t) => t.words.forEach((w) => byWord.set(w, t)))
  return byWord
}

/** 섹션 전체에서 용어를 한 번만 밑줄 긋도록, 글마다 앞에서 이미 나온 용어를 돌려준다(그리는 순서대로 호출). */
export function termSkipper(terms: GlossaryTerm[]) {
  const byWord = wordMap(terms)
  const re = termRe(byWord)
  const acc = new Set<string>()
  return (text: string) => {
    const before = new Set(acc)
    // `코드` 안의 말은 세지 않는다
    if (re) for (const m of text.replace(/`[^`]+`/g, '').matchAll(re)) acc.add(byWord.get(m[1])!.term)
    return before
  }
}

/** 'LLM (Large Language Model, …)' 처럼 원문을 붙인 이름. */
export const termLabel = (t: GlossaryTerm) => (t.full ? `${t.term} (${t.full})` : t.term)

/** 용어를 점선 밑줄 설명(abbr)으로. 처음 한 번만, skip 은 제외. */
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
        <abbr key={`${keyPrefix}${i}`} className="term" tabIndex={0}>
          {part}
          <span className="term-tip" role="tooltip">
            <span className="term-name">
              {t.term}
              {t.full && <span className="term-full">{t.full}</span>}
            </span>
            <span className="term-def">{t.definition}</span>
          </span>
        </abbr>
      )
    })
  }
}
type Decorate = (text: string, key: string) => ReactNode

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

/** 마크다운 일부(문단·목록·굵게·코드)만 그린다. HTML 은 만들지 않는다. */
export function Markdown({ text, terms = [], skip }: { text: string; terms?: GlossaryTerm[]; skip?: Set<string> }) {
  const company = useCompany()
  const glossary = makeDecorator(terms, skip)
  const decorate: Decorate = (text, key) => withCompany(text, company, (p, k) => glossary(p, key + k))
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
