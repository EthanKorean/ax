import { Fragment } from 'react'

const inline = (s: string) =>
  s
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .map((p, i) =>
      /^\*\*[^*]+\*\*$/.test(p) ? (
        <strong key={i}>{p.slice(2, -2)}</strong>
      ) : /^`[^`]+`$/.test(p) ? (
        <code key={i}>{p.slice(1, -1)}</code>
      ) : (
        <Fragment key={i}>{p}</Fragment>
      ),
    )

/** 레슨에 쓰는 마크다운 일부(문단, - 목록, 1. 목록, 굵게, 코드)만 그린다. HTML 은 만들지 않는다(React 가 글자로 처리). */
export function Markdown({ text }: { text: string }) {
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
            <li key={k}>{inline(t)}</li>
          ))}
        </Tag>,
      )
    } else {
      const para: string[] = []
      while (i < lines.length && lines[i].trim() && !/^\s*(-|\d+\.)\s+/.test(lines[i])) {
        para.push(lines[i])
        i++
      }
      blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>)
    }
  }
  return <>{blocks}</>
}
