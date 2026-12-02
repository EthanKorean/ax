import { useState, type ReactNode } from 'react'
import { Markdown, termSkipper } from './Markdown'
import { TryIt } from './TryIt'
import { useStages } from './useStages'
import type { GlossaryTerm, Lesson, Section } from './types'

/** 섹션 본문을 '목록 앞의 글', '목록 항목', '목록 뒤의 글'로 나눈다(마크다운 렌더러는 글만 그린다). */
function split(body: string) {
  const lead: string[] = []
  const tail: string[] = []
  const items: string[] = []
  let numbered = 0
  let start = 1
  for (const line of body.split('\n')) {
    const m = /^(\s*)(?:(-)|(\d+\.))\s+(.*)$/.exec(line)
    if (tail.some((t) => t.trim())) {
      // 목록 뒤에 글이 나오면 그 뒤는 (다시 목록이 나와도) 순서를 지키도록 그대로 뒤의 글로 둔다
      tail.push(line)
    } else if (m && m[1] && items.length) {
      // 들여 쓴 하위 목록은 따로 항목으로 세지 않고 바로 위 항목에 붙인다(Markdown 이 그 안에서 목록으로 그린다)
      items[items.length - 1] += `\n${line}`
    } else if (m) {
      if (m[3] && !items.length) start = parseInt(m[3], 10)
      if (m[3]) numbered++
      items.push(m[4])
    } else (items.length ? tail : lead).push(line.trim()) // 빈 줄도 남겨 문단 구분을 지킨다
  }
  // 번호 목록과 점 목록이 섞이면 번호 타임라인으로 그리지 않는다(점 항목에 번호가 붙지 않게)
  const ordered = items.length > 0 && numbered === items.length
  return { lead: lead.join('\n').trim(), items, ordered, start, tail: tail.join('\n').trim() }
}

const ICON: Record<string, string> = {
  '한 줄 목표': '🎯',
  '무엇을 만드나요': '🎯',
  시나리오: '💬',
  '이런 상황에서 시작해요': '💬',
  '먼저 알아 둘 말': '📖',
  '나아졌는지 어떻게 알까요': '📏',
  '실제 AX 업무는 이렇게 흘러가요': '🏢',
  '단계 한눈에 보기': '🪜',
  '이렇게 공부하면 좋아요': '🧭',
  '지난 단계에서 막힌 것': '🚧',
  '이번에 바꾼 것': '🔧',
  가설: '🔮',
  '직접 해 보기': '🧪',
  '결과 읽는 법': '📊',
  '핵심 정리': '⭐',
  '한계와 다음 질문': '🧭',
  '업무에서 설명하기': '💬',
}
const iconOf = (t: string) => ICON[t] ?? (t.startsWith('업무에서 설명하기') ? '💬' : '📌')

type P = { s: Section; terms: GlossaryTerm[] }

function Head({ s, extra }: { s: Section; extra?: string }) {
  return (
    <h3>
      <span className="ico" aria-hidden="true">
        {iconOf(s.title)}
      </span>
      {s.title}
      {/* 개수는 눈으로만 보는 표시라 제목 이름(화면 낭독기)에 섞이지 않게 숨긴다 */}
      {extra && (
        <em className="count" aria-hidden="true">
          {extra}
        </em>
      )}
    </h3>
  )
}

/** 레슨 섹션 한 칸의 공통 틀(바로가기 목표 id + 제목) */
function Sec({ s, cls, extra, children }: { s: Section; cls: string; extra?: string; children: ReactNode }) {
  return (
    <section className={`sec ${cls}`} id={`sec-${s.title}`}>
      <Head s={s} extra={extra} />
      {children}
    </section>
  )
}

const Item = ({ t, terms, skip }: { t: string; terms: GlossaryTerm[]; skip?: Set<string> }) => (
  <Markdown text={t} terms={terms} skip={skip} />
)

function Callout({ s, terms, cls }: P & { cls: string }) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  return (
    <Sec s={s} cls={`callout ${cls}`}>
      <Markdown text={s.body} terms={terms} skip={skip(s.body)} />
    </Sec>
  )
}

