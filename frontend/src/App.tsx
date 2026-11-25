import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { Compare } from './Compare'
import { Docs } from './Docs'
import { Evaluate } from './Evaluate'
import { Learn } from './Learn'
import type { Health } from './types'

const TABS = [
  { id: 'learn', label: '학습' },
  { id: 'compare', label: '비교' },
  { id: 'eval', label: '평가' },
  { id: 'docs', label: '문서' },
] as const
type Tab = (typeof TABS)[number]['id']

const fromHash = (): Tab => {
  const h = window.location.hash.replace('#', '')
  return (TABS.find((t) => t.id === h)?.id ?? 'learn') as Tab
}

export interface Prefill {
  question: string
  nonce: number
}

export function App() {
  const [tab, setTab] = useState<Tab>(fromHash)
  const [health, setHealth] = useState<Health | null>(null)
  const [down, setDown] = useState<string | null>(null)
  const [prefill, setPrefill] = useState<Prefill | null>(null)

  const go = useCallback((t: Tab) => {
    window.location.hash = t
    setTab(t)
  }, [])
  useEffect(() => {
    const on = () => setTab(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  useEffect(() => {
    let alive = true
    const poll = () =>
      api<Health>('/api/health')
        .then((h) => {
          if (alive) {
            setHealth(h)
            setDown(null)
          }
        })
        .catch((e: Error) => {
          if (alive) {
            setHealth(null)
            setDown(e.message)
          }
        })
    poll()
    const t = setInterval(poll, 10000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  const tryQuestion = (q: string) => {
    setPrefill({ question: q, nonce: Date.now() })
    go('compare')
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>ax</h1>
          <span>사내 규정 Q&A, 단계별로 나아지는 과정을 숫자로 보기</span>
        </div>
        <nav aria-label="화면">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? 'tab on' : 'tab'}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => go(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {down && (
        <div className="banner bad" role="alert">
          ⚠ {down}
        </div>
      )}
      {health?.llm.mode === 'fake' && (
        <div className="banner warn" role="status">
          시연용 가짜 LLM으로 동작 중입니다. 화면은 쓸 수 있지만 <b>답변과 숫자는 실제 LLM 성능이 아닙니다.</b> 실제로
          보려면 <code>./scripts/init.sh</code>(Claude) 또는 <code>./scripts/vault.sh set GEMINI_API_KEY</code>(Gemini
          무료 등급)로 API 키를 보관하세요.
        </div>
      )}

      <main>
        {tab === 'learn' && <Learn onTry={tryQuestion} onGo={go} />}
        {tab === 'compare' && <Compare prefill={prefill} onConsume={() => setPrefill(null)} health={health} />}
        {tab === 'eval' && <Evaluate />}
        {tab === 'docs' && <Docs />}
      </main>
    </div>
  )
}
