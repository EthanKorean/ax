import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { Compare } from './Compare'
import { Docs } from './Docs'
import { Evaluate } from './Evaluate'
import { Learn } from './Learn'
import { LlmSettings } from './LlmSettings'
import { useServerStatus } from './useServerStatus'
import { Scenarios } from './Scenarios'
import type { Health } from './types'

const TABS = [
  { id: 'learn', label: '학습' },
  { id: 'scenario', label: '시나리오' },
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
  const { live, connected } = useServerStatus()
  const [httpHealth, setHttpHealth] = useState<Health | null>(null)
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

  const loadHealth = useCallback(
    () =>
      api<Health>('/api/health')
        .then((h) => {
          setHttpHealth(h)
          setDown(null)
        })
        .catch((e: Error) => {
          setHttpHealth(null)
          setDown(e.message)
        }),
    [],
  )
  // 웹소켓이 연결돼 있으면 서버가 상태를 밀어 주므로 따로 묻지 않는다. 연결이 없을 때만 HTTP 로 확인한다
  // (서버가 꺼졌는지 알려 주는 배너도 여기서 나온다).
  useEffect(() => {
    if (connected) {
      setDown(null)
      return
    }
    loadHealth()
    const t = setInterval(loadHealth, 3000)
    return () => clearInterval(t)
  }, [connected, loadHealth])
  const health = connected && live ? live.health : (httpHealth ?? live?.health ?? null) // 끊긴 사이에도 마지막 값을 유지해 화면이 초기화되지 않게 한다

  const modelKey = `${health?.llm.mode}/${health?.llm.model}` // 모델이 바뀌면 이전 모델의 답이 남지 않게 화면 상태를 새로 시작한다
  const tryQuestion = (q: string) => {
    setPrefill({ question: q, nonce: Date.now() })
    go('compare')
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>ax</h1>
          <span>사내 규정 질문에 AI가 답하게 만들며, 5단계로 나아지는 과정을 직접 확인해 보세요</span>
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
        <LlmSettings health={health} onChanged={loadHealth} />
      </header>

      {down && (
        <div className="banner bad" role="alert">
          ⚠ {down}
        </div>
      )}
      {health?.llm.mode === 'fake' && (
        <div className="banner warn" role="status">
          지금은 <b>시연용 가짜 AI</b>로 동작 중입니다. 화면은 그대로 쓸 수 있지만, 답과 숫자는 실제 AI의 성능이
          아닙니다. 실제 AI로 보려면 오른쪽 위 <b>모델</b> 버튼에서 API 키를 입력하세요.
        </div>
      )}

      <main>
        {tab === 'learn' && <Learn key={modelKey} onTry={tryQuestion} onGo={go} />}
        {tab === 'scenario' && <Scenarios key={modelKey} onCompare={tryQuestion} />}
        {tab === 'compare' && (
          <Compare key={modelKey} prefill={prefill} onConsume={() => setPrefill(null)} health={health} />
        )}
        {tab === 'eval' && <Evaluate health={health} liveEval={connected ? live?.eval : null} />}
        {tab === 'docs' && <Docs company={health?.company} />}
      </main>
    </div>
  )
}