function Cards({ s, terms, cls, mark }: P & { cls: string; mark: (i: number) => string }) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  const { lead, items, tail } = split(s.body)
  return (
    <Sec s={s} cls={cls}>
      {lead && <Markdown text={lead} terms={terms} skip={skip(lead)} />}
      <div className="cardgrid">
        {items.map((t, i) => (
          <div className="lcard" key={i}>
            <span className="lmark">{mark(i)}</span>
            <Item t={t} terms={terms} skip={skip(t)} />
          </div>
        ))}
      </div>
      {tail && <Markdown text={tail} terms={terms} skip={skip(tail)} />}
    </Sec>
  )
}

/** 단계 이름·설명은 서버의 STAGES 가 유일한 출처라 레슨 글에 다시 적지 않고 여기서 읽어 카드로 그린다. */
function StageOverview({ s, terms }: P) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  const stages = useStages()
  return (
    <Sec s={s} cls="stagecards">
      <Markdown text={s.body} terms={terms} skip={skip(s.body)} />
      {stages.length > 0 && (
        <div className="cardgrid">
          {stages.map((st) => (
            <div className="lcard" key={st.id}>
              <span className="lmark">단계 {st.id}</span>
              <b className="lcard-title">{st.name}</b>
              <Item t={st.summary} terms={terms} skip={skip(st.summary)} />
            </div>
          ))}
        </div>
      )}
    </Sec>
  )
}

function Steps({ s, terms }: P) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  const { lead, items, start, tail } = split(s.body)
  return (
    <Sec s={s} cls="steps">
      {lead && <Markdown text={lead} terms={terms} skip={skip(lead)} />}
      <ol className="timeline">
        {items.map((t, i) => (
          <li key={i}>
            <span className="num">{start + i}</span>
            <div>
              <Item t={t} terms={terms} skip={skip(t)} />
            </div>
          </li>
        ))}
      </ol>
      {tail && <Markdown text={tail} terms={terms} skip={skip(tail)} />}
    </Sec>
  )
}

function Checklist({ s, terms, lessonId, onGo }: P & { lessonId: string; onGo: () => void }) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  const { lead, items, tail } = split(s.body)
  const [done, setDone] = useState<Set<number>>(new Set())
  const flip = (i: number) =>
    setDone((d) => {
      const n = new Set(d)
      if (!n.delete(i)) n.add(i)
      return n
    })
  return (
    <Sec s={s} cls="checklist" extra={`${done.size}/${items.length}`}>
      {lead && <Markdown text={lead} terms={terms} skip={skip(lead)} />}
      <ul>
        {items.map((t, i) => (
          <li key={`${lessonId}-${i}`} className={done.has(i) ? 'on' : ''}>
            <label>
              <input type="checkbox" checked={done.has(i)} onChange={() => flip(i)} />
              {/* 용어 풀이(점선 밑줄)를 누르거나 글을 드래그해 고를 때는 체크가 바뀌지 않게 한다 */}
              <div
                onClick={(e) => {
                  if ((e.target as Element).closest('.term') || window.getSelection()?.toString()) e.preventDefault()
                }}
              >
                <Item t={t} terms={terms} skip={skip(t)} />
              </div>
            </label>
          </li>
        ))}
      </ul>
      {tail && <Markdown text={tail} terms={terms} skip={skip(tail)} />}
      <button className="link" onClick={onGo}>
        평가 탭 열기 →
      </button>
    </Sec>
  )
}

/** "문제: …" 처럼 앞에 짧은 이름이 붙은 항목이면 이름표 카드로, 아니면 보통 목록으로 그린다. */
function Briefing({ s, terms }: P) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  const { lead, items, tail } = split(s.body)
  // '문제: …', '**문제**: …', '**문제:** …' 를 모두 이름표로 읽는다
  const parsed = items.map((t) => {
    const m = /^(?:\*\*([^:*]{1,8})(?::\*\*|\*\*\s*:)|([^:*]{1,8}):)\s*(.*)$/s.exec(t)
    return m && { tag: m[1] ?? m[2], text: m[3] }
  })
  // 목록이 없거나 목록 밖 글이 있으면 내용을 버리지 않도록 보통 글로 그린다
  if (!items.length || lead || tail || !parsed.every(Boolean)) return <Callout s={s} terms={terms} cls="plain" />
  return (
    <Sec s={s} cls="briefing">
      <div className="qa">
        {parsed.map((m, i) => (
          <div className="qa-row" key={i}>
            <span className="ltag">{m!.tag}</span>
            <Item t={m!.text} terms={terms} skip={skip(m!.text)} />
          </div>
        ))}
      </div>
    </Sec>
  )
}

function Accordion({ s, terms }: P) {
  const skip = termSkipper(terms) // 섹션 전체에서 같은 용어는 처음 한 번만 밑줄
  const { lead, items, ordered, tail } = split(s.body)
  const List = ordered ? 'ol' : 'ul'
  return (
    <details className="sec acc" id={`sec-${s.title}`}>
      <summary>
        <span className="ico" aria-hidden="true">
          {iconOf(s.title)}
        </span>
        <h3>{s.title}</h3>
        {items.length > 0 && (
          <em className="count" aria-hidden="true">
            {items.length}
          </em>
        )}
      </summary>
      <div className="acc-body">
        {lead && <Markdown text={lead} terms={terms} skip={skip(lead)} />}
        {items.length > 0 && (
          <List>
            {items.map((t, i) => (
              <li key={i}>
                <Item t={t} terms={terms} skip={skip(t)} />
              </li>
            ))}
          </List>
        )}
        {tail && <Markdown text={tail} terms={terms} skip={skip(tail)} />}
      </div>
    </details>
  )
}

export function LessonView({
  lesson,
  terms,
  onTry,
  onGo,
}: {
  lesson: Lesson
  terms: GlossaryTerm[]
  onTry: (q: string) => void
  onGo: (t: 'eval') => void
}) {
  const out: JSX.Element[] = []
  const list = lesson.sections
  for (let i = 0; i < list.length; i++) {
    const s = list[i]
    const p = { s, terms }
    const key = s.title
    if (s.title === '지난 단계에서 막힌 것' && list[i + 1]?.title === '이번에 바꾼 것') {
      const n = list[++i]
      out.push(
        <div className="duo" key={key}>
          <Callout {...p} cls="before" />
          <span className="arrow" aria-hidden="true">
            →
          </span>
          <Callout s={n} terms={terms} cls="now" />
        </div>,
      )
    } else if (s.title === '한 줄 목표') out.push(<Callout key={key} {...p} cls="goal" />)
    else if (['시나리오', '무엇을 만드나요', '이런 상황에서 시작해요'].includes(s.title))
      out.push(<Callout key={key} {...p} cls="story" />)
    else if (s.title === '가설') out.push(<Cards key={key} {...p} cls="hypo" mark={(n) => `H${n + 1}`} />)
    else if (s.title === '단계 한눈에 보기') out.push(<StageOverview key={key} {...p} />)
    else if (s.title === '핵심 정리') out.push(<Cards key={key} {...p} cls="takeaway" mark={() => '✓'} />)
    else if (s.title === '결과 읽는 법')
      out.push(<Checklist key={key} {...p} lessonId={lesson.id} onGo={() => onGo('eval')} />)
    else if (s.title === '한계와 다음 질문') out.push(<Accordion key={key} {...p} />)
    else if (s.title.startsWith('업무에서 설명하기')) out.push(<Briefing key={key} {...p} />)
    else if (s.title === '직접 해 보기')
      out.push(
        <Sec key={key} s={s} cls="try">
          <Markdown text={s.body} terms={terms} />
          {lesson.stage != null && lesson.try_questions.length > 0 && (
            <TryIt key={lesson.id} stage={lesson.stage} questions={lesson.try_questions} onCompareAll={onTry} />
          )}
        </Sec>,
      )
    else if (split(s.body).ordered) out.push(<Steps key={key} {...p} />)
    else if (['아직 남은 것 (다음 후보)', '내가 설명할 수 있어야 하는 것'].includes(s.title))
      out.push(<Cards key={key} {...p} cls="takeaway" mark={() => '•'} />)
    else out.push(<Callout key={key} {...p} cls="plain" />)
  }
  return <>{out}</>
}

/** 섹션 바로가기 칩 */
export function SectionNav({ lesson }: { lesson: Lesson }) {
  return (
    <nav className="secnav" aria-label="이 레슨의 목차">
      {lesson.sections.map((s) => (
        <button
          key={s.title}
          className="chip"
          onClick={() => {
            const el = document.getElementById(`sec-${s.title}`)
            if (el instanceof HTMLDetailsElement) el.open = true // 접힌 섹션은 펼친 뒤 이동한다
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        >
          {iconOf(s.title)} {s.title.replace(/ \(.*\)/, '')}
        </button>
      ))}
    </nav>
  )
}
